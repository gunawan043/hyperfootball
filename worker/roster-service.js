import { parseRosterImport } from '../src/roster.js';
import { parseTeamProfileResponse } from '../src/api-club-profile.js';
import { parsePlayerSeasonPage } from '../src/api-player-season.js';
import {
  getProviderQuotaStatus,reserveProviderRequest,observeProviderRemaining,
} from './api-quota.js';

export const ROSTER_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LOOKUP_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const METADATA_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const RETRY_MS = 30 * 60 * 1000;
const API_ORIGIN = 'https://v3.football.api-sports.io';
const MAX_RESPONSE_BYTES = 1024 * 1024;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});
const normalizeName = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const hasErrors = errors => Array.isArray(errors) ? errors.length > 0 : errors && typeof errors === 'object' ? Object.keys(errors).length > 0 : Boolean(errors);

class FeedError extends Error {
  constructor(code) { super(code); this.code = code; }
}

export function configuredTeamIds(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const parts = String(value).split(',').map(part => part.trim());
  if (parts.length > 8 || parts.some(part => !/^[1-9]\d{0,8}$/.test(part))) throw new FeedError('configuration');
  return [...new Set(parts.map(Number))];
}

async function providerJson(path, key, fetcher) {
  let response;
  try {
    response = await fetcher(`${API_ORIGIN}${path}`, {
      method: 'GET', headers: { 'x-apisports-key': key }, redirect: 'error', signal: AbortSignal.timeout(8000),
    });
  } catch { throw new FeedError('connection'); }
  if (!response.ok) throw new FeedError(response.status === 429 ? 'quota' : [401, 403].includes(response.status) ? 'authentication' : 'provider');
  const announced = Number(response.headers.get('content-length'));
  if (Number.isFinite(announced) && announced > MAX_RESPONSE_BYTES) throw new FeedError('invalid-data');
  const reader = response.body?.getReader();
  if (!reader) throw new FeedError('invalid-data');
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new FeedError('invalid-data'); }
      chunks.push(value);
    }
  } catch (error) { throw error instanceof FeedError ? error : new FeedError('connection'); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let data;
  try { data = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new FeedError('invalid-data'); }
  if (hasErrors(data.errors)) throw new FeedError('provider');
  return data;
}

async function cached(db, cacheKey, now, ttl, loader, onFailure = null) {
  const read = () => db.prepare('SELECT payload, fetched_at, expires_at, retry_after, lock_until FROM roster_cache WHERE cache_key = ?').bind(cacheKey).first();
  const row = await read();
  const decode = item => { try { return item?.payload ? JSON.parse(item.payload) : null; } catch { return null; } };
  const oldValue = decode(row);
  if (oldValue && row.expires_at > now) return { value: oldValue, fetchedAt: row.fetched_at, stale: false };
  // An unreadable cached payload must not block recovery until its original TTL.
  // Expire only the exact payload we inspected: another Worker may already have
  // replaced it, and that newer value must never be invalidated by this request.
  if (row?.payload && !oldValue && row.expires_at > now) {
    await db.prepare('UPDATE roster_cache SET expires_at = 0 WHERE cache_key = ? AND payload = ? AND expires_at > ?')
      .bind(cacheKey, row.payload, now).run();
  }
  await db.prepare('INSERT OR IGNORE INTO roster_cache (cache_key) VALUES (?)').bind(cacheKey).run();
  const lease = now + 20000;
  const claim = await db.prepare('UPDATE roster_cache SET lock_until = ? WHERE cache_key = ? AND lock_until <= ? AND retry_after <= ? AND expires_at <= ?')
    .bind(lease, cacheKey, now, now, now).run();
  // Another Worker may have renewed the lease while the provider was slow.
  // Only the current owner can publish a result or set a retry deadline.
  async function current() {
    const latest = await read();
    return { value: decode(latest), fetchedAt: latest?.fetched_at || 0, stale: !(latest?.expires_at > now) };
  }
  if (!claim.meta?.changes) return current();
  try {
    const value = await loader();
    const write = await db.prepare('UPDATE roster_cache SET payload = ?, fetched_at = ?, expires_at = ?, retry_after = 0, lock_until = 0, error_code = NULL WHERE cache_key = ? AND lock_until = ?')
      .bind(JSON.stringify(value), now, now + ttl, cacheKey, lease).run();
    if (!write.meta?.changes) return current();
    return { value, fetchedAt: now, stale: false };
  } catch (error) {
    if(typeof onFailure==='function') onFailure(error);
    const code = error instanceof FeedError ? error.code : 'invalid-data';
    const write = await db.prepare('UPDATE roster_cache SET retry_after = ?, lock_until = 0, error_code = ? WHERE cache_key = ? AND lock_until = ?')
      .bind(now + RETRY_MS, code, cacheKey, lease).run();
    if (!write.meta?.changes) return current();
    return { value: oldValue, fetchedAt: row?.fetched_at || 0, stale: true, error: code };
  }
}

