import test from 'node:test';
import assert from 'node:assert/strict';
import {interpretApiUsageStatus,fetchApiUsageStatus}
  from '../src/api-usage-status.js';

const status=()=>({
  provider:'api-football',liveVerified:false,metadataEnabled:false,
  refreshIntervalDays:7,status:'configured',clubsConfigured:2,
  selectionMode:'allowlisted-ids',
  cache:{
    cachedClubs:2,freshClubs:2,staleClubs:0,retryingClubs:0,
    lastFetchedAt:'2026-12-27T05:57:03.132Z',
  },
  quota:{
    workerRequestsToday:2,workerRequestsThisMinute:1,
    workerDailyLimit:80,workerMinuteLimit:8,
    workerRemainingToday:78,workerRemainingThisMinute:7,
    providerNearLimit:false,
    nextDailyResetAt:'2026-12-28T00:00:00.000Z',
    source:'worker-local-reservations',
  },
  message:'Cache skuad tersedia. Status ini tidak membuktikan API masih dapat diakses.',
});

test('real Site-style status projects safely to Worker-only Free-tier usage',()=>{
  const x=interpretApiUsageStatus(status());
  assert.equal(x.available,true);
  assert.equal(x.state,'ready');
  assert.equal(x.limit,80);
  assert.equal(x.used,2);
  assert.equal(x.remaining,78);
  assert.equal(x.minuteRemaining,7);
  assert.equal(x.resetUtc,'2026-12-28T00:00:00.000Z');
  assert.match(x.detail,/Worker 2\/80/);
  assert.match(x.detail,/Cache: 2\/2 klub segar/);
  assert.match(x.detail,/08\.00 WITA/);
  assert.match(x.detail,/BUKAN sisa kuota total akun/);
  assert.ok(!/terverifikasi hari ini|100 request tersisa/.test(x.detail),
    'local Worker counters do not verify total provider usage');
});

test('low provider balance, minute cap and daily cap are distinguished',()=>{
  const daily=status();
  daily.quota.workerRequestsToday=80;
  daily.quota.workerRemainingToday=0;
  assert.equal(interpretApiUsageStatus(daily).state,'paused');
  const minute=status();
  minute.quota.workerRequestsThisMinute=8;
  minute.quota.workerRemainingThisMinute=0;
  assert.equal(interpretApiUsageStatus(minute).state,'minute-limited');
  const provider=status();
  provider.quota.providerNearLimit=true;
  const projected=interpretApiUsageStatus(provider);
  assert.equal(projected.state,'paused');
  assert.match(projected.headline,/cadangan harian/);
});

test('stale and missing club caches are distinguished from verified provider authentication',()=>{
  const stale=status();
  stale.cache.freshClubs=1;
  stale.cache.staleClubs=1;
  assert.match(interpretApiUsageStatus(stale).detail,/1 klub cache lama/);
  const corrupted=status();
  corrupted.cache.freshClubs=2;
  corrupted.cache.staleClubs=2;
  assert.equal(interpretApiUsageStatus(corrupted).available,true);
  assert.match(interpretApiUsageStatus(corrupted).detail,/belum dapat dipastikan/);
});

test('legacy and malformed quota data fail closed without inventing provider balance',()=>{
  const legacy=status();
  delete legacy.quota;
  assert.equal(interpretApiUsageStatus(legacy).state,'unsupported');
  for(const change of [
    {workerDailyLimit:1000},
    {workerRequestsToday:-1},
    {workerRemainingToday:80},
    {workerMinuteLimit:25},
    {workerRequestsThisMinute:9},
    {source:'provider-actual'},
    {providerNearLimit:'false'},
    {nextDailyResetAt:'2030-01-01T12:00:00.000Z'},
  ]){
    const invalid=status();
    Object.assign(invalid.quota,change);
    assert.equal(interpretApiUsageStatus(invalid).available,false,
      JSON.stringify(change));
  }
  assert.equal(interpretApiUsageStatus(null).state,'unknown');
  assert.equal(interpretApiUsageStatus([]).state,'unknown');
  assert.equal(interpretApiUsageStatus({...status(),status:'unconfigured'}).state,'unconfigured');
  assert.equal(interpretApiUsageStatus({...status(),status:'storage-unavailable'}).state,'storage-unavailable');
  assert.equal(interpretApiUsageStatus({...status(),status:'invalid-configuration'}).state,'invalid-configuration');
});

test('status fetch is a single same-origin, no-cache GET with no API secret or provider call',async()=>{
  let calls=0;
  const result=await fetchApiUsageStatus({
    signal:AbortSignal.timeout(10000),
    fetcher:async(path,options)=>{
      calls++;
      assert.equal(path,'/api/roster-status');
      assert.equal(options.method,'GET');
      assert.equal(options.headers.Accept,'application/json');
      assert.equal(options.cache,'no-store');
      assert.equal(options.redirect,'error');
      assert.equal(options.headers['x-apisports-key'],undefined);
      return new Response(JSON.stringify({
        ...status(),API_FOOTBALL_KEY:'UNTRUSTED_SECRET_DONT_ECHO',
      }),{status:200,headers:{'content-type':'application/json'}});
    },
  });
  assert.equal(calls,1);
  assert.equal(result.state,'ready');
  assert.ok(!JSON.stringify(result).includes('UNTRUSTED_SECRET_DONT_ECHO'));
});

test('missing route, malformed JSON and D1 503 expose no invented or upstream account usage',async()=>{
  const missing=await fetchApiUsageStatus({
    fetcher:async()=>new Response('Not found',{status:404}),
  });
  assert.equal(missing.available,false);
  const html=await fetchApiUsageStatus({
    fetcher:async()=>new Response('<h1>Wrong route</h1>',{status:200}),
  });
  assert.equal(html.available,false);
  const storage=await fetchApiUsageStatus({
    fetcher:async()=>new Response(JSON.stringify({status:'storage-unavailable',
      internalSecret:'NEVER DISPLAY'}),{status:503}),
  });
  assert.equal(storage.state,'storage-unavailable');
  assert.ok(!JSON.stringify(storage).includes('NEVER DISPLAY'));
});
