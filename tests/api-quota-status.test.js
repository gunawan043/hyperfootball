import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchApiQuotaStatus,summarizeApiQuota} from '../src/api-quota-status.js';
const payload=(overrides={})=>({
  status:'configured',
  quota:{
    source:'worker-local-reservations',
    workerDailyLimit:80,workerMinuteLimit:8,
    workerRequestsToday:2,workerRequestsThisMinute:1,
    workerRemainingToday:78,workerRemainingThisMinute:7,
    providerNearLimit:false,nextDailyResetAt:'2026-12-28T00:00:00.000Z',
    ...overrides,
  },
});
test('published budget is a Worker-local estimate, not the provider account total',()=>{
  const q=summarizeApiQuota(payload());
  assert.equal(q.state,'available');
  assert.equal(q.remainingToday,78);
  assert.equal(q.remainingMinute,7);
  assert.match(q.text,/78 \/ 80/);
  assert.match(q.text,/08[.:]00 WITA/);
  assert.match(q.note,/bukan sisa total paket/);
  assert.doesNotMatch(q.text,/API_FOOTBALL_KEY/);
});
test('exhausted internal budget or near-limit provider header shows a clear warning',()=>{
  const daily=summarizeApiQuota(payload({
    workerRequestsToday:80,workerRemainingToday:0,
  }));
  assert.equal(daily.state,'limited');
  assert.match(daily.text,/dapat tertahan/);
  const provider=summarizeApiQuota(payload({providerNearLimit:true}));
  assert.equal(provider.state,'limited');
  const minute=summarizeApiQuota(payload({
    workerRequestsThisMinute:8,workerRemainingThisMinute:0,
  }));
  assert.equal(minute.state,'minute-limited');
  assert.match(minute.text,/pergantian menit/);
});
test('invalid or misleading quota responses fail closed without inventing remaining credits',()=>{
  const broken=[
    {workerRemainingToday:1000},
    {workerDailyLimit:101,workerRemainingToday:99},
    {workerRequestsToday:-1,workerRemainingToday:81},
    {workerRequestsToday:3,workerRemainingToday:78},
    {workerRequestsThisMinute:9,workerRemainingThisMinute:0},
    {nextDailyResetAt:'2026-12-28T06:00:00.000Z'},
    {nextDailyResetAt:'not-a-date'},
    {providerNearLimit:'no'},
    {source:'provider-account-quota'},
  ];
  for(const x of broken)
    assert.equal(summarizeApiQuota(payload(x)).state,'unknown',JSON.stringify(x));
  assert.equal(summarizeApiQuota({status:'configured'}).state,'unknown');
  assert.equal(summarizeApiQuota(null).state,'unknown');
  assert.equal(summarizeApiQuota({status:'unconfigured'}).state,'unconfigured');
  assert.match(summarizeApiQuota({status:'storage-unavailable'}).text,/Database D1/);
});
test('checking status makes one same-origin GET but no upstream provider calls',async()=>{
  const calls=[];
  const quota=await fetchApiQuotaStatus({
    signal:AbortSignal.timeout(2000),
    fetcher:async(path,options)=>{
      calls.push({path,options});
      return new Response(JSON.stringify(payload()),{
        headers:{'content-type':'application/json'},
      });
    },
  });
  assert.equal(quota.state,'available');
  assert.equal(calls.length,1);
  assert.equal(calls[0].path,'/api/roster-status');
  assert.equal(calls[0].options.method,'GET');
  assert.equal(calls[0].options.cache,'no-store');
  assert.equal(calls[0].options.redirect,'error');
  assert.deepEqual(calls[0].options.headers,{Accept:'application/json'});
  assert.equal(calls[0].options.headers['x-apisports-key'],undefined);
});
test('non-success and corrupted status endpoints never guess provider quota',async()=>{
  const missing=await fetchApiQuotaStatus({
    fetcher:async()=>new Response('not found',{status:404}),
  });
  assert.equal(missing.state,'unknown');
  const bad=await fetchApiQuotaStatus({
    fetcher:async()=>new Response('<script>',{status:200}),
  });
  assert.equal(bad.state,'unknown');
  const offline=await fetchApiQuotaStatus({
    fetcher:async()=>new Response(JSON.stringify({status:'storage-unavailable'}),
      {status:503}),
  });
  assert.match(offline.text,/Database D1/);
});