async function defaultClubId(db, now, key, fetcher) {
  const result = await cached(db, 'lookup:saudiarabia:alnassr', now, LOOKUP_TTL_MS, async () => {
    const data = await providerJson('/teams?search=Al%20Nassr', key, fetcher);
    if (!Array.isArray(data.response)) throw new FeedError('invalid-data');
    const matches = data.response.filter(item => normalizeName(item.team?.country) === 'saudiarabia'
      && ['alnassr', 'alnassrfc'].includes(normalizeName(item.team?.name))
      && Number.isSafeInteger(item.team?.id) && item.team.id > 0 && item.team.id <= 999999999);
    if (matches.length !== 1) throw new FeedError('club-not-found');
    return { teamId: matches[0].team.id };
  });
  return result;
}


/**
 * A no-upstream diagnostic for site operators and clients. This deliberately
 * reveals neither the API key nor any configured club identifiers. A working
 * D1 binding/migration is checked without making a quota-consuming request.
 * `configured` does NOT imply that the provider has authenticated.
 */
export async function rosterStatusResponse(env, { now = Date.now() } = {}) {
  const metaEnabled = env?.FOOTBALL_ENRICH_TEAM_METADATA === '1';
  const base = {
    provider: 'api-football', liveVerified: false,
    metadataEnabled: metaEnabled, refreshIntervalDays: 7,
  };
  if (typeof env?.API_FOOTBALL_KEY !== 'string' || !env.API_FOOTBALL_KEY.trim())
    return json({ ...base, status:'unconfigured',
      message:'API_FOOTBALL_KEY belum dikonfigurasi di server.' });
  let teamIds;
  try { teamIds = configuredTeamIds(env.FOOTBALL_TEAM_IDS); }
  catch { return json({ ...base, status:'invalid-configuration',
    message:'FOOTBALL_TEAM_IDS harus berisi hingga delapan ID valid.' }, 503); }
  if (!env.DB?.prepare) return json({ ...base, status:'storage-unavailable',
    message:'Binding DB untuk cache roster tidak tersedia.' }, 503);
  try {
    // Diagnostics are ONLY database reads, never a provider request or
    // anonymous public refresh. Do not return provider keys, team IDs,
    // upstream raw bodies, or untrusted error strings to the browser.
    const db = env.DB;
    await db.prepare('SELECT cache_key FROM roster_cache LIMIT 1').first();
    let configured = teamIds;
    if (!configured) {
      const lookup = await db.prepare(
        'SELECT payload FROM roster_cache WHERE cache_key = ?',
      ).bind('lookup:saudiarabia:alnassr').first();
      let value;
      try { value = JSON.parse(lookup?.payload ?? 'null'); }
      catch { value = null; }
      const id = value?.teamId;
      configured = Number.isSafeInteger(id) && id > 0 && id <= 999999999
        ? [id] : [];
    }
    const rows = await Promise.all(configured.map(teamId =>
      db.prepare('SELECT payload, fetched_at, expires_at, retry_after FROM roster_cache WHERE cache_key = ?')
        .bind('squad:' + teamId).first()));
    let cachedClubs = 0, freshClubs = 0, staleClubs = 0, retryingClubs = 0;
    let latestFetchedAt = 0;
    rows.forEach((row, index) => {
      if (Number(row?.retry_after) > now) retryingClubs++;
      let value;
      try { value = JSON.parse(row?.payload ?? 'null'); }
      catch { value = null; }
      // Do not count a mismatched/corrupted D1 payload as successful sync.
      if (!value || value.id !== 'api-football:team:' + configured[index]
        || !Array.isArray(value.players) || !value.players.length) return;
      const fetched = Number(row.fetched_at);
      if (!Number.isSafeInteger(fetched) || fetched <= 0
        || fetched > now + 60000) return;
      cachedClubs++;
      latestFetchedAt = Math.max(latestFetchedAt, fetched);
      if (Number(row.expires_at) > now) freshClubs++;
      else staleClubs++;
    });
    const quota=await getProviderQuotaStatus(db,now);
    return json({
      ...base, status:'configured',
      quota,
      clubsConfigured:teamIds?.length ?? 1,
      selectionMode:teamIds?'allowlisted-ids':'verified-default-search',
      cache:{
        cachedClubs, freshClubs, staleClubs, retryingClubs,
        lastFetchedAt:latestFetchedAt?new Date(latestFetchedAt).toISOString():null,
      },
      message:cachedClubs
        ?'Cache skuad tersedia. Status ini tidak membuktikan bahwa API masih dapat diakses saat ini.'
        :'Konfigurasi siap diuji. Belum ada cache skuad valid yang dapat dikonfirmasi.',
    });
  } catch {
    return json({ ...base, status:'storage-unavailable',
      message:'Migrasi atau pembacaan cache roster belum siap.' }, 503);
  }
}

