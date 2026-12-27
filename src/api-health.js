import {readBoundedSourceBody} from './roster-source-client.js';

/**
 * Read-only public Worker diagnostics. These are local D1 usage counters,
 * NEVER the provider account's authoritative remaining-day quota.
 * `configured` does not authenticate the API key.
 */
const safeInt=(value,min,max)=>Number.isSafeInteger(value)&&value>=min&&value<=max?value:null;
const localDate=(value)=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value))
    return null;
  const timestamp=Date.parse(value);
  if(!Number.isFinite(timestamp))return null;
  return new Date(timestamp).toLocaleString('id-ID',{
    timeZone:'Asia/Makassar',day:'2-digit',month:'short',year:'numeric',
    hour:'2-digit',minute:'2-digit',hour12:false,
  })+' WITA';
};
export function evaluateApiHealth(payload){
  const status=payload?.status;
  if(!['configured','unconfigured','invalid-configuration','storage-unavailable'].includes(status))
    return {state:'unavailable',summary:'Status API belum dapat dibaca dari server Site.',fields:[]};
  if(status!=='configured'){
    const map={
      unconfigured:'Secret API_FOOTBALL_KEY belum dibaca server.',
      'invalid-configuration':'FOOTBALL_TEAM_IDS belum valid.',
      'storage-unavailable':'Database D1 atau migrasi roster_cache belum siap.',
    };
    return {state:'needs-setup',summary:map[status],fields:[]};
  }
  const clubs=safeInt(payload.clubsConfigured,1,8);
  const cache=payload.cache;
  const quota=payload.quota;
  if(clubs===null||!cache||!quota)
    return {state:'unavailable',summary:'Versi Site belum menyediakan statistik kuota lengkap.',fields:[]};
  const cached=safeInt(cache.cachedClubs,0,8);
  const fresh=safeInt(cache.freshClubs,0,8);
  const stale=safeInt(cache.staleClubs,0,8);
  const retrying=safeInt(cache.retryingClubs,0,8);
  const remaining=safeInt(quota.workerRemainingToday,0,80);
  const used=safeInt(quota.workerRequestsToday,0,80);
  const limit=safeInt(quota.workerDailyLimit,1,100);
  const minuteRemaining=safeInt(quota.workerRemainingThisMinute,0,8);
  const minuteLimit=safeInt(quota.workerMinuteLimit,1,10);
  if([cached,fresh,stale,retrying,remaining,used,limit,minuteRemaining,minuteLimit].some(x=>x===null)
    ||cached>clubs||fresh+stale>cached||retrying>clubs
    ||remaining+used!==limit||remaining>limit||minuteRemaining>minuteLimit
    ||quota.source!=='worker-local-reservations'
    ||typeof quota.providerNearLimit!=='boolean')
    return {state:'unavailable',summary:'Data kuota server tidak konsisten; periksa versi deployment.',fields:[]};
  const reset=localDate(quota.nextDailyResetAt);
  const last=cache.lastFetchedAt===null?null:localDate(cache.lastFetchedAt);
  if(!reset||(cache.lastFetchedAt!==null&&!last))
    return {state:'unavailable',summary:'Waktu cache atau reset API tidak valid.',fields:[]};
  const canFetch=remaining>0&&minuteRemaining>0&&!quota.providerNearLimit;
  const state=clubs<2?'needs-setup':fresh<2||stale||retrying||!canFetch?'caution':'ready';
  const summary=clubs<2?'Pertandingan 11v11 nyata memerlukan dua klub API berbeda.'
    :quota.providerNearLimit?'Cadangan kuota provider tersentuh; gunakan skuad tersimpan.'
      :remaining===0?'Anggaran API Worker hari ini habis; gunakan cache sampai reset.'
        :minuteRemaining===0?'Batas menit tercapai. Pembacaan cache tetap tersedia.'
          :stale?'Sebagian skuad menggunakan cache lama; permainan tetap memerlukan validasi 11v11.'
            :fresh<2?'Belum ada dua skuad segar. Mulai pertandingan hanya setelah data pemain divalidasi.'
              :'Cache klub tersedia. Ini tidak membuktikan autentikasi API saat ini.';
  const fields=[
    ['Klub terkonfigurasi',String(clubs)],
    ['Skuad cache segar',fresh+' dari '+clubs],
    ['Skuad cache lama',String(stale)],
    ['Klub menunggu retry',String(retrying)],
    ['Anggaran Worker tersisa',remaining+' dari '+limit+' request/hari'],
    ['Kuota menit Worker',minuteRemaining+' dari '+minuteLimit+' request/menit'],
    ['Pembaruan cache terakhir',last??'Belum ada data'],
    ['Reset anggaran lokal',reset],
  ];
  return {state,summary,fields,quotaExhausted:!canFetch,
    note:'Angka ini hanya pemakaian Worker Hyperfootball, bukan sisa kuota akun API-Football. Pemeriksaan status tidak memakai kuota penyedia. Kunci API tidak pernah diperlihatkan.'};
}

/** GET status only, no API-Football provider calls or browser credentials. */
export async function fetchApiHealth({fetcher=fetch,signal}={}){
  const response=await fetcher('/api/roster-status',{
    method:'GET',headers:{Accept:'application/json'},
    cache:'no-store',redirect:'error',signal,
  });
  if(!response.ok&&response.status!==503)
    return evaluateApiHealth(null);
  const body=await readBoundedSourceBody(response);
  let json;
  try{json=JSON.parse(body);}
  catch{return evaluateApiHealth(null);}
  return evaluateApiHealth(json);
}
