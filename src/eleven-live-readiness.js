import {readBoundedSourceBody} from './roster-source-client.js';

/**
 * Public readiness is a server-side configuration check, NOT an authenticated
 * upstream API call. It never receives a secret or a list of team IDs.
 * Match day requires two *different* provider clubs; the default Al Nassr
 * search selects one and is therefore not sufficient for real 11v11.
 */
export function evaluateElevenReadiness(payload) {
  const status=payload?.status;
  if(status==='unconfigured')return {
    canFetch:false,reason:'unconfigured',
    message:'API-Football belum aktif di Site. Pengelola harus memasang API_FOOTBALL_KEY sebagai secret server.',
  };
  if(status==='invalid-configuration')return {
    canFetch:false,reason:'invalid-configuration',
    message:'Konfigurasi FOOTBALL_TEAM_IDS tidak valid. Isi 2–8 ID klub resmi yang berbeda pada server.',
  };
  if(status==='storage-unavailable')return {
    canFetch:false,reason:'storage-unavailable',
    message:'Cache belum siap. Periksa binding D1 bernama DB dan migrasi tabel roster_cache.',
  };
  if(status!=='configured')return {
    canFetch:false,reason:'invalid-response',
    message:'Status API tidak dikenal. Pastikan Site sudah memakai deployment Hyperfootball terbaru.',
  };
  const count=payload.clubsConfigured;
  if(!Number.isSafeInteger(count)||count<1||count>8)return {
    canFetch:false,reason:'invalid-response',
    message:'Jumlah klub terkonfigurasi tidak valid. Periksa versi Worker yang terpasang.',
  };
  if(count<2||payload.selectionMode!=='allowlisted-ids')return {
    canFetch:false,reason:'insufficient-clubs',
    message:'11v11 nyata membutuhkan minimal dua klub. Atur FOOTBALL_TEAM_IDS dengan 2–8 ID klub resmi berbeda di server (pencarian default hanya satu klub).',
  };
  return {
    canFetch:true,reason:'configured',
    message:'Konfigurasi server dan '+count+' klub siap diperiksa. Autentikasi API dan kelengkapan skuad belum terverifikasi.',
  };
}

/** The readiness probe consumes no API-Football quota or browser credentials. */
export async function fetchElevenReadiness({fetcher=fetch,signal}={}) {
  const response=await fetcher('/api/roster-status',{
    method:'GET',headers:{Accept:'application/json'},
    cache:'no-store',redirect:'error',signal,
  });
  if(!response.ok&&response.status!==503)
    return evaluateElevenReadiness(null);
  const body=await readBoundedSourceBody(response);
  let payload;
  try {payload=JSON.parse(body);}
  catch {return evaluateElevenReadiness(null);}
  return evaluateElevenReadiness(payload);
}
