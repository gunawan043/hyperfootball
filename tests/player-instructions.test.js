import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeInstructions, applyPlayerInstruction } from '../src/player-instructions.js';
import { createDemoCatalog, createDefaultLineup, createMatchSetup } from '../src/roster.js';
import { MatchSimulation } from '../src/match-simulation.js';

const catalog = createDemoCatalog();
const draft = () => ({
  homeClubId: catalog.clubs[0].id, awayClubId: catalog.clubs[1].id,
  homeLineup: createDefaultLineup(catalog.clubs[0]),
  awayLineup: createDefaultLineup(catalog.clubs[1]),
});

test('optional instructions normalize and omit all balanced defaults without mutating user input', () => {
  const raw = Object.freeze({
    CB: Object.freeze({ attack: 'hold', defense: 'press' }),
    LM: Object.freeze({ attack: 'balanced' }),
  });
  assert.deepEqual(normalizeInstructions(raw), { CB:{attack:'hold',defense:'press'} });
  assert.deepEqual(normalizeInstructions(null), {});
  assert.deepEqual(normalizeInstructions({ST:{defense:'hold'}}),
    {ST:{attack:'balanced',defense:'hold'}});
  assert.deepEqual(raw.CB, {attack:'hold',defense:'press'});
});

test('rejects malformed/unknown individual instructions, GK and rogue object keys', () => {
  for (const raw of [[], 'aggressive', {GK:{attack:'forward'}},
    {ST:{attack:'flank'}}, {ST:{defense:'bite'}},
    {CB:{attack:'forward', malicious:'yes'}}, {CB:null}, {INVALID:{}}]) {
    assert.throws(() => normalizeInstructions(raw), /Instruksi|Posisi/i, JSON.stringify(raw));
  }
});

test('both teams can store independent instructions and legal set-piece takers in match state', () => {
  const selection = draft();
  selection.homeInstructions = {CB:{attack:'hold',defense:'press'}, ST:{attack:'forward'}};
  selection.awayInstructions = {LM:{defense:'hold'}};
  selection.homeCornerTakerId = selection.homeLineup.LM;
  selection.homeKickinTakerId = selection.homeLineup.RM;
  selection.awayCornerTakerId = selection.awayLineup.ST;
  selection.awayKickinTakerId = selection.awayLineup.CB;
  const setup = createMatchSetup(catalog, selection);
  assert.equal(setup.teams.home.cornerTakerId, selection.homeLineup.LM);
  assert.equal(setup.teams.away.kickinTakerId, selection.awayLineup.CB);
  assert.deepEqual(setup.teams.home.instructions.CB, {attack:'hold',defense:'press'});
  const sim = new MatchSimulation({matchSetup:setup});
  assert.equal(sim.state.teams.home.cornerTakerId, selection.homeLineup.LM);
  assert.equal(sim.state.teams.away.cornerTakerId, selection.awayLineup.ST);
  assert.deepEqual(sim.state.teams.away.instructions, {LM:{attack:'balanced',defense:'hold'}});
  sim.start(); sim.reset();
  assert.equal(sim.state.teams.home.kickinTakerId, selection.homeLineup.RM);
});

test('invalid set-piece assignments and bad settings fail both roster and simulation boundaries', () => {
  const selection = draft();
  selection.homeCornerTakerId = selection.homeLineup.GK;
  assert.throws(() => createMatchSetup(catalog, selection), /Eksekutor/i);
  selection.homeCornerTakerId = 'other-team-player';
  assert.throws(() => createMatchSetup(catalog, selection), /Eksekutor/i);
  selection.homeCornerTakerId = null;
  selection.homeInstructions = {CB:{attack:'cheat'}};
  assert.throws(() => createMatchSetup(catalog, selection), /Instruksi/i);
  const setup = createMatchSetup(catalog, draft());
  const tampered = structuredClone(setup);
  tampered.teams.home.cornerTakerId = setup.lineups.away[1].playerId;
  assert.throws(() => new MatchSimulation({matchSetup:tampered}), /Eksekutor/i);
  delete tampered.teams.home.cornerTakerId;
  tampered.teams.away.instructions = {GK:{defense:'press'}};
  assert.throws(() => new MatchSimulation({matchSetup:tampered}), /Posisi/i);
});

