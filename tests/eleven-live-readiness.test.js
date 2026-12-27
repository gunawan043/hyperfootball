import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateElevenReadiness,fetchElevenReadiness,
} from '../src/eleven-live-readiness.js';

test('no key, invalid configuration or missing D1 provides an actionable, no-secret message',()=>{
  const expected=[
    ['unconfigured','API_FOOTBALL_KEY'],
    ['invalid-configuration','FOOTBALL_TEAM_IDS'],
    ['storage-unavailable','DB'],
  ];
  for(const [status,pattern] of expected){
    const gate=evaluateElevenReadiness({status});
    assert.equal(gate.canFetch,false);
    assert.ok(gate.message.includes(pattern));
    assert.equal(JSON.stringify(gate).includes('x-apisports-key'),false);
  }
});

test('default search or one configured club is insufficient for main real 11v11',()=>{
  const one=evaluateElevenReadiness({
    status:'configured',selectionMode:'verified-default-search',clubsConfigured:1,
  });
  assert.equal(one.canFetch,false);
  assert.equal(one.reason,'insufficient-clubs');
  assert.match(one.message,/minimal dua klub/);
  const mislabelled=evaluateElevenReadiness({
    status:'configured',selectionMode:'verified-default-search',clubsConfigured:3,
  });
  assert.equal(mislabelled.canFetch,false);
});

test('two to eight server-allowlisted clubs enable a fetch, not an authentication claim',()=>{
  for(const clubsConfigured of [2,3,8]){
    const gate=evaluateElevenReadiness({
      status:'configured',selectionMode:'allowlisted-ids',clubsConfigured,
      cache:{cachedClubs:1,freshClubs:1},
    });
    assert.equal(gate.canFetch,true);
    assert.equal(gate.reason,'configured');
    assert.match(gate.message,/belum terverifikasi/);
  }
  for(const clubsConfigured of [-1,0,1,9,2.5,'2',null]){
    assert.equal(evaluateElevenReadiness({
      status:'configured',selectionMode:'allowlisted-ids',clubsConfigured,
    }).canFetch,false);
  }
  assert.equal(evaluateElevenReadiness(null).reason,'invalid-response');
});

test('public readiness performs only a safe same-origin GET with no credential or provider call',async()=>{
  let calls=0;
  const result=await fetchElevenReadiness({
    signal:AbortSignal.timeout(10000),
    fetcher:async(path,options)=>{
      calls++;
      assert.equal(path,'/api/roster-status');
      assert.deepEqual({
        method:options.method,accept:options.headers.Accept,
        cache:options.cache,redirect:options.redirect,
      },{method:'GET',accept:'application/json',cache:'no-store',redirect:'error'});
      assert.equal(options.headers['x-apisports-key'],undefined);
      return new Response(JSON.stringify({
        status:'configured',selectionMode:'allowlisted-ids',clubsConfigured:2,
      }),{status:200,headers:{'content-type':'application/json'}});
    },
  });
  assert.equal(calls,1);
  assert.equal(result.canFetch,true);
});

test('503 diagnostic payload is safely interpreted; 404 and malformed JSON remain blocked',async()=>{
  const unconfigured=await fetchElevenReadiness({
    fetcher:async()=>new Response(JSON.stringify({
      status:'storage-unavailable',
    }),{status:503}),
  });
  assert.equal(unconfigured.canFetch,false);
  assert.equal(unconfigured.reason,'storage-unavailable');
  const missing=await fetchElevenReadiness({
    fetcher:async()=>new Response('not found',{status:404}),
  });
  assert.equal(missing.reason,'invalid-response');
  const corrupt=await fetchElevenReadiness({
    fetcher:async()=>new Response('<html>oops</html>',{status:200}),
  });
  assert.equal(corrupt.canFetch,false);
  assert.equal(corrupt.reason,'invalid-response');
});
