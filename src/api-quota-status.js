import {readBoundedSourceBody} from './roster-source-client.js';

/**
 * Read-only Site quota dashboard. These counters describe only upstream
 * requests reserved by THIS Hyperfootball Worker in shared D1, never the
 * total remaining quota for the user's API-Football account.
 *
 * No auth credential or provider request is needed to view this dashboard.
 */
export function summarizeApiQuota(payload) {
  if(!payload||typeof payload!=='object'||Array.isArray(payload))
    return {state:'unknown',text:'Pemantauan kuota belum tersedia pada Site ini.'};
  if(payload.status!=='configured') {
    const message={
      unconfigured:'API-Football belum dikonfigurasi pada server.',
      'invalid-configuration':'Daftar ID klub pada server perlu diperbaiki.',
      'storage-unavailable':'Database D1 belum tersedia untuk pemantauan kuota.',
    };
    return {
      state:payload.status==='unconfigured'?'unconfigured':'unknown',
      text:message[payload.status]??'Pemantauan kuota belum tersedia pada Site ini.',
    };
  }
  const q=payload.quota;
  const validNumber=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
  if(!q||q.source!=='worker-local-reservations'
    ||!validNumber(q.workerDailyLimit,1,100)
    ||!validNumber(q.workerMinuteLimit,1,10)
    ||!validNumber(q.workerRequestsToday,0,q.workerDailyLimit)
    ||!validNumber(q.workerRequestsThisMinute,0,q.workerMinuteLimit)
    ||!validNumber(q.workerRemainingToday,0,q.workerDailyLimit)
    ||!validNumber(q.workerRemainingThisMinute,0,q.workerMinuteLimit)
    ||q.workerRemainingToday!==q.workerDailyLimit-q.workerRequestsToday
    ||q.workerRemainingThisMinute!==q.workerMinuteLimit-q.workerRequestsThisMinute
    ||typeof q.providerNearLimit!=='boolean'
    ||typeof q.nextDailyResetAt!=='string') {
    return {state:'unknown',text:'Penghitung kuota Worker belum tersedia atau tidak valid.'};
  }
  const reset=Date.parse(q.nextDailyResetAt);
  if(!Number.isFinite(reset)||new Date(reset).toISOString()!==q.nextDailyResetAt
    ||new Date(reset).getUTCHours()!==0||new Date(reset).getUTCMinutes()!==0
    ||new Date(reset).getUTCSeconds()!==0)
    return {state:'unknown',text:'Waktu reset kuota belum valid.'};
  const state=q.providerNearLimit||q.workerRemainingToday===0
    ?'limited':q.workerRemainingThisMinute===0?'minute-limited':'available';
  const remaining=q.workerRemainingToday+' / '+q.workerDailyLimit;
  const minute=q.workerRemainingThisMinute+' / '+q.workerMinuteLimit;
  const msg=state==='limited'
    ?'Permintaan baru dapat tertahan. Skuad yang sudah di-cache tetap dapat digunakan.'
    :state==='minute-limited'
      ?'Batas menit Worker tercapai; coba lagi setelah pergantian menit.'
      :'Bacaan cache tidak memakai request tambahan ke API.';
  return {
    state,remainingToday:q.workerRemainingToday,remainingMinute:q.workerRemainingThisMinute,
    text:'Sisa anggaran Worker hari ini '+remaining
      +' request · menit ini '+minute
      +' · reset '+new Intl.DateTimeFormat('id-ID',{
        timeZone:'Asia/Makassar',day:'2-digit',month:'short',hour:'2-digit',
        minute:'2-digit',hourCycle:'h23',
      }).format(new Date(reset))+' WITA. '+msg,
    note:'Angka ini hanya penghitung Hyperfootball Worker, bukan sisa total paket API-Football (100/hari).',
  };
}

export async function fetchApiQuotaStatus({fetcher=fetch,signal}={}) {
  const response=await fetcher('/api/roster-status',{
    method:'GET',headers:{Accept:'application/json'},
    cache:'no-store',redirect:'error',signal,
  });
  if(!response.ok&&response.status!==503)return summarizeApiQuota(null);
  const body=await readBoundedSourceBody(response);
  try{return summarizeApiQuota(JSON.parse(body));}
  catch{return summarizeApiQuota(null);}
}
