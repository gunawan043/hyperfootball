import { isFormation } from './formation-presets.js';
import { normalizeInstructions } from './player-instructions.js';
import { ATTRIBUTE_KEYS, OUTFIELD_ATTRIBUTE_KEYS, normalizePosition, isValidRating } from './player-ratings.js';
import { createPlayerProfile, attachPlayerProfile } from './player-profiles.js';

export const LINEUP_SLOTS = Object.freeze(['GK', 'CB', 'LM', 'RM', 'ST']);
const GROUPS = new Set(['goalkeeper', 'defender', 'midfielder', 'attacker', 'unknown']);
const MAX_BYTES = 1024 * 1024;
const MAX_CLUBS = 16;
const MAX_PLAYERS = 64;
const MAX_PLAYER_HISTORY = 128;
const freeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const fail = message => { throw new TypeError(message); };

function text(value, label, maximum = 80) {
  if (typeof value !== 'string') fail(`${label} harus berupa teks.`);
  const result = value.trim();
  if (!result || result.length > maximum || /[\u0000-\u001f\u007f<>]/u.test(result)) fail(`${label} tidak valid atau terlalu panjang.`);
  return result;
}

function identifier(value, label, qualified = true) {
  const result = text(value, label, 120);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(result) || (qualified && !result.includes(':'))) {
    fail(`${label} harus berupa ID tetap dengan namespace penyedia.`);
  }
  return result;
}

function timestamp(value, label, nullable = true) {
  if (value == null && nullable) return null;
  if (!(typeof value === 'string' || typeof value === 'number' || value instanceof Date)) fail(`${label} tidak valid.`);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) fail(`${label} tidak valid.`);
  return date.toISOString();
}

function sourceMetadata(value, fallback, now) {
  if (value != null && !record(value)) fail('Sumber skuad harus berupa objek.');
  const source = value ?? fallback ?? {};
  // A Worker may serve a validated last-good squad after an upstream error.
  // Preserve that warning through imports, merges and browser persistence.
  // Never silently coerce a malformed or attacker-supplied stale flag.
  if (Object.hasOwn(source, 'stale') && typeof source.stale !== 'boolean')
    fail('Status cache sumber harus benar atau salah.');
  return {
    provider: identifier(source.provider ?? 'custom-import', 'Penyedia data', false),
    label: text(source.label ?? 'Impor skuad', 'Nama sumber'),
    retrievedAt: timestamp(Object.hasOwn(source, 'retrievedAt') ? source.retrievedAt : now, 'Waktu pengambilan'),
    sourceUpdatedAt: timestamp(source.sourceUpdatedAt, 'Waktu pembaruan sumber'),
    ...(Object.hasOwn(source, 'stale') ? { stale: source.stale } : {}),
  };
}

function identityKind(value, fallback = 'unresolved') {
  const kind = value ?? fallback;
  if (!['fictional', 'real', 'unresolved'].includes(kind)) fail('Jenis identitas pemain atau klub tidak valid.');
  return kind;
}

function positionGroup(position) {
  if (position === 'GK') return 'goalkeeper';
  if (['CB', 'LB', 'RB', 'LWB', 'RWB'].includes(position)) return 'defender';
  if (['CM', 'CDM', 'CAM', 'LM', 'RM'].includes(position)) return 'midfielder';
  if (['ST', 'CF', 'LW', 'RW'].includes(position)) return 'attacker';
  return 'unknown';
}

function precisePosition(value) {
  if (value == null || value === '') return null;
  const result = normalizePosition(value);
  if (!result) fail('Posisi utama atau alternatif tidak dikenali.');
  return result;
}

function shirtNumber(value) {
  if (value == null) return null;
  if (!Number.isInteger(value) || value < 1 || value > 99) fail('Nomor pemain harus 1–99 atau kosong.');
  return value;
}

/** Provider-reported age, never guessed from name or shirt number. */
function playerAge(value) {
  if (value == null) return null;
  if (!Number.isInteger(value) || value < 12 || value > 75)
    fail('Usia pemain harus bilangan 12–75 tahun atau kosong.');
  return value;
}

