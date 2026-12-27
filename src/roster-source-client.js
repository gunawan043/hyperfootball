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
  const importedIds = new Set(payload.catalog.clubs.map(club => club.id));
  const imported = catalog.clubs.filter(club => importedIds.has(club.id));
  const staleClubs = imported.filter(club => club.source?.stale === true).length;
  const dates = imported.map(club => club.source?.retrievedAt)
    .filter(value => typeof value === 'string')
    .sort((a, b) => a.localeCompare(b));
  // An inconsistent ready status cannot erase a validated stale warning.
  const resolvedStatus = staleClubs && status === 'ready' ? 'partial' : status;
  return {
    status: resolvedStatus, catalog, importedClubs: imported.length,
    importedClubIds: imported.map(club=>club.id),
    staleClubs, oldestRetrievedAt: dates[0] ?? null,
    message: safeMessage(payload.message, resolvedStatus),
    retrievedAt: typeof payload.catalog.source?.retrievedAt === 'string'
      ? payload.catalog.source.retrievedAt : null,
  };
}


/**
 * Bound the response WHILE reading, not after response.text() has already
 * allocated an arbitrary body. Uses a streaming reader on browsers/Workers.
 * The fallback covers small test doubles or response types without streams.
 */
export async function readBoundedSourceBody(response) {
  const announced = response.headers?.get?.('content-length');
  const tooLarge = () => new RangeError('Respons sumber skuad melebihi 2 MB.');
  if (announced != null && /^\d+$/.test(announced)
    && Number(announced) > MAX_SOURCE_BYTES) throw tooLarge();
  if (!response.body?.getReader) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_SOURCE_BYTES) throw tooLarge();
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_SOURCE_BYTES) {
        try { await reader.cancel(); } catch { /* limit failure still wins */ }
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/**
 * Only the existing same-origin Worker may contact API-Football.
 * A request has a 2 MiB bound and an AbortSignal supplied by the screen.
 * Never send credentials to this browser endpoint.
 */
export async function fetchRosterSource(currentCatalog, { fetcher = fetch, signal } = {}) {
  const response = await fetcher('/api/squads', {
    method: 'GET', headers: { Accept: 'application/json' },
    cache: 'no-store', signal, redirect: 'error',
  });
  const body = await readBoundedSourceBody(response);
  let payload;
  try { payload = JSON.parse(body); }
  catch { throw new TypeError('Respons sumber skuad bukan JSON.'); }
  if (!response.ok && payload?.status !== 'unavailable')
    throw new TypeError('Server data tidak merespons dengan benar.');
  return applyRosterSource(currentCatalog, payload, { responseOK: response.ok });
}
