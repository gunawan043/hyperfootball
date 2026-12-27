import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {
  APP_DAY_LIMIT,APP_MINUTE_LIMIT,FREE_PLAN_DAY_LIMIT,PROVIDER_DAY_RESERVE,
  reserveProviderRequest,getProviderQuotaStatus,observeProviderRemaining,
} from '../worker/api-quota.js';

const migration=readFileSync(new URL('../drizzle/0000_roster_cache.sql',import.meta.url),'utf8');
const DAY=86_400_000,MINUTE=60_000;
const T0=Date.UTC(2026,11,27,0,0,0);
function store(t){
  const sqlite=new DatabaseSync(':memory:');sqlite.exec(migration);
  t.after(()=>sqlite.close());
  const db={prepare(sql){
    const st=sqlite.prepare(sql);let args=[];
    return {
      bind(...values){args=values;return this;},
      async first(){return st.get(...args)??null;},
      async run(){const r=st.run(...args);
        return {success:true,meta:{changes:Number(r.changes)}};
      },
    };
  }};
  return {db,sqlite};
}

test('free-plan provider limits leave a 20/day and 2/minute safety margin',()=>{
  assert.equal(FREE_PLAN_DAY_LIMIT,100);
  assert.equal(APP_DAY_LIMIT,80);
  assert.equal(APP_MINUTE_LIMIT,8);
  assert.equal(PROVIDER_DAY_RESERVE,20);
});

test('cached status starts with 80 remaining and consumes no quota on read',async t=>{
  const {db}=store(t);
  const initial=await getProviderQuotaStatus(db,T0);
  assert.equal(initial.workerRequestsToday,0);
  assert.equal(initial.workerRemainingToday,80);
  assert.equal(initial.workerRemainingThisMinute,8);
  assert.equal(initial.nextDailyResetAt,new Date(T0+DAY).toISOString());
  assert.equal(initial.source,'worker-local-reservations');
  assert.deepEqual(await getProviderQuotaStatus(db,T0),initial);
});

test('eight calls per UTC minute are allowed; the ninth is rejected atomically',async t=>{
  const {db}=store(t);
  const claims=await Promise.all(Array.from({length:24},
    ()=>reserveProviderRequest(db,T0)));
  assert.equal(claims.filter(x=>x.allowed).length,8);
  assert.equal(claims.filter(x=>!x.allowed).length,16);
  const today=await getProviderQuotaStatus(db,T0);
  assert.equal(today.workerRequestsToday,8);
  assert.equal(today.workerRequestsThisMinute,8);
  assert.equal(today.workerRemainingThisMinute,0);
  const next=await reserveProviderRequest(db,T0+MINUTE);
  assert.equal(next.allowed,true);
  assert.equal((await getProviderQuotaStatus(db,T0+MINUTE)).workerRequestsToday,9);
});

test('hard stop after eighty Worker calls/day and reset exactly at 00:00 UTC',async t=>{
  const {db}=store(t);
  for(let minute=0;minute<10;minute++){
    const claims=await Promise.all(Array.from({length:8},
      ()=>reserveProviderRequest(db,T0+minute*MINUTE)));
    assert.ok(claims.every(x=>x.allowed));
  }
  const status=await getProviderQuotaStatus(db,T0+10*MINUTE);
  assert.equal(status.workerRequestsToday,80);
  assert.equal(status.workerRemainingToday,0);
  const exceeded=await reserveProviderRequest(db,T0+10*MINUTE);
  assert.equal(exceeded.allowed,false);
  assert.equal(exceeded.reason,'daily-budget');
  const nextDay=await reserveProviderRequest(db,T0+DAY);
  assert.equal(nextDay.allowed,true);
  assert.equal((await getProviderQuotaStatus(db,T0+DAY)).workerRequestsToday,1);
});

test('daily denial does not consume an otherwise available minute slot',async t=>{
  const {db}=store(t);
  for(let minute=0;minute<10;minute++){
    for(let call=0;call<8;call++)
      assert.equal((await reserveProviderRequest(db,T0+minute*MINUTE)).allowed,true);
  }
  const closedAt=T0+11*MINUTE;
  for(let i=0;i<3;i++)
    assert.deepEqual(await reserveProviderRequest(db,closedAt),
      {allowed:false,reason:'daily-budget'});
  const closed=await getProviderQuotaStatus(db,closedAt);
  assert.equal(closed.workerRequestsToday,80);
  assert.equal(closed.workerRequestsThisMinute,0);
  assert.equal(closed.workerRemainingThisMinute,8);
});

test('provider safety pause never consumes minute budget',async t=>{
  const {db}=store(t);
  await reserveProviderRequest(db,T0);
  await observeProviderRemaining(db,T0,'19');
  const at=T0+MINUTE;
  assert.deepEqual(await reserveProviderRequest(db,at),
    {allowed:false,reason:'daily-budget'});
  const status=await getProviderQuotaStatus(db,at);
  assert.equal(status.workerRequestsThisMinute,0);
  assert.equal(status.workerRequestsToday,1);
});

test('provider header remaining <=20 pauses all further Worker calls until next UTC day',async t=>{
  const {db}=store(t);
  assert.equal((await reserveProviderRequest(db,T0)).allowed,true);
  assert.equal(await observeProviderRemaining(db,T0,'20'),true);
  const stopped=await getProviderQuotaStatus(db,T0+MINUTE);
  assert.equal(stopped.providerNearLimit,true);
  assert.equal((await reserveProviderRequest(db,T0+MINUTE)).allowed,false);
  assert.equal((await reserveProviderRequest(db,T0+DAY)).allowed,true);
  assert.equal((await getProviderQuotaStatus(db,T0+DAY)).providerNearLimit,false);
});

test('untrusted or missing quota headers never mutate budget state',async t=>{
  const {db}=store(t);
  assert.equal((await reserveProviderRequest(db,T0)).allowed,true);
  for(const value of [null,undefined,'not-number','-1','21','999','20; DROP TABLE'])
    assert.equal(await observeProviderRemaining(db,T0,value),false);
  assert.equal((await getProviderQuotaStatus(db,T0)).providerNearLimit,false);
  assert.equal((await reserveProviderRequest(db,T0+MINUTE)).allowed,true);
});

test('quota counters never store the provider credential or club identifiers',async t=>{
  const {db,sqlite}=store(t);
  await reserveProviderRequest(db,T0);
  await observeProviderRemaining(db,T0,'19');
  const rows=sqlite.prepare('SELECT cache_key,payload FROM roster_cache').all();
  assert.equal(rows.length,2);
  assert.ok(rows.every(row=>row.cache_key.startsWith('quota:api-football:')));
  assert.ok(rows.every(row=>row.payload===null));
});