function appearance(value) {
  if (value != null && !record(value)) fail('Penampilan pemain harus berupa objek.');
  const data = value ?? {};
  // These are local asset identifiers only. Importing a roster never loads an
  // image, model, URL, script, or arbitrary filesystem path.
  const result = {
    status: identifier(data.status ?? 'placeholder', 'Status penampilan', false),
    modelAssetId: data.modelAssetId == null ? null : identifier(data.modelAssetId, 'ID model penampilan', false),
    presetId: data.presetId == null ? null : identifier(data.presetId, 'ID preset penampilan', false),
  };
  if ([result.modelAssetId, result.presetId].some(id => id && /^(?:https?|data|javascript|file|blob):/i.test(id))) fail('Penampilan menerima ID aset lokal, bukan URL.');
  return result;
}

function normalizeProfile(value, playerId, primaryPosition, kind) {
  if (value != null && !record(value)) fail('Profil pemain harus berupa objek.');
  const profile = value ?? {};
  if (profile.playerId != null && profile.playerId !== playerId) fail('ID profil tidak cocok dengan identitas pemain.');
  if (profile.attributes != null && !record(profile.attributes)) fail('Atribut pemain harus berupa objek.');
  if (profile.ratings != null && !record(profile.ratings)) fail('Metadata penilaian harus berupa objek.');
  const ratings = profile.ratings ?? {};
  const alternate = profile.alternatePositions ?? profile.roles?.alternate ?? [];
  if (!Array.isArray(alternate) || alternate.length > 14) fail('Daftar posisi alternatif tidak valid.');
  const provenance = profile.provenance ?? ratings.provenance ?? {};
  const attributeConfidence = profile.attributeConfidence ?? ratings.attributeConfidence ?? {};
  if (!record(provenance) || !record(attributeConfidence)) fail('Sumber atribut tidak valid.');
  const ratingSource = profile.source ?? ratings.source;
  const sourceLabel = profile.sourceLabel ?? ratings.sourceLabel;
  const revision = profile.revision ?? ratings.revision ?? 1;
  if (!Number.isSafeInteger(revision) || revision < 1) fail('Revisi penilaian tidak valid.');
  return createPlayerProfile({
    playerId,
    identityKind: identityKind(profile.identityKind, kind),
    primaryPosition,
    alternatePositions: alternate.map(precisePosition).filter(Boolean),
    preferredFoot: profile.preferredFoot,
    weakFoot: profile.weakFoot,
    skillMoves: profile.skillMoves,
    attributes: profile.attributes ?? {},
    source: ratingSource == null ? undefined : text(ratingSource, 'Sumber penilaian'),
    sourceLabel: sourceLabel == null ? undefined : text(sourceLabel, 'Nama sumber penilaian'),
    revision,
    confidence: profile.confidence ?? ratings.confidence,
    assessedAt: timestamp(profile.assessedAt ?? ratings.assessedAt, 'Waktu penilaian'),
    provenance: Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, provenance[key] == null ? null : text(provenance[key], 'Sumber atribut')])),
    attributeConfidence,
    appearance: appearance(profile.appearance),
  });
}

function assertCalibrationIdentity(playerId, profile, kind) {
  if ((kind === 'real' || profile.identityKind === 'real' || playerId.startsWith('api-football:'))
    && profile.ratings.source === 'prototype-calibration') fail('Kalibrasi pemain demo tidak dapat dipakai sebagai penilaian pemain asli.');
}

function normalizePlayerIdentity(player, kind) {
  if (!record(player)) fail('Setiap pemain harus berupa objek.');
  const id = identifier(player.id, 'ID pemain');
  const primaryPosition = precisePosition(player.primaryPosition ?? player.profile?.primaryPosition ?? player.profile?.roles?.primary);
  let group = player.positionGroup == null ? positionGroup(primaryPosition) : text(player.positionGroup, 'Kelompok posisi', 20).toLowerCase();
  if (!GROUPS.has(group)) fail('Kelompok posisi harus goalkeeper, defender, midfielder, attacker, atau unknown.');
  if (primaryPosition && group === 'unknown') group = positionGroup(primaryPosition);
  if (primaryPosition && group !== positionGroup(primaryPosition)) fail('Kelompok posisi bertentangan dengan posisi utama pemain.');
  const profile = normalizeProfile(player.profile, id, primaryPosition, kind);
  assertCalibrationIdentity(id, profile, kind);
  return { id, primaryPosition, positionGroup: group, profile };
}