/**
 * One optional /teams?id request every 30 days already retrieves team
 * foundation and venue data alongside country. Preserve these fields at no
 * extra API cost and never invent a league, licence or team asset.
 */
async function teamProfile(db, teamId, now, key, fetcher) {
  return cached(db, `team-meta:${teamId}`, now, METADATA_TTL_MS, async () => {
    const data = await providerJson(`/teams?id=${teamId}`, key, fetcher);
    try { return parseTeamProfileResponse(data,teamId); }
    catch { throw new FeedError('invalid-data'); }
  });
}

/**
 * Both skuad and optional statistics routes count against the SAME
 * atomic 80/day 8/minute quota budget. No direct browser-to-provider calls.
 */
function providerBudgetFetcher(db,now,fetcher) {
  return async(url,options)=>{
    const reserved=await reserveProviderRequest(db,now);
    if(!reserved.allowed)return new Response(null,{status:429});
    const response=await fetcher(url,options);
    try {
      await observeProviderRemaining(db,now,
        response.headers?.get?.('x-ratelimit-requests-remaining'));
    } catch {
      // The quota reservation already counted this attempt. Telemetry
      // failure cannot turn successfully downloaded roster into bad data.
    }
    return response;
  };
}

/** Public read endpoint; the set of upstream clubs is fixed by server config. */
export async function rosterResponse(env, { fetcher = fetch, now = Date.now() } = {}) {
  if (typeof env?.API_FOOTBALL_KEY !== 'string' || !env.API_FOOTBALL_KEY.trim()) {
    return json({ status: 'unconfigured', catalog: null, message: 'Sinkronisasi belum terhubung. Skuad lokal dan impor berkas tetap dapat digunakan.' });
  }
  if (!env.DB?.prepare) return json({ status: 'unavailable', catalog: null, message: 'Penyimpanan skuad belum siap. Skuad lokal tetap tersedia.' }, 503);
  const apiKey = env.API_FOOTBALL_KEY.trim();
  const budgetedFetcher=providerBudgetFetcher(env.DB,now,fetcher);
  let teamIds;
  try { teamIds = configuredTeamIds(env.FOOTBALL_TEAM_IDS); }
  catch { return json({ status: 'unavailable', catalog: null, message: 'Konfigurasi klub perlu diperiksa oleh pengelola situs.' }, 503); }
  try {
    let lookupStale = false;
    if (!teamIds) {
      const lookup = await defaultClubId(env.DB, now, apiKey, budgetedFetcher);
      const teamId = lookup.value?.teamId;
      lookupStale = lookup.stale;
      if (!teamId) return json({ status: 'unavailable', catalog: null, message: 'Al Nassr belum dapat dimuat. Periksa akses API-Football atau tetapkan ID klub di pengaturan server.' }, 503);
      teamIds = [teamId];
    }
    const entries = await Promise.all(teamIds.map(teamId => cached(env.DB, `squad:${teamId}`, now, ROSTER_TTL_MS, async () => {
      const raw = await providerJson(`/players/squads?team=${teamId}`, apiKey, budgetedFetcher);
      if (raw.get !== 'players/squads' || !Array.isArray(raw.response) || raw.response.length !== 1 || raw.response[0]?.team?.id !== teamId) throw new FeedError('invalid-data');
      const catalog = parseRosterImport(raw, { now });
      if (catalog.clubs.length !== 1 || !catalog.clubs[0].players.length) throw new FeedError('invalid-data');
      return catalog.clubs[0];
    })));
    const available = entries.map((entry, index) => ({ ...entry, teamId:teamIds[index] }))
      .filter(entry => entry.value);
    if (!available.length) return json({ status: 'unavailable', catalog: null, message: 'Penyedia data belum mengirim skuad yang dapat digunakan. Skuad tersimpan tetap aman; coba lagi nanti.' }, 503);
    // Independent cache entries can disagree during a transfer. Do not
    // guess the destination or replace a playable catalog with a conflict.
    const seen = new Set();
    for (const { value } of available) {
      for (const player of value.players) {
        if (seen.has(player.id)) return json({
          status: 'unavailable', catalog: null,
          message: 'ID pemain muncul di dua klub. Skuad tersimpan dipertahankan sampai data klub konsisten.',
        }, 503);
        seen.add(player.id);
      }
    }
    // Team country is an optional enrichment, never a dependency for a
    // playable roster. Each result has an independent 30-day D1 cache/lease.
    // Even a failed metadata call must not remove existing players.
    const enrich = env.FOOTBALL_ENRICH_TEAM_METADATA === '1';
    const metadata = enrich
      ? await Promise.all(available.map(entry =>
        teamProfile(env.DB, entry.teamId, now, apiKey, budgetedFetcher)))
      : [];
    const metadataIncomplete = enrich && metadata.some(item => !item?.value || item.stale);
    const partial = lookupStale || available.length !== teamIds.length
      || entries.some(entry => entry.stale) || metadataIncomplete;
    const retrievedAt = new Date(Math.max(...available.map(entry => entry.fetchedAt))).toISOString();
    return json({
      status: partial ? 'partial' : 'ready',
      message: lookupStale ? 'Identitas Al Nassr memakai hasil pencarian lama. Periksa tanggal skuad sebelum bermain.'
        : metadataIncomplete ? 'Skuad tersedia, tetapi sebagian profil klub belum terverifikasi. Pemain tetap dapat digunakan.'
          : partial ? 'Sebagian data memakai salinan terakhir. Periksa tanggal sumber pada setiap klub.'
            : 'Skuad dari API-Football tersedia. Pembaruan berlaku untuk pertandingan berikutnya.',
      refreshIntervalDays: 7,
      catalog: {
        schemaVersion: 1, revision: Math.max(1, ...available.map(entry => entry.fetchedAt)),
        source: { provider: 'api-football', label: 'API-Football', retrievedAt, sourceUpdatedAt: null },
        clubs: available.map((entry, index) => ({
          ...entry.value,
          ...(metadata[index]?.value?.country
            ? { country:metadata[index].value.country } : {}),
          ...(metadata[index]?.value && (
            metadata[index].value.founded != null || metadata[index].value.venue)
            ? { teamDetails: {
              ...(metadata[index].value.founded != null
                ? {founded:metadata[index].value.founded} : {}),
              ...(metadata[index].value.venue
                ? {venue:metadata[index].value.venue} : {}),
              retrievedAt:new Date(metadata[index].fetchedAt).toISOString(),
              stale:Boolean(metadata[index].stale),
            } } : {}),
          source: { ...entry.value.source,
            retrievedAt: new Date(entry.fetchedAt).toISOString(),
            stale:Boolean(entry.stale),
          },
        })),
      },
    });
  } catch {
    return json({ status: 'unavailable', catalog: null, message: 'Sinkronisasi sedang tidak tersedia. Skuad lokal tetap dapat dimainkan.' }, 503);
  }
}

