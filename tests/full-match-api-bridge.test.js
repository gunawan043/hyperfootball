import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRosterImport,createDemoCatalog,mergeCatalog} from '../src/roster.js';
import {apiFriendlyClubs,buildApiFriendlySetup,buildRealMatchSetup}
  from '../src/full-match-api-bridge.js';
import {demoFullMatchSetup} from '../src/full-match-formations.js';
import {FullMatchSimulation} from '../src/full-match-simulation.js';

const providerFixture=(teamId,name,players=15)=>({
  team:{id:teamId,name},
  players:Array.from({length:players},(_,i)=>({
    id:teamId*100+i+1,name:name+' Player '+(i+1),age:23,
    position:i===0?'Goalkeeper':i<6?'Defender':i<11?'Midfielder':'Attacker',
    number:i+1,
  })),
});
const raw=(teams=[providerFixture(40,'Real United'),providerFixture(42,'Real City')])=>({
  get:'players/squads',errors:[],results:teams.length,
  paging:{current:1,total:1},response:teams,
});
const offline=demoFullMatchSetup();
const offlineHome={id:offline.teams.home.id,name:offline.teams.home.name,
  players:[...offline.teams.home.starters,...offline.teams.home.bench]};
const offlineAway={id:offline.teams.away.id,name:offline.teams.away.name,
  players:[...offline.teams.away.starters,...offline.teams.away.bench]};
const base=()=>mergeCatalog(createDemoCatalog(),
  parseRosterImport(raw(),{now:'2026-12-27T00:00:00Z'}));

test('API friendly bridge selects only validated source-grounded 11v11 rosters',()=>{
  const catalog=base();
  const clubs=apiFriendlyClubs(catalog);
  assert.deepEqual(clubs.map(x=>x.id),
    ['api-football:team:40','api-football:team:42']);
  assert.ok(clubs.every(club=>club.players.every(p=>p.profile.overall===null)));
  assert.ok(clubs.every(club=>club.players.every(p=>p.primaryPosition===null)));
  const spoofed=structuredClone(clubs[0]);
  spoofed.id='custom:team:40';
  assert.equal(apiFriendlyClubs({clubs:[spoofed]}).length,0,
    'a real flag and provider label cannot spoof a canonical API club ID');
  for(const id of ['api-football:team:0','api-football:team:9999999999',
    'api-football:team:40extra']) {
    assert.equal(apiFriendlyClubs({clubs:[{...clubs[0],id}]}).length,0);
  }
  assert.equal(apiFriendlyClubs(createDemoCatalog()).length,0);
  assert.equal(apiFriendlyClubs({clubs:[{...clubs[0],players:clubs[0].players.slice(0,10)}]}).length,0);
  assert.equal(apiFriendlyClubs({clubs:[{...clubs[0],
    players:clubs[0].players.filter(p=>p.positionGroup!=='goalkeeper')}]}).length,0);
});

test('real vs real friendly creates exactly 22 active humans/AI with permanent API identities',()=>{
  const catalog=base();
  const setup=buildApiFriendlySetup({catalog,
    homeId:'api-football:team:40',awayId:'api-football:team:42',
    offlineHome,offlineAway,homeFormation:'4-3-3',awayFormation:'4-4-2'});
  assert.equal(setup.format,'11v11');
  assert.equal(setup.teams.home.starters.length,11);
  assert.equal(setup.teams.away.starters.length,11);
  assert.equal(setup.teams.home.bench.length,4);
  assert.equal(setup.teams.away.bench.length,4);
  assert.equal(setup.teams.home.id,'api-football:team:40');
  assert.equal(setup.teams.away.name,'Real City');
  const active=setup.teams.home.starters.concat(setup.teams.away.starters);
  assert.equal(new Set(active.map(p=>p.id)).size,22);
  assert.ok(active.every(p=>p.id.startsWith('api-football:player:')));
  assert.ok(active.every(p=>p.name.includes('Player')));
  // Only formation slots are selected; no precise API position is invented.
  assert.ok(active.every(p=>p.primaryPosition===null));
  const sim=new FullMatchSimulation({setup,localMultiplayer:true});
  assert.equal(sim.start(),true);
  assert.equal(sim.activePlayers.length,22);
  assert.equal(sim.state.teams.home.name,'Real United');
  assert.equal(sim.state.teams.away.name,'Real City');
  assert.equal(sim.state.playerMode,'local');
});

test('one real club can play offline demo away without affecting career fixtures',()=>{
  const catalog=base(), prior=JSON.stringify(offline);
  const setup=buildApiFriendlySetup({catalog,
    homeId:'api-football:team:40',awayId:offlineAway.id,
    offlineHome,offlineAway});
  assert.equal(setup.teams.home.name,'Real United');
  assert.equal(setup.teams.away.id,offlineAway.id);
  assert.equal(setup.teams.away.starters.length,11);
  assert.equal(JSON.stringify(offline),prior,'career fixture remains immutable');
});

test('unknown, duplicate, underfilled and demo-only friendlies are rejected atomically',()=>{
  const catalog=base(), original=JSON.stringify(catalog);
  const baseArgs={catalog,offlineHome,offlineAway};
  const invalid=[
    {homeId:'api-football:team:40',awayId:'api-football:team:40'},
    {homeId:'api-football:team:999',awayId:offlineAway.id},
    {homeId:offlineHome.id,awayId:offlineAway.id},
    {homeId:'api-football:team:40',awayId:'api-football:team:999'},
  ];
  for(const extra of invalid)
    assert.throws(()=>buildApiFriendlySetup({...baseArgs,...extra}),Error);
  assert.equal(JSON.stringify(catalog),original);
});