/**
 * Optional real club profile from /teams?id. It carries its own age/staleness
 * because monthly team metadata and weekly squads have independent TTLs.
 * Validation also applies to user-imported JSON before it may enter the UI.
 */
function normalizeTeamDetails(value) {
  if(value==null)return null;
  if(!record(value))fail('Profil klub harus berupa objek.');
  const details={};
  if(value.founded!=null){
    if(!Number.isSafeInteger(value.founded)||value.founded<1700||value.founded>2100)
      fail('Tahun pendirian klub tidak valid.');
    details.founded=value.founded;
  }
  if(value.venue!=null){
    if(!record(value.venue))fail('Stadion klub harus berupa objek.');
    const venue={name:text(value.venue.name,'Nama stadion',120)};
    if(value.venue.city!=null)venue.city=text(value.venue.city,'Kota stadion',100);
    if(value.venue.surface!=null)venue.surface=text(value.venue.surface,'Permukaan stadion',40);
    if(value.venue.capacity!=null){
      if(!Number.isSafeInteger(value.venue.capacity)
        ||value.venue.capacity<=0||value.venue.capacity>250000)
        fail('Kapasitas stadion harus positif dan masuk akal.');
      venue.capacity=value.venue.capacity;
    }
    details.venue=venue;
  }
  if(!details.venue&&details.founded==null)
    fail('Profil klub harus berisi tahun pendirian atau stadion yang valid.');
  if(value.retrievedAt!=null)
    details.retrievedAt=timestamp(value.retrievedAt,'Waktu pengambilan profil klub',false);
  if(Object.hasOwn(value,'stale')){
    if(typeof value.stale!=='boolean')
      fail('Status cache profil klub harus berupa boolean.');
    details.stale=value.stale;
  }
  return details;
}

function normalizeClub(value, fallbackSource, now) {
  if (!record(value)) fail('Setiap klub harus berupa objek.');
  const id = identifier(value.id, 'ID klub');
  const name = text(value.name, 'Nama klub');
  const kind = identityKind(value.identityKind);
  if (!Array.isArray(value.players) || !value.players.length || value.players.length > MAX_PLAYERS) fail('Skuad harus berisi 1–64 pemain.');
  const ids = new Set();
  const players = value.players.map(player => {
    const identity = normalizePlayerIdentity(player, kind);
    if (ids.has(identity.id)) fail(`ID pemain duplikat dalam ${name}: ${identity.id}.`);
    ids.add(identity.id);
    const age = playerAge(player.age);
    return {
      ...identity, name: text(player.name, 'Nama pemain'), number: shirtNumber(player.number),
      ...(age === null ? {} : { age }),
    };
  });
  // Competition metadata is optional and must be provided by the catalog or
  // upstream source. Never infer a league from a famous club name.
  const country = value.country == null ? null : text(value.country, 'Negara klub', 70);
  const league = value.league == null ? null : text(value.league, 'Kompetisi klub', 90);
  const teamDetails=normalizeTeamDetails(value.teamDetails);
  return {
    id, name, shortName: text(value.shortName ?? name, 'Nama singkat klub', 40), identityKind: kind,
    ...(country ? { country } : {}), ...(league ? { league } : {}),
    ...(teamDetails ? {teamDetails} : {}),
    source: sourceMetadata(value.source, fallbackSource, now), players,
  };
}

