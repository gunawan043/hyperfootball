import test from 'node:test';
import assert from 'node:assert/strict';
import { FORMATION_IDS, FORMATION_PRESETS, resolveFormation, isFormation, formationTarget } from '../src/formation-presets.js';
import { formationBoard } from '../src/formation-board.js';
import { createDemoCatalog, createDefaultLineup, createMatchSetup } from '../src/roster.js';
import { MatchSimulation } from '../src/match-simulation.js';

const catalog = createDemoCatalog();
const setup = () => ({
  homeClubId: catalog.clubs[0].id, awayClubId: catalog.clubs[1].id,
  homeLineup: createDefaultLineup(catalog.clubs[0]),
  awayLineup: createDefaultLineup(catalog.clubs[1]),
});

test('three genuine 5v5 presets have unique playable layouts and five stable participant slots', () => {
  assert.deepEqual(FORMATION_IDS, ['diamond','shield','spear']);
  assert.equal(isFormation('4-2-2-2'), false);
  for (const id of FORMATION_IDS) {
    const shape = FORMATION_PRESETS[id];
    assert.equal(shape.spots.length, 5);
    assert.deepEqual(new Set(shape.spots.map(p => p.slot)), new Set(['GK','CB','LM','RM','ST']));
    assert.deepEqual(new Set(Object.keys(shape.kickoff)), new Set(['GK','CB','LM','RM','ST']));
    assert.ok(shape.spots.every(p=>p.x>=0&&p.x<=100&&p.y>=0&&p.y<=100));
    assert.ok(Object.isFrozen(shape) && Object.isFrozen(shape.spots));
  }
  assert.notDeepEqual(resolveFormation('diamond').spots, resolveFormation('shield').spots);
  assert.notDeepEqual(resolveFormation('shield').spots, resolveFormation('spear').spots);
  assert.equal(resolveFormation('invalid').id, 'diamond');
});

test('shape chooser updates board and roles without changing XI or creating ratings', () => {
  const line = setup().homeLineup;
  const before = structuredClone(line);
  const club = structuredClone(catalog.clubs[0]);
  const diamond = formationBoard(club, line, 'diamond');
  const shield = formationBoard(club, line, 'shield');
  const spear = formationBoard(club, line, 'spear');
  assert.equal(diamond.find(p=>p.slot==='LM').role, 'LM');
  assert.equal(shield.find(p=>p.slot==='LM').role, 'LB');
  assert.equal(shield.find(p=>p.slot==='LM').outOfPosition, true);
  assert.equal(diamond.find(p=>p.slot==='LM').outOfPosition, false);
  assert.equal(spear.find(p=>p.slot==='RM').role, 'RF');
  assert.notEqual(shield.find(p=>p.slot==='LM').y, diamond.find(p=>p.slot==='LM').y);
  assert.equal(shield.find(p=>p.slot==='GK').playerId, diamond.find(p=>p.slot==='GK').playerId);
  assert.deepEqual(line, before);
  assert.equal(formationBoard(null, {LM:'stale'}, 'spear').find(p=>p.slot==='LM').overall, '—');
});

test('different clubs independently save formations in match snapshot and place players accordingly', () => {
  const selected=setup();
  selected.homeFormation='shield';
  selected.awayFormation='spear';
  const matchSetup=createMatchSetup(catalog,selected);
  assert.equal(matchSetup.teams.home.formation,'shield');
  assert.equal(matchSetup.teams.away.formation,'spear');
  const sim=new MatchSimulation({matchSetup});
  assert.equal(sim.state.teams.home.formation,'shield');
  assert.equal(sim.state.teams.away.formation,'spear');
  const hc=sim.state.players.find(p=>p.team==='home'&&p.position==='CB');
  const hl=sim.state.players.find(p=>p.team==='home'&&p.position==='LM');
  const vr=sim.state.players.find(p=>p.team==='away'&&p.position==='RM');
  assert.ok(hc.x < hl.x, 'Defensive setup should deploy two players side-by-side in backline');
  assert.equal(vr.x,-11,'Away two-forward shape mirrors its right-sided attacker');
  assert.equal(hc.z, 20,'Home deeper centre back is deployed in defensive shape');
});

test('legacy diamond defaults remain compatible, invalid formations rejected at both boundaries', () => {
  const standard=createMatchSetup(catalog,setup());
  assert.equal(Object.hasOwn(standard.teams.home,'formation'),false);
  const sim=new MatchSimulation({matchSetup:standard});
  assert.equal(sim.state.players.length,10);
  const invalid=setup(); invalid.homeFormation='4-2-2-2';
  assert.throws(()=>createMatchSetup(catalog,invalid),/Formasi/i);
  const tampered=structuredClone(standard); tampered.teams.away.formation='bad';
  assert.throws(()=>new MatchSimulation({matchSetup:tampered}),/Formasi/i);
});

test('off-ball targets change with 5v5 shape and preserve input immutability', () => {
  const target=Object.freeze({x:5,z:-2});
  const diamond=formationTarget('LM','home','diamond',target,-1);
  const shield=formationTarget('LM','home','shield',target,-1);
  const spear=formationTarget('LM','home','spear',target,-1);
  assert.deepEqual(diamond,target);
  assert.notDeepEqual(shield,diamond);
  assert.notDeepEqual(spear,diamond);
  assert.deepEqual(target,{x:5,z:-2});
});

test('formation setup is deterministic across freshly created simulations', () => {
  const selection=setup(); selection.homeFormation='spear'; selection.awayFormation='shield';
  const matchSetup=createMatchSetup(catalog,selection);
  const first=new MatchSimulation({matchSetup});
  const second=new MatchSimulation({matchSetup});
  first.start(); second.start();
  for(let i=0;i<300;i++){ first.step(1/60);second.step(1/60); }
  assert.deepEqual(first.state.players.map(p=>[p.x,p.z]),second.state.players.map(p=>[p.x,p.z]));
  assert.deepEqual(first.state.score,second.state.score);
});