test('assigned corner and kick-in takers actually take restarts rather than closest player', () => {
  const selection = draft();
  selection.homeCornerTakerId = selection.homeLineup.LM;
  selection.awayKickinTakerId = selection.awayLineup.RM;
  const sim = new MatchSimulation({matchSetup:createMatchSetup(catalog, selection)});
  sim.start();
  sim._beginRestart({kind:'corner',team:'home',x:-23,z:-34},false);
  assert.equal(sim.state.restart.takerId,'h2');
  assert.equal(sim.state.ball.owner,'h2');
  sim._beginRestart({kind:'kickin',team:'away',x:23,z:15},false);
  assert.equal(sim.state.restart.takerId,'v3');
  assert.equal(sim.state.ball.owner,'v3');
  sim._beginRestart({kind:'goalkick',team:'home',x:0,z:30},false);
  assert.equal(sim.state.restart.takerId,'hg');
});

test('individual instructions alter only eligible AI intentions, deterministically and immutably', () => {
  const player = Object.freeze({id:'h1',team:'home',position:'CB',x:0,z:0});
  const ball = Object.freeze({x:4,z:-6,vx:1,vz:0});
  const support = Object.freeze({id:'h1',type:'support',mode:'offer',
    target:Object.freeze({x:2,z:-5}),urgency:.5});
  const args = {player,ball,possessionTeam:'home',direction:-1};
  const attack = applyPlayerInstruction(support,{attack:'forward'},args);
  const hold = applyPlayerInstruction(support,{attack:'hold'},args);
  assert.equal(attack.mode,'individual-forward');
  assert.equal(hold.mode,'individual-hold');
  assert.ok(attack.target.z < support.target.z);
  assert.ok(hold.target.z > support.target.z);
  assert.deepEqual(applyPlayerInstruction(support,{attack:'forward'},{...args,possessionTeam:'away'}),support);
  assert.deepEqual(support.target,{x:2,z:-5});
  const defend = Object.freeze({id:'h1',type:'defend',mode:'hold-shape',target:Object.freeze({x:0,z:10})});
  const press = applyPlayerInstruction(defend,{defense:'press'}, {...args,possessionTeam:'away'});
  const fallback = applyPlayerInstruction(defend,{defense:'hold'}, {...args,possessionTeam:'away'});
  assert.equal(press.mode,'press');
  assert.equal(press.target.x,4.12);
  assert.equal(fallback.mode,'instruction-hold');
  assert.ok(fallback.target.z > defend.target.z);
});

test('position instructions influence real player movement yet retain replay determinism', () => {
  const standard = new MatchSimulation({matchSetup:createMatchSetup(catalog,draft())});
  const customized = draft();
  customized.homeInstructions = {CB:{attack:'forward',defense:'press'}};
  const setup = createMatchSetup(catalog,customized);
  const tuned = new MatchSimulation({matchSetup:setup});
  const replay = new MatchSimulation({matchSetup:setup});
  for (const sim of [standard,tuned,replay]) sim.start();
  for (let i=0;i<230;i++) {
    standard.step(1/60);
    tuned.step(1/60);
    replay.step(1/60);
  }
  const base = standard.state.players.find(player => player.id==='h1');
  const modified = tuned.state.players.find(player => player.id==='h1');
  assert.ok(Math.hypot(base.x-modified.x,base.z-modified.z)>.01,
    'CB instruction must affect actual position rather than only UI');
  assert.deepEqual(tuned.state.players.map(p=>[p.x,p.z]),
    replay.state.players.map(p=>[p.x,p.z]));
});

test('legacy team setups remain compatible with no fabricated instructions or set-piece roles', () => {
  const setup = createMatchSetup(catalog, draft());
  for(const side of ['home','away']) {
    assert.equal(Object.hasOwn(setup.teams[side],'instructions'),false);
    assert.equal(Object.hasOwn(setup.teams[side],'cornerTakerId'),false);
    assert.equal(Object.hasOwn(setup.teams[side],'kickinTakerId'),false);
  }
  const sim = new MatchSimulation({matchSetup:setup});
  assert.equal(sim.state.players.length,10);
});