function normalizePlayerHistory(value, clubs) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_PLAYER_HISTORY) fail(`Riwayat profil harus berupa daftar maksimal ${MAX_PLAYER_HISTORY} pemain.`);
  const activeIds = new Set(clubs.flatMap(club => club.players.map(player => player.id)));
  const ids = new Set();
  return value.map(entry => {
    if (!record(entry) || !record(entry.profile) || entry.profile.playerId !== entry.id) fail('ID profil riwayat harus cocok dengan identitas pemain.');
    const player = normalizePlayerIdentity(entry, 'unresolved');
    if (ids.has(player.id)) fail('ID pemain duplikat dalam riwayat profil.');
    if (activeIds.has(player.id)) fail('Riwayat profil tidak boleh memuat pemain yang masih berada dalam skuad.');
    ids.add(player.id);
    // Active imports retain their established permissive normalization. Archived
    // assessments must instead reject invalid values, never erase them as null.
    const profile = entry.profile;
    if (profile.roles != null && !record(profile.roles)) fail('Posisi riwayat profil tidak valid.');
    if ([profile.primaryPosition, profile.roles?.primary].some(value => value != null && value !== '' && precisePosition(value) !== player.primaryPosition)) fail('Posisi utama riwayat profil bertentangan.');
    if (Object.entries(profile.attributes ?? {}).some(([key, rating]) => !ATTRIBUTE_KEYS.includes(key) || (rating != null && !isValidRating(rating)))) fail('Atribut riwayat profil tidak valid.');
    if (profile.preferredFoot != null && !['left', 'right'].includes(profile.preferredFoot)) fail('Kaki dominan riwayat profil tidak valid.');
    if (['weakFoot', 'skillMoves'].some(key => profile[key] != null && (!Number.isInteger(profile[key]) || profile[key] < 1 || profile[key] > 5))) fail('Metadata bintang riwayat profil tidak valid.');
    const validConfidence = value => value == null || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1);
    if (![profile.confidence, profile.ratings?.confidence].every(validConfidence)) fail('Keyakinan riwayat profil tidak valid.');
    for (const values of [profile.attributeConfidence, profile.ratings?.attributeConfidence]) {
      if (values != null && (!record(values) || Object.entries(values).some(([key, confidence]) => !ATTRIBUTE_KEYS.includes(key) || !validConfidence(confidence)))) fail('Keyakinan atribut riwayat profil tidak valid.');
    }
    if (!hasRetainedProfile(player)) fail('Riwayat profil harus memuat penilaian, penampilan, atau metadata pemain.');
    return player;
  });
}

function normalizeCatalog(value, now) {
  if (!record(value) || value.schemaVersion !== 1) fail('Format katalog harus memakai schemaVersion 1.');
  const revision = value.revision ?? 1;
  if (!Number.isSafeInteger(revision) || revision < 1) fail('Revisi katalog tidak valid.');
  if (!Array.isArray(value.clubs) || !value.clubs.length || value.clubs.length > MAX_CLUBS) fail('Katalog harus berisi 1–16 klub.');
  const source = sourceMetadata(value.source, null, now);
  const clubs = value.clubs.map(club => normalizeClub(club, source, now));
  if (new Set(clubs.map(club => club.id)).size !== clubs.length) fail('ID klub duplikat dalam katalog.');
  const playerHistory = normalizePlayerHistory(value.playerHistory, clubs);
  return { schemaVersion: 1, revision, source, clubs, ...(playerHistory.length ? { playerHistory } : {}) };
}

function numericProviderId(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) fail(`${label} API-Football tidak valid.`);
  return value;
}