test('new provider squad changes names and membership only at the next friendly setup',()=>{
  const catalog=base();
  const first=buildApiFriendlySetup({catalog,
    homeId:'api-football:team:40',awayId:offlineAway.id,offlineHome,offlineAway});
  const updated=raw();
  updated.response[0].players[1].name='Updated Defender';
  const secondCatalog=mergeCatalog(catalog,parseRosterImport(updated,{now:'2026-12-30T00:00:00Z'}));
  const second=buildApiFriendlySetup({catalog:secondCatalog,
    homeId:'api-football:team:40',awayId:offlineAway.id,offlineHome,offlineAway});
  assert.ok(second.teams.home.starters.some(p=>p.name==='Updated Defender'));
  assert.ok(!first.teams.home.starters.some(p=>p.name==='Updated Defender'));
  assert.equal(first.teams.home.id,second.teams.home.id);
  assert.equal(first.teams.home.starters.length,11);
});

test('main 11v11 real mode requires two distinct currently verified API clubs, no demo substitution',()=>{
  const catalog=base(), before=structuredClone(catalog);
  const args={
    catalog,homeId:'api-football:team:40',awayId:'api-football:team:42',
    homeFormation:'4-2-3-1',awayFormation:'4-4-2',
  };
  const setup=buildRealMatchSetup(args);
  assert.equal(setup.teams.home.formation,'4-2-3-1');
  assert.equal(setup.teams.away.formation,'4-4-2');
  assert.equal(setup.teams.home.id,'api-football:team:40');
  assert.equal(setup.teams.away.id,'api-football:team:42');
  const active=setup.teams.home.starters.concat(setup.teams.away.starters);
  assert.equal(active.length,22);
  assert.ok(active.every(p=>p.id.startsWith('api-football:player:')));
  assert.ok(active.every(p=>p.primaryPosition===null));
  const sim=new FullMatchSimulation({setup});
  assert.equal(sim.start(),true);
  assert.equal(sim.activePlayers.length,22);
  assert.deepEqual(catalog,before,'main real setup must not mutate data or career');
  for(const invalid of [
    {awayId:offlineAway.id},
    {homeId:offlineHome.id},
    {awayId:'api-football:team:40'},
    {awayId:'api-football:team:999'},
  ]) assert.throws(()=>buildRealMatchSetup({...args,...invalid}),Error);
});

test('main 11v11 rejects duplicated player identities across either full squad',()=>{
  const args={homeId:'api-football:team:40',awayId:'api-football:team:42'};
  const original=base();
  const home=original.clubs.find(c=>c.id===args.homeId);
  const away=original.clubs.find(c=>c.id===args.awayId);
  // A collision on the bench must be rejected even before that player is
  // substituted onto the field during a match.
  const benchCollision=structuredClone(original);
  const homeBench=benchCollision.clubs.find(c=>c.id===args.homeId);
  const awayBench=benchCollision.clubs.find(c=>c.id===args.awayId);
  awayBench.players.at(-1).id=homeBench.players.at(-1).id;
  assert.throws(()=>buildRealMatchSetup({...args,catalog:benchCollision}),
    /bertabrakan/);
  const duplicateWithin=structuredClone(original);
  const duplicated=duplicateWithin.clubs.find(c=>c.id===args.awayId);
  duplicated.players.at(-1).id=duplicated.players[0].id;
  assert.throws(()=>buildRealMatchSetup({...args,catalog:duplicateWithin}),
    /bertabrakan/);
  const malformed=structuredClone(original);
  malformed.clubs.find(c=>c.id===args.homeId).players[0].id='demo:player:1';
  assert.throws(()=>buildRealMatchSetup({...args,catalog:malformed}),
    /tidak valid/);
  assert.notEqual(home.players[0].id,away.players[0].id);
  assert.equal(buildRealMatchSetup({...args,catalog:original}).format,'11v11');
});

test('main real mode fails closed if provider only supplies one 11v11 club',()=>{
  const data=parseRosterImport(raw([providerFixture(40,'Single Real')]),{
    now:'2026-12-27T00:00:00Z',
  });
  assert.equal(apiFriendlyClubs(data).length,1);
  assert.throws(()=>buildRealMatchSetup({
    catalog:data,homeId:'api-football:team:40',awayId:offlineAway.id,
  }),RangeError);
  assert.throws(()=>buildRealMatchSetup({
    catalog:data,homeId:offlineHome.id,awayId:offlineAway.id,
  }),RangeError);
  assert.throws(()=>buildRealMatchSetup({
    catalog:base(),homeId:'api-football:team:40',
    awayId:'api-football:team:40',
  }),TypeError);
});

test('real 11v11 can replace an API goalkeeper without guessing a precise position',()=>{
  const feed=raw();
  for(const side of feed.response)side.players[14].position='Goalkeeper';
  const catalog=parseRosterImport(feed,{now:'2026-12-27T00:00:00Z'});
  const setup=buildRealMatchSetup({catalog,
    homeId:'api-football:team:40',awayId:'api-football:team:42'});
  const backup=setup.teams.home.bench.find(p=>p.positionGroup==='goalkeeper');
  assert.ok(backup,'backup keeper must retain API-sourced broad position group');
  assert.equal(backup.primaryPosition,null,'do not invent a precise provider position');
  const sim=new FullMatchSimulation({setup});
  sim.start();
  sim._stop('throw-in','away',{x:33,z:0},'Throw-in');
  const starter=sim._team('home').find(p=>p.role==='keeper');
  assert.equal(sim.substitute('home',starter.id,backup.id).allowed,true);
  assert.equal(sim._team('home').filter(p=>p.role==='keeper').length,1);
  assert.equal(sim._actor(backup.id).role,'keeper');
  assert.equal(sim.activePlayers.length,22);
});
