import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateApiHealth,fetchApiHealth} from '../src/api-health.js';

const status=()=>({
  provider:'api-football',status:'configured',liveVerified:false,
  clubsConfigured:2,selectionMode:'allowlisted-ids',
  cache:{
    cachedClubs:2,freshClubs:2,staleClubs:0,retryingClubs:0,
    lastFetchedAt:'2026-12-27T05:57:03.132Z',
  },
  quota:{
    workerRequestsToday:3,workerRemainingToday:77,workerDailyLimit:80,
    workerRemainingThisMinute:5,workerMinuteLimit:8,
    providerNearLimit:false,source:'worker-local-reservations',
    nextDailyResetAt:'2026-12-28T00:00:00.000Z',
  },
});

test('health dashboard displays D1-only local usage without claiming provider auth',()=>{
  const result=evaluateApiHealth(status());
  assert.equal(result.state,'ready');
  assert.equal(result.fields.find(([name])=>name==='Skuad cache segar')[1],'2 dari 2');
  assert.equal(result.fields.find(([name])=>name==='Anggaran Worker tersisa')[1],
    '77 dari 80 request/hari');
  assert.equal(result.fields.find(([name])=>name==='Reset anggaran lokal')[1].includes('WITA'),true);
  assert.match(result.summary,/tidak membuktikan autentikasi/);
  assert.match(result.note,/bukan sisa kuota akun/);
});

test('quota exhausted, provider near-limit or stale cache produces clear warnings',()=>{
  let payload=status();
  payload.quota.workerRequestsToday=80;
  payload.quota.workerRemainingToday=0;
  assert.equal(evaluateApiHealth(payload).state,'caution');
  assert.match(evaluateApiHealth(payload).summary,/habis/);
  payload=status();
  payload.quota.providerNearLimit=true;
  assert.equal(evaluateApiHealth(payload).state,'caution');
  assert.match(evaluateApiHealth(payload).summary,/provider tersentuh/);
  payload=status();
  payload.cache.freshClubs=1;
  payload.cache.staleClubs=1;
  assert.equal(evaluateApiHealth(payload).state,'caution');
  assert.match(evaluateApiHealth(payload).summary,/cache lama/);
  payload=status();
  payload.clubsConfigured=1;
  payload.cache.cachedClubs=1;
  payload.cache.freshClubs=1;
  assert.equal(evaluateApiHealth(payload).state,'needs-setup');
});

test('missing secret, invalid club IDs and missing D1 report actionable setup errors',()=>{
  for(const [type,phrase] of [
    ['unconfigured','API_FOOTBALL_KEY'],
    ['invalid-configuration','FOOTBALL_TEAM_IDS'],
    ['storage-unavailable','D1'],
  ]){
    const health=evaluateApiHealth({status:type});
    assert.equal(health.state,'needs-setup');
    assert.ok(health.summary.includes(phrase));
    assert.deepEqual(health.fields,[]);
  }
  assert.equal(evaluateApiHealth(null).state,'unavailable');
  assert.equal(evaluateApiHealth({status:'unknown'}).state,'unavailable');
});

test('invalid/malicious status or quota payload is not trusted or displayed',()=>{
  for(const modify of [
    p=>p.quota.workerRemainingToday='77',
    p=>p.quota.workerRequestsToday=-1,
    p=>p.quota.source='provider-actual',
    p=>p.quota.workerRemainingToday=80,
    p=>p.quota.nextDailyResetAt='<img src=x>',
    p=>p.cache.freshClubs=3,
    p=>p.cache.lastFetchedAt='not-a-date',
    p=>p.quota.providerNearLimit='false',
    p=>p.cache.retryingClubs=100,
  ]){
    const value=status();modify(value);
    const health=evaluateApiHealth(value);
    assert.equal(health.state,'unavailable');
    assert.deepEqual(health.fields,[]);
  }
});

test('GET health is same-origin, no upstream calls, credentials or quota reservations',async()=>{
  let count=0;
  const result=await fetchApiHealth({
    fetcher:async(path,options)=>{
      count++;
      assert.equal(path,'/api/roster-status');
      assert.equal(options.method,'GET');
      assert.equal(options.cache,'no-store');
      assert.equal(options.redirect,'error');
      assert.equal(options.headers.Accept,'application/json');
      assert.equal(options.headers['x-apisports-key'],undefined);
      return new Response(JSON.stringify(status()),{status:200});
    },
  });
  assert.equal(count,1);
  assert.equal(result.state,'ready');
});

test('503 configuration error can be interpreted without executing provider calls',async()=>{
  const result=await fetchApiHealth({
    fetcher:async()=>new Response(JSON.stringify({
      status:'storage-unavailable',
    }),{status:503}),
  });
  assert.equal(result.state,'needs-setup');
  assert.equal((await fetchApiHealth({
    fetcher:async()=>new Response('not found',{status:404}),
  })).state,'unavailable');
  assert.equal((await fetchApiHealth({
    fetcher:async()=>new Response('<html>',{status:200}),
  })).state,'unavailable');
});