function apiFootballCatalog(value, now) {
  if (value.get !== 'players/squads') fail('Respons API-Football harus berasal dari players/squads.');
  if (!(Array.isArray(value.errors) && value.errors.length === 0)
    && !(record(value.errors) && Object.keys(value.errors).length === 0)) fail('API-Football mengembalikan kesalahan; skuad lama dipertahankan.');
  if (!Array.isArray(value.response) || !value.response.length || value.response.length > MAX_CLUBS) fail('Respons API-Football harus berisi 1–16 klub.');
  if (value.results != null && value.results !== value.response.length) fail('Jumlah hasil API-Football tidak konsisten.');
  if (value.paging?.total > 1) fail('Respons skuad belum lengkap; gabungkan halaman sebelum mengimpor.');
  const source = { provider: 'api-football', label: 'API-Football · skuad', retrievedAt: timestamp(now, 'Waktu pengambilan', false), sourceUpdatedAt: null };
  return normalizeCatalog({
    schemaVersion: 1, revision: 1, source,
    clubs: value.response.map(entry => {
      if (!record(entry) || !record(entry.team) || !Array.isArray(entry.players)
        || !entry.players.length || entry.players.length > MAX_PLAYERS) fail('Isi respons skuad API-Football harus berisi 1–64 pemain per klub.');
      const name = text(entry.team.name, 'Nama klub');
      return {
        id: `api-football:team:${numericProviderId(entry.team.id, 'ID klub')}`,
        name, shortName: name.slice(0, 40), identityKind: 'real', source,
        // /players/squads generally has no league data. Keep only explicit
        // provider metadata; do not guess a club's country or competition.
        ...(entry.team.country != null ? { country: entry.team.country } : {}),
        ...(entry.league?.name != null ? { league: entry.league.name } : {}),
        players: entry.players.map(player => {
          if (!record(player)) fail('Pemain API-Football tidak valid.');
          const group = typeof player.position === 'string' ? player.position.trim().toLowerCase() : 'unknown';
          if (!GROUPS.has(group)) fail('Kelompok posisi API-Football tidak dikenali.');
          return {
            id: `api-football:player:${numericProviderId(player.id, 'ID pemain')}`,
            name: player.name, number: player.number ?? null, primaryPosition: null,
            positionGroup: group,
            ...(player.age == null ? {} : { age:player.age }),
            profile: { identityKind: 'real', appearance: { status: 'placeholder' } },
          };
        }),
      };
    }),
  }, now);
}

/** Validates plain data only; never fetches assets or infers abilities from names. */
export function parseRosterImport(input, { now = new Date() } = {}) {
  let serialized;
  try { serialized = typeof input === 'string' ? input : JSON.stringify(input); }
  catch { fail('Data skuad tidak dapat dibaca sebagai JSON.'); }
  if (typeof serialized !== 'string' || new TextEncoder().encode(serialized).byteLength > MAX_BYTES) fail('Berkas skuad harus JSON berukuran maksimal 1 MiB.');
  let value;
  try { value = JSON.parse(serialized); }
  catch { fail('JSON skuad tidak valid.'); }
  const capturedAt = timestamp(now, 'Waktu pengambilan', false);
  if (!record(value)) fail('Data skuad harus berupa objek JSON.');
  return freeze(value.schemaVersion === 1 ? normalizeCatalog(value, capturedAt) : apiFootballCatalog(value, capturedAt));
}

const assessed = profile => Object.values(profile?.attributes ?? {}).some(value => typeof value === 'number' && Number.isFinite(value));
const hasAppearance = profile => Boolean(profile?.appearance?.modelAssetId || profile?.appearance?.presetId);
const hasRetainedProfile = player => assessed(player.profile) || hasAppearance(player.profile) || Boolean(player.primaryPosition)
  || player.profile.alternatePositions.length > 0 || ['preferredFoot', 'weakFoot', 'skillMoves'].some(key => player.profile[key] != null);

function preserveCalibration(incoming, previous, kind = incoming.profile.identityKind) {
  if (!previous) return incoming;
  // A formerly fictional ID cannot import its demo abilities or metadata into
  // a real identity, including when the previous profile came from history.
  assertCalibrationIdentity(incoming.id, previous.profile, incoming.profile.identityKind === 'real' ? 'real' : kind);
  const keepRatings = !assessed(incoming.profile) && assessed(previous.profile);
  const keepAppearance = !hasAppearance(incoming.profile) && hasAppearance(previous.profile);
  const keepRole = !incoming.primaryPosition && previous.primaryPosition
    && (incoming.positionGroup === 'unknown' || positionGroup(previous.primaryPosition) === incoming.positionGroup);
  const keepMetadata = ['preferredFoot', 'weakFoot', 'skillMoves'].some(key => incoming.profile[key] == null && previous.profile[key] != null)
    || (!incoming.profile.alternatePositions.length && previous.profile.alternatePositions.length > 0);
  if (!keepRatings && !keepAppearance && !keepRole && !keepMetadata) return incoming;
  const ratingProfile = keepRatings ? previous.profile : incoming.profile;
  // Independent scouting can supply a precise role even when the roster feed
  // only reports a broad category; preserve it only while that category agrees.
  const primary = incoming.primaryPosition ?? (keepRole ? previous.primaryPosition : null);
  const profile = normalizeProfile({
    ...ratingProfile,
    identityKind: incoming.profile.identityKind,
    preferredFoot: incoming.profile.preferredFoot ?? previous.profile.preferredFoot,
    weakFoot: incoming.profile.weakFoot ?? previous.profile.weakFoot,
    skillMoves: incoming.profile.skillMoves ?? previous.profile.skillMoves,
    alternatePositions: incoming.profile.alternatePositions.length ? incoming.profile.alternatePositions : previous.profile.alternatePositions,
    appearance: keepAppearance ? previous.profile.appearance : incoming.profile.appearance,
  }, incoming.id, primary, incoming.profile.identityKind);
  assertCalibrationIdentity(incoming.id, profile, kind);
  return { ...incoming, primaryPosition: primary, positionGroup: incoming.positionGroup === 'unknown' ? positionGroup(primary) : incoming.positionGroup, profile };
}

