import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRosterImport} from '../src/roster.js';
import {verifyLiveApiSite} from '../scripts/check-live-api.mjs';

const REV='abcdef1234567890abcdef1234567890abcdef12';
const raw={
  get:'players/squads',errors:[],results:1,paging:{current:1,total:1},
  response:[{
    team:{id:33,name:'Fixture Club'},
    players:Array.from({length:11},(_,index)=>({
      id:33000+index,name:'Fixture Player '+index,
      number:index+1,age:25,position:index===0?'Goalkeeper'
        :index<5?'Defender':index<9?'Midfielder':'Attacker',
    })),
  }],
};
const catalog=parseRosterImport(raw,{now:'2026-12-27T04:00:00Z'});
const reply=(data,status=200)=>new Response(JSON.stringify(data),{
  status,headers:{'content-type':'application/json'},
});
const mockSite=({configuration='configured',rosterStatus='ready',revision=REV}={})=>{
  const paths=[];
  const fetcher=async(url,options)=>{
    const u=new URL(url);
    paths.push(u.pathname);
    assert.equal(u.origin,'https://hyperfootball.example');
    assert.equal(options.method,'GET');
    assert.equal(options.cache,'no-store');
    assert.equal(options.redirect,'error');
    assert.equal(options.headers.Accept,'application/json');
    assert.equal(options.headers['x-apisports-key'],undefined);
    if(u.pathname==='/api/version')return reply({revision});
    if(u.pathname==='/api/roster-status')return reply({status:configuration});
    if(u.pathname==='/api/squads')
      return reply({status:rosterStatus,catalog,
        message:'Provider roster fixture'},rosterStatus==='unavailable'?503:200);
    return reply({status:'error'},404);
  };
  return {paths,fetcher};
};

test('live Site CLI validates the deployed revision, readiness and real-club roster without secrets',async()=>{
  const {paths,fetcher}=mockSite();
  const result=await verifyLiveApiSite({
    siteUrl:'https://hyperfootball.example/full-match-lab.html',
    expectedRevision:'abcdef1',fetcher,
  });
  assert.deepEqual(paths,['/api/version','/api/roster-status','/api/squads']);
  assert.equal(result.deployRevision,REV);
  assert.equal(result.rosterStatus,'ready');
  assert.equal(result.importedClubs,1);
  assert.equal(result.staleClubs,0);
  assert.equal(result.siteResponding,true);
  assert.equal(result.rosterReadable,true);
  assert.equal(result.providerCurrentAuthVerified,false,
    'a successful cache read is not proof of current upstream credentials');
});

test('live verifier reports partial/stale data transparently without modifying source',async()=>{
  const {fetcher}=mockSite({rosterStatus:'partial'});
  const result=await verifyLiveApiSite({
    siteUrl:'https://hyperfootball.example',fetcher,
  });
  assert.equal(result.rosterStatus,'partial');
  assert.equal(result.importedClubs,1);
});

test('live verifier rejects unconfigured Site and mismatched deployment before fetching squads',async()=>{
  const unconfigured=mockSite({configuration:'unconfigured'});
  await assert.rejects(verifyLiveApiSite({
    siteUrl:'https://hyperfootball.example',fetcher:unconfigured.fetcher,
  }),/belum siap/);
  assert.deepEqual(unconfigured.paths,['/api/version','/api/roster-status']);
  const old=mockSite({revision:'1234567890abcdef'});
  await assert.rejects(verifyLiveApiSite({
    siteUrl:'https://hyperfootball.example',expectedRevision:'abcdef1',
    fetcher:old.fetcher,
  }),/Revisi situs tidak sesuai/);
  assert.deepEqual(old.paths,['/api/version']);
});

test('live verifier refuses URLs that could leak keys, HTTP and fake statuses',async()=>{
  for(const siteUrl of [
    undefined,'not-a-url','http://hyperfootball.example',
    'https://user:pass@hyperfootball.example',
    'https://hyperfootball.example/?api_key=private',
    'https://hyperfootball.example/#token',
  ]) {
    await assert.rejects(verifyLiveApiSite({
      siteUrl,fetcher:()=>assert.fail('Do not fetch an invalid site URL'),
    }),TypeError);
  }
  const badRevision=mockSite();
  await assert.rejects(verifyLiveApiSite({
    siteUrl:'https://hyperfootball.example',expectedRevision:'not-a-hash',
    fetcher:badRevision.fetcher,
  }),TypeError);
  assert.equal(badRevision.paths.length,0);
  const noRoster=mockSite({rosterStatus:'unavailable'});
  await assert.rejects(verifyLiveApiSite({
    siteUrl:'https://hyperfootball.example',fetcher:noRoster.fetcher,
  }),/skuad API valid/);
});
