import { mergeCatalog } from './roster.js';

export const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const STATES = new Set(['ready', 'partial', 'unconfigured', 'unavailable']);
const fallback = {
  ready: 'Data klub tersedia. Perubahan dipakai setelah menyimpan susunan.',
  partial: 'Sebagian data lama dipakai. Periksa tanggal pengambilan klub.',
  unconfigured: 'Sumber API belum dihubungkan. Skuad demo tetap dapat dimainkan.',
  unavailable: 'Sumber data tidak tersedia. Skuad lokal tetap aman.',
};
const safeMessage = (value, status) =>
  typeof value === 'string' && value.trim()
    ? value.trim().replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 240)
    : fallback[status];

export function applyRosterSource(currentCatalog, payload, { responseOK = true } = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)
    || !STATES.has(payload.status)) throw new TypeError('Respons sumber skuad tidak valid.');
  const { status } = payload;
  if (status !== 'ready' && status !== 'partial') {
    return { status, catalog: currentCatalog, importedClubs: 0, message: safeMessage(payload.message, status) };
  }
  if (!responseOK || !payload.catalog || !Array.isArray(payload.catalog.clubs)
    || !payload.catalog.clubs.length) throw new TypeError('Katalog API belum lengkap.');
  // The existing atomic merge validates all identities, duplicates, rating
  // provenance, membership and the entire catalog before anything changes.
  const catalog = mergeCatalog(currentCatalog, payload.catalog);
  return {
    status, catalog, importedClubs: payload.catalog.clubs.length,
    message: safeMessage(payload.message, status),
    retrievedAt: typeof payload.catalog.source?.retrievedAt === 'string'
      ? payload.catalog.source.retrievedAt : null,
  };
}

/**
 * Only the existing same-origin Worker may contact API-Football.
 * A request has a 2 MiB bound and an AbortSignal supplied by the screen.
 * Never send credentials to this browser endpoint.
 */
export async function fetchRosterSource(currentCatalog, { fetcher = fetch, signal } = {}) {
  const response = await fetcher('/api/squads', {
    method: 'GET', headers: { Accept: 'application/json' },
    cache: 'no-store', signal,
  });
  const length = response.headers?.get?.('content-length');
  if (length != null && Number.isFinite(Number(length))
    && Number(length) > MAX_SOURCE_BYTES) throw new RangeError('Respons sumber skuad melebihi 2 MB.');
  const body = await response.text();
  if (new TextEncoder().encode(body).byteLength > MAX_SOURCE_BYTES)
    throw new RangeError('Respons sumber skuad melebihi 2 MB.');
  let payload;
  try { payload = JSON.parse(body); }
  catch { throw new TypeError('Respons sumber skuad bukan JSON.'); }
  if (!response.ok && payload?.status !== 'unavailable')
    throw new TypeError('Server data tidak merespons dengan benar.');
  return applyRosterSource(currentCatalog, payload, { responseOK: response.ok });
}