/** Replace only incoming clubs atomically; retain all other club snapshots. */
export function mergeCatalog(existing, incoming) {
  const before = normalizeCatalog(existing, null);
  const after = normalizeCatalog(incoming, null);
  const knownPlayers = new Map((before.playerHistory ?? []).map(player => [player.id, player]));
  for (const club of before.clubs) for (const player of club.players) {
    const known = knownPlayers.get(player.id);
    if (!known || (!assessed(known.profile) && assessed(player.profile))
      || (assessed(known.profile) === assessed(player.profile) && player.profile.ratings.revision > known.profile.ratings.revision)) knownPlayers.set(player.id, player);
  }
  for (const player of after.playerHistory ?? []) knownPlayers.set(player.id, preserveCalibration(player, knownPlayers.get(player.id)));
  const clubs = new Map(before.clubs.map(club => [club.id, club]));
  for (const club of after.clubs) clubs.set(club.id, {
    ...club, players: club.players.map(player => preserveCalibration(player, knownPlayers.get(player.id), club.identityKind)),
  });
  if (clubs.size > MAX_CLUBS) fail('Katalog gabungan melebihi batas 16 klub.');
  const activeIds = new Set([...clubs.values()].flatMap(club => club.players.map(player => player.id)));
  if (after.playerHistory?.some(player => activeIds.has(player.id))) fail('Riwayat impor bertentangan dengan pemain yang masih berada dalam skuad.');
  // Only profiles are retained after departure; membership, names and shirt
  // numbers always come from the current club feed when that player returns.
  const playerHistory = [...knownPlayers.values()].filter(player => !activeIds.has(player.id) && hasRetainedProfile(player))
    .map(({ id, primaryPosition, positionGroup, profile }) => ({ id, primaryPosition, positionGroup, profile }));
  if (playerHistory.length > MAX_PLAYER_HISTORY) fail(`Riwayat profil gabungan melebihi batas ${MAX_PLAYER_HISTORY} pemain; katalog lama dipertahankan.`);
  const revision = Math.max(before.revision, after.revision) + 1;
  if (!Number.isSafeInteger(revision)) fail('Revisi katalog melebihi batas.');
  return freeze({ schemaVersion: 1, revision, source: after.source, clubs: [...clubs.values()], ...(playerHistory.length ? { playerHistory } : {}) });
}

export function createDefaultLineup(club) {
  const result = Object.fromEntries(LINEUP_SLOTS.map(slot => [slot, null]));
  if (!Array.isArray(club?.players)) return result;
  const used = new Set();
  const priorities = [
    (player, slot) => player.primaryPosition === slot,
    (player, slot) => player.profile?.alternatePositions?.includes(slot),
    (player, slot) => player.positionGroup === positionGroup(slot),
    () => true,
  ];
  for (const preferred of priorities) for (const slot of LINEUP_SLOTS) {
    if (result[slot]) continue;
    const selected = club.players.find(player => !used.has(player.id)
      && (slot === 'GK' ? player.positionGroup === 'goalkeeper' : player.positionGroup !== 'goalkeeper')
      && preferred(player, slot));
    if (selected) { result[slot] = selected.id; used.add(selected.id); }
  }
  return result;
}

