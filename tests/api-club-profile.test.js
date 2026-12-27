import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTeamProfileResponse,describeTeamProfile}
  from '../src/api-club-profile.js';
import {createDemoCatalog,parseRosterImport,mergeCatalog}
  from '../src/roster.js';

const source={provider:'api-football',label:'API-Football',
  retrievedAt:'2026-12-27T05:00:00.000Z',sourceUpdatedAt:null};
const profile={
  get:'teams',errors:[],results:1,
  response:[{
    team:{id:40,name:'Fixture United',country:'England',founded:1878,
      logo:'https://external.example/NOT_APPROVED.png'},
    venue:{id:52,name:'Old Trafford',address:'Sir Matt Busby Way',
      city:'Manchester',capacity:74310,surface:'grass',
      image:'https://external.example/NOT_APPROVED_STADIUM.png'},
  }],
};
const club={
  id:'api-football:team:40',name:'Fixture United',shortName:'Fixture United',
  identityKind:'real',country:'England',source,
  players:['Goalkeeper','Defender','Midfielder','Midfielder','Attacker'].map((group,i)=>({
    id:'api-football:player:'+(4000+i+1),
    name:'Verified Athlete '+(i+1),number:i+1,
    primaryPosition:null,positionGroup:group.toLowerCase(),
    profile:{identityKind:'real',appearance:{status:'placeholder'}},
  })),
};

test('one official team request yields foundation and stadium without copying media or address',()=>{
  const parsed=parseTeamProfileResponse(profile,40);
  assert.deepEqual(parsed,{
    country:'England',founded:1878,
    venue:{name:'Old Trafford',city:'Manchester',capacity:74310,surface:'grass'},
  });
  assert.ok(!JSON.stringify(parsed).includes('NOT_APPROVED'));
  assert.equal(parseTeamProfileResponse(profile,40).venue.name,'Old Trafford');
  assert.throws(()=>parseTeamProfileResponse(profile,41),/verified team ID/);
  assert.throws(()=>parseTeamProfileResponse({
    ...profile,response:[...profile.response,...profile.response],
  },40),/verified team ID/);
});

test('bad optional venue and founding data are dropped while verified country remains',()=>{
  const bad=structuredClone(profile);
  bad.response[0].team.founded='eighteen-seventy-eight';
  bad.response[0].venue.name='<script>alert(1)</script>';
  const clean=parseTeamProfileResponse(bad,40);
  assert.deepEqual(clean,{country:'England'});
  bad.response[0].venue.name='Old Trafford';
  bad.response[0].venue.city='<img src=x>';
  bad.response[0].venue.surface={html:'unsafe'};
  bad.response[0].venue.capacity=999999;
  const partial=parseTeamProfileResponse(bad,40);
  assert.deepEqual(partial,{country:'England',venue:{name:'Old Trafford'}});
  bad.response[0].team.country={name:'England'};
  assert.throws(()=>parseTeamProfileResponse(bad,40),/Country metadata/);
});

test('club profile and independent source date survive import, merge and export',()=>{
  const enriched={...club,
    teamDetails:{
      founded:1878,venue:{name:'Old Trafford',city:'Manchester',capacity:74310},
      retrievedAt:'2026-12-27T05:57:03.132Z',stale:false,
    },
  };
  const data=parseRosterImport({schemaVersion:1,revision:1,source,
    clubs:[enriched]});
  assert.equal(data.clubs[0].teamDetails.founded,1878);
  assert.equal(data.clubs[0].teamDetails.venue.capacity,74310);
  assert.equal(data.clubs[0].teamDetails.retrievedAt,enriched.teamDetails.retrievedAt);
  const merged=mergeCatalog(createDemoCatalog(),data);
  const roundtrip=parseRosterImport(JSON.stringify(merged));
  const result=roundtrip.clubs.find(c=>c.id===enriched.id);
  assert.deepEqual(result.teamDetails,data.clubs[0].teamDetails);
  assert.equal(result.players[0].profile.overall,null,'team data cannot fake an OVR');
  assert.equal(Object.hasOwn(result,'league'),false,'country does not prove league');
  assert.ok(describeTeamProfile(result).includes('Stadion Old Trafford'));
  assert.ok(describeTeamProfile(result).includes('74.310'));
});

test('invalid imported club profile is rejected atomically rather than rendered as markup',()=>{
  const valid={...club,teamDetails:{
    founded:1878,venue:{name:'Test Stadium',city:'City',capacity:15000},
    retrievedAt:'2026-12-27T05:57:03.132Z',stale:false,
  }};
  for(const broken of [
    {founded:'1878'}, {founded:1200}, {founded:1878,stale:'false'},
    {venue:{name:'<svg onload=alert(1)>'}},
    {venue:{name:'Stadium',capacity:1000000}},
    {venue:{name:'Stadium',city:'<script>'}},
    {venue:{name:'Stadium'},retrievedAt:'not-a-date'},
    [],
  ]) {
    const catalog={schemaVersion:1,revision:1,source,
      clubs:[{...valid,teamDetails:broken}]};
    assert.throws(()=>parseRosterImport(catalog),TypeError);
  }
  assert.equal(valid.teamDetails.venue.name,'Test Stadium');
  assert.equal(describeTeamProfile({name:'Unknown'}),'Profil klub belum tersedia dari sumber.');
  assert.equal(describeTeamProfile(null),'Belum memilih klub.');
});

test('metadata age is independent of weekly squad age',()=>{
  const copy={...club,teamDetails:{
    founded:1878,venue:{name:'Stadium'},
    retrievedAt:'2026-11-27T05:00:00.000Z',stale:true,
  }};
  const text=describeTeamProfile(copy);
  assert.ok(text.includes('Metadata cache lama'));
  assert.ok(!text.includes('2026-12-27'), 'no fabricated refresh date');
});