/**
 * Explicit, opt-in player season performance directory. NOT part of the
 * initial 11v11 kickoff path: a user must request a selected team's page.
 *
 * Security: season fixed on the server; team ID must be in the server
 * allowlist; page limited to 1..3 for Free; no upstream proxy paths or
 * client-provided API key. D1 caching/leases and the SAME provider budget
 * guarantee repeated reads do not spend extra quota.
 */
export async function playerStatsResponse(env,{
  url='https://hyperfootball.test/api/player-stats',fetcher=fetch,
  now=Date.now(),diagnose=null,
}={}) {
  if(env?.FOOTBALL_ENRICH_PLAYER_STATS!=='1')
    return json({status:'disabled',message:'Statistik musim opsional belum diaktifkan oleh pengelola Site.'});
  if(typeof env?.API_FOOTBALL_KEY!=='string'||!env.API_FOOTBALL_KEY.trim())
    return json({status:'unconfigured',message:'Koneksi server API-Football belum aktif.'});
  if(!env.DB?.prepare)
    return json({status:'unavailable',message:'Database statistik belum siap.'},503);
  const seasonText=String(env.FOOTBALL_STATS_SEASON??'').trim();
  if(!/^20\d{2}$/.test(seasonText))
    return json({status:'unconfigured',message:'Atur FOOTBALL_STATS_SEASON di server menjadi tahun musim empat digit.'});
  const season=Number(seasonText);
  let teams;
  try {teams=configuredTeamIds(env.FOOTBALL_TEAM_IDS);}
  catch {return json({status:'unavailable',message:'Daftar klub server tidak valid.'},503);}
  if(!teams||!teams.length)return json({
    status:'unconfigured',message:'Statistik memerlukan allowlist FOOTBALL_TEAM_IDS pada server.',
  });
  let params;
  try {params=new URL(url).searchParams;}
  catch {return json({status:'invalid-request',message:'Permintaan statistik tidak valid.'},400);}
  const teamRaw=params.get('team'),pageRaw=params.get('page')??'1';
  const team=/^[1-9]\d{0,8}$/.test(teamRaw??'')?Number(teamRaw):null;
  const page=/^[1-3]$/.test(pageRaw)?Number(pageRaw):null;
  if([...params.keys()].some(key=>key!=='team'&&key!=='page')
    ||params.getAll('team').length!==1||params.getAll('page').length>1
    ||team===null||!teams.includes(team)||page===null)
    return json({status:'invalid-request',
      message:'Pilih klub dalam daftar server dan halaman statistik 1 sampai 3.'},400);
  try {
    const key='player-stats:'+season+':'+team+':'+page;
    const budgeted=providerBudgetFetcher(env.DB,now,fetcher);
    const entry=await cached(env.DB,key,ROSTER_TTL_MS,async()=>{
      const raw=await providerJson(
        '/players?team='+team+'&season='+season+'&page='+page,
        env.API_FOOTBALL_KEY.trim(),budgeted);
      try {return parsePlayerSeasonPage(raw,{teamId:team,season,page});}
      catch {throw new FeedError('invalid-data');}
    },diagnose);
    if(!entry.value)return json({
      status:'unavailable',message:'Statistik belum dapat diambil. Coba lagi setelah jeda cache; skuad tetap aman.',
    },503);
    return json({
      status:entry.stale?'partial':'ready',
      ...entry.value,
      source:{provider:'api-football',
        retrievedAt:new Date(entry.fetchedAt).toISOString(),stale:Boolean(entry.stale)},
      message:entry.stale
        ?'Statistik menggunakan cache lama; data skuad pertandingan tidak berubah.'
        :entry.value.limited
          ?'Paket gratis hanya menyediakan maksimal tiga halaman pertama; data musim belum tentu lengkap.'
          :'Statistik musim yang tersedia berhasil dimuat; tidak digunakan untuk menentukan OVR.',
    });
  }catch {
    return json({status:'unavailable',
      message:'Statistik musim belum tersedia; skuad dan pertandingan tetap aman.'},503);
  }
}