export function validateLineup(club, lineup) {
  const errors = [];
  if (!club || !Array.isArray(club.players)) return { valid: false, errors: ['Skuad klub tidak tersedia.'] };
  if (!record(lineup)) return { valid: false, errors: ['Susunan pemain harus berupa lima slot posisi.'] };
  if (Object.keys(lineup).some(slot => !LINEUP_SLOTS.includes(slot))) errors.push('Susunan hanya boleh berisi GK, CB, LM, RM, dan ST.');
  const used = new Set();
  for (const slot of LINEUP_SLOTS) {
    const id = lineup[slot];
    const player = club.players.find(item => item.id === id);
    if (!player) { errors.push(`${slot}: pilih pemain dari skuad ${club.name}.`); continue; }
    if (used.has(id)) errors.push(`${player.name} dipilih lebih dari sekali.`);
    used.add(id);
    if (slot === 'GK' && player.positionGroup !== 'goalkeeper') errors.push('GK wajib diisi penjaga gawang.');
    if (slot !== 'GK' && player.positionGroup === 'goalkeeper') errors.push(`${slot} harus diisi pemain lapangan.`);
  }
  return { valid: errors.length === 0, errors };
}

function fingerprint(value) {
  // Non-security change identifier, never an integrity or authentication check.
  let hash = 2166136261;
  for (const character of JSON.stringify(value)) hash = Math.imul(hash ^ character.codePointAt(0), 16777619) >>> 0;
  return hash.toString(16).padStart(8, '0');
}

export function createMatchSetup(catalog, selection) {
  const data = normalizeCatalog(catalog, null);
  if (!record(selection)) fail('Pilih kedua klub dan susunan pemain sebelum bermain.');
  if (selection.homeClubId === selection.awayClubId) fail('Pilih dua klub yang berbeda.');
  const teams = {}, lineups = {};
  const allPlayers = new Set();
  for (const side of ['home', 'away']) {
    const club = data.clubs.find(item => item.id === selection[`${side}ClubId`]);
    if (!club) fail(`Klub ${side === 'home' ? 'tuan rumah' : 'lawan'} tidak tersedia.`);
    const lineup = selection[`${side}Lineup`];
    const validation = validateLineup(club, lineup);
    if (!validation.valid) fail(validation.errors.join(' '));
    teams[side] = { id: club.id, name: club.name, shortName: club.shortName, source: club.source };
    // Optional pre-match controls; omit defaults to preserve historic snapshots.
    const style = selection[side + 'Style'];
    if (style != null && !['balanced', 'defensive', 'attacking'].includes(style))
      fail('Pendekatan taktik tim tidak valid.');
    if (style && style !== 'balanced') teams[side].style = style;
    const formation = selection[side + 'Formation'];
    if (formation != null && !isFormation(formation)) fail('Formasi 5v5 tidak dikenal.');
    if (formation && formation !== 'diamond') teams[side].formation = formation;
    const instructions = normalizeInstructions(selection[side + 'Instructions']);
    if (Object.keys(instructions).length) teams[side].instructions = instructions;
    const selectedOutfield = LINEUP_SLOTS.filter(slot => slot !== 'GK').map(slot => lineup[slot]);
    for (const [kind, field] of [['CornerTakerId', 'cornerTakerId'], ['KickinTakerId', 'kickinTakerId']]) {
      const taker = selection[side + kind];
      if (taker != null) {
        if (typeof taker !== 'string' || !selectedOutfield.includes(taker))
          fail('Eksekutor bola mati harus pemain lapangan inti tim yang sesuai.');
        teams[side][field] = taker;
      }
    }
    const captainId = selection[side + 'CaptainId'];
    if (captainId != null) {
      if (typeof captainId !== 'string' || !Object.values(lineup).includes(captainId))
        fail('Kapten harus merupakan pemain inti yang sah.');
      teams[side].captainPlayerId = captainId;
    }
    lineups[side] = LINEUP_SLOTS.map(slot => {
      const player = club.players.find(item => item.id === lineup[slot]);
      if (allPlayers.has(player.id)) fail('Pemain yang sama tidak dapat berada pada kedua tim.');
      allPlayers.add(player.id);
      return { slot, playerId: player.id, name: player.name, number: player.number, profile: player.profile };
    });
  }
  const compact = { catalogRevision: data.revision, teams, lineups };
  return freeze({ schemaVersion: 1, revision: `setup-${data.revision}-${fingerprint(compact)}`, ...compact });
}

