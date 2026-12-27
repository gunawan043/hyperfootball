import {readBoundedSourceBody} from './roster-source-client.js';

/**
 * Translate the public, NO-UPSTREAM /api/roster-status response to a safe
 * summary for match and training screens.
 *
 * These figures count THIS Worker only; they are NOT the number of calls
 * left on the owner's entire API-Football account. Other clients sharing
 * the key may have used additional provider requests.
 */
const safeCount=(value,max=1_000_000)=>
  Number.isSafeInteger(value)&&value>=0&&value<=max?value:null;

export function interpretApiUsageStatus(payload) {
  if(!payload||typeof payload!=='object'||Array.isArray(payload))
    return {available:false,state:'unknown',
      headline:'Status kuota belum tersedia.',
      detail:'Periksa deployment Site dan endpoint /api/roster-status.'};
  if(payload.status==='unconfigured')
    return {available:false,state:'unconfigured',
      headline:'API-Football belum dikonfigurasi pada server.',
      detail:'Latihan demo tetap tersedia; kunci API tidak boleh disimpan di browser.'};
  if(payload.status==='storage-unavailable')
    return {available:false,state:'storage-unavailable',
      headline:'Database cache belum siap.',
      detail:'Periksa binding D1 DB dan migrasi roster_cache.'};
  if(payload.status==='invalid-configuration')
    return {available:false,state:'invalid-configuration',
      headline:'Konfigurasi klub API perlu diperbaiki.',
      detail:'Periksa FOOTBALL_TEAM_IDS pada pengaturan server.'};
  if(payload.status!=='configured')
    return {available:false,state:'unknown',
      headline:'Status kuota belum tersedia.',
      detail:'Periksa versi Worker yang terpasang pada Site.'};

  const quota=payload.quota;
  const used=safeCount(quota?.workerRequestsToday);
  const limit=safeCount(quota?.workerDailyLimit,100);
  const remaining=safeCount(quota?.workerRemainingToday,100);
  const minuteUsed=safeCount(quota?.workerRequestsThisMinute);
  const minuteLimit=safeCount(quota?.workerMinuteLimit,10);
  const minuteRemaining=safeCount(quota?.workerRemainingThisMinute,10);
  const reset=quota?.nextDailyResetAt;
  const time=typeof reset==='string'&&/^\d{4}-\d{2}-\d{2}T00:00:00(?:\.\d{3})?Z$/.test(reset)
    &&Number.isFinite(Date.parse(reset))?reset:null;
  if(quota?.source!=='worker-local-reservations'
    ||limit===null||limit<1||minuteLimit===null||minuteLimit<1
    ||used===null||used>limit||remaining===null||remaining!==limit-used
    ||minuteUsed===null||minuteUsed>minuteLimit||minuteRemaining===null
    ||minuteRemaining!==minuteLimit-minuteUsed||!time
    ||typeof quota.providerNearLimit!=='boolean')
    return {available:false,state:'unsupported',
      headline:'Penghitung kuota Worker belum tersedia.',
      detail:'Perbarui deployment untuk melihat penggunaan API. Jangan menganggap kuota penyedia masih tersisa.'};

  const cached=safeCount(payload.cache?.cachedClubs);
  const fresh=safeCount(payload.cache?.freshClubs);
  const stale=safeCount(payload.cache?.staleClubs);
  const configured=safeCount(payload.clubsConfigured,8);
  const cacheOK=cached!==null&&fresh!==null&&stale!==null&&configured!==null
    &&cached<=configured&&fresh+stale===cached;
  const isLimited=Boolean(quota.providerNearLimit||remaining===0);
  const state=isLimited?'paused':minuteRemaining===0?'minute-limited':'ready';
  const cacheDetail=cacheOK
    ?'Cache: '+fresh+'/'+configured+' klub segar'
      +(stale?' · '+stale+' klub cache lama':'')
    :'Kondisi cache klub belum dapat dipastikan.';
  return {
    available:true,state,used,limit,remaining,minuteUsed,minuteLimit,
    minuteRemaining,providerNearLimit:quota.providerNearLimit,
    resetUtc:time,cacheDetail,
    headline:quota.providerNearLimit
      ?'Permintaan provider dihentikan untuk menjaga cadangan harian.'
      :remaining===0?'Batas internal harian Worker sudah tercapai.'
        :minuteRemaining===0?'Batas per menit Worker sementara tercapai.'
          :'Anggaran request Hyperfootball tersedia.',
    detail:'Worker '+used+'/'+limit+' request hari ini · tersisa '+remaining
      +'. Per menit tersisa '+minuteRemaining+'/'+minuteLimit
      +'. Reset 00.00 UTC (08.00 WITA). '+cacheDetail
      +'. Angka ini BUKAN sisa kuota total akun API-Football.',
  };
}

/**
 * Same-origin status read, no credentials, no API-Football quota consumed.
 * Returned response is projected through a strict public field allowlist.
 */
export async function fetchApiUsageStatus({fetcher=fetch,signal}={}) {
  const response=await fetcher('/api/roster-status',{
    method:'GET',headers:{Accept:'application/json'},
    cache:'no-store',redirect:'error',signal,
  });
  if(!response.ok&&response.status!==503)
    return interpretApiUsageStatus(null);
  const body=await readBoundedSourceBody(response);
  let value;
  try {value=JSON.parse(body);}
  catch {return interpretApiUsageStatus(null);}
  return interpretApiUsageStatus(value);
}