function demoProfile(id, originalId, position, overrides = {}) {
  if (originalId) return normalizeProfile({ ...attachPlayerProfile({ id: originalId }).profile, playerId: id }, id, position, 'fictional');
  const attributes = Object.fromEntries(OUTFIELD_ATTRIBUTE_KEYS.map(key => [key, 66]));
  Object.assign(attributes, overrides);
  if (position === 'GK') Object.assign(attributes, { gkDiving: 69, gkHandling: 71, gkKicking: 66, gkReflexes: 72, gkPositioning: 70 });
  return createPlayerProfile({
    playerId: id, identityKind: 'fictional', primaryPosition: position,
    alternatePositions: position === 'CM' ? ['LM', 'RM'] : [],
    preferredFoot: 'right', weakFoot: 3, skillMoves: position === 'GK' ? 1 : 2,
    attributes, source: 'prototype-calibration', sourceLabel: 'Kalibrasi prototipe',
    appearance: { status: 'prototype', modelAssetId: 'procedural-footballer', presetId: id.split(':').at(-1) },
  });
}

/** Original playable fixtures. They do not represent a real club or feed. */
export function createDemoCatalog() {
  const source = { provider: 'prototype', label: 'Skuad demo orisinal', retrievedAt: null, sourceUpdatedAt: null };
  const definitions = [
    ['nusa', 'NUSA FC', [
      ['bagas', 'BAGAS', 1, 'GK', 'hg'], ['wira', 'WIRA', 4, 'CB', 'h1'],
      ['raka', 'RAKA', 7, 'LM', 'h2'], ['nabil', 'NABIL', 8, 'RM', 'h3'], ['ardi', 'ARDI', 10, 'ST', 'h4'],
      ['satya', 'SATYA', 12, 'GK'], ['rendi', 'RENDI', 5, 'CB', null, { tackling: 76, defensiveAwareness: 73, strength: 75 }],
      ['yoga', 'YOGA', 6, 'CM', null, { shortPassing: 77, vision: 74, stamina: 77 }],
      ['ilham', 'ILHAM', 9, 'ST', null, { finishing: 76, shotPower: 74, attackPositioning: 75 }],
    ]],
    ['samudra', 'SAMUDRA', [
      ['reza', 'REZA', 1, 'GK', 'vg'], ['fajar', 'FAJAR', 5, 'CB', 'v1'],
      ['mika', 'MIKA', 11, 'LM', 'v2'], ['dimas', 'DIMAS', 6, 'RM', 'v3'], ['bima', 'BIMA', 9, 'ST', 'v4'],
      ['faris', 'FARIS', 12, 'GK'], ['jatmiko', 'JATMIKO', 4, 'CB', null, { tackling: 73, interceptions: 74, strength: 79 }],
      ['adit', 'ADIT', 8, 'CM', null, { shortPassing: 75, longPassing: 77, stamina: 79 }],
      ['rafi', 'RAFI', 10, 'ST', null, { finishing: 73, sprintSpeed: 79, acceleration: 77 }],
    ]],
  ];
  return freeze({
    schemaVersion: 1, revision: 1, source,
    clubs: definitions.map(([key, name, rows]) => ({
      id: `demo:club:${key}`, name, shortName: name, identityKind: 'fictional', source: { ...source },
      players: rows.map(([key, name, number, position, originalId, overrides]) => {
        const id = `demo:player:${key}`;
        return { id, name, number, primaryPosition: position, positionGroup: positionGroup(position), profile: demoProfile(id, originalId, position, overrides) };
      }),
    })),
  });
}
