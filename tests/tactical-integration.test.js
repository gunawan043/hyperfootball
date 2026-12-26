import test from 'node:test';
import assert from 'node:assert/strict';
import { planTeamTactics, tacticalLaneRisk } from '../src/tactical-ai.js';
import { MatchSimulation } from '../src/match-simulation.js';

const snapshot = () => ({
  field: { width: 48, length: 72 }, phase: 'playing',
  ball: { x: 0, z: 0, ownerId: 'v4', vx: 0, vz: 0 },
  attackingTeam: 'away', controlledId: 'h4',
  attackDirection: { home: -1, away: 1 },
  players: [
    { id: 'hg', team: 'home', role: 'keeper', position: 'GK', x: 0, z: -30 },
    { id: 'h1', team: 'home', role: 'defender', position: 'CB', x: 1, z: -4, stamina: 1, attributes: { defense: .95 } },
    { id: 'h2', team: 'home', role: 'midfielder', position: 'LM', x: -10, z: -5, stamina: 1 },
    { id: 'h3', team: 'home', role: 'midfielder', position: 'RM', x: 10, z: -6, stamina: .8 },
    { id: 'h4', team: 'home', role: 'attacker', position: 'ST', x: 0, z: -2 },
    { id: 'vg', team: 'away', role: 'keeper', position: 'GK', x: 0, z: 30 },
    { id: 'v1', team: 'away', role: 'defender', position: 'CB', x: 0, z: 5, stamina: 1 },
    { id: 'v2', team: 'away', role: 'midfielder', position: 'LM', x: -9, z: 5, stamina: .9 },
    { id: 'v3', team: 'away', role: 'midfielder', position: 'RM', x: 8, z: 5, stamina: .8 },
    { id: 'v4', team: 'away', role: 'attacker', position: 'ST', x: 0, z: 0, stamina: 1 },
  ],
});
const find = (orders, id) => orders.find(order => order.id === id);

test('planning is pure, deterministic and stable when array order changes', () => {
  const input = snapshot(), before = structuredClone(input);
  const first = planTeamTactics(input);
  assert.deepEqual(input, before);
  assert.deepEqual(first, planTeamTactics({ ...input, players: [...input.players].reverse() }));
  assert.equal(first.length, input.players.length);
  assert.equal(new Set(first.map(order => order.team + ':' + order.id)).size, first.length);
});
test('attacking teammates offer safe options without replacing ball carrier', () => {
  const orders = planTeamTactics(snapshot());
  assert.equal(find(orders, 'v4').mode, 'carry-ball');
  for (const id of ['v1', 'v2', 'v3']) {
    const order = find(orders, id);
    assert.equal(order.type, 'support');
    assert.ok(['offer', 'run-forward', 'move-wide', 'short-option'].includes(order.mode));
    assert.ok(order.urgency > 0);
    assert.ok(Number.isFinite(order.target.x) && Number.isFinite(order.target.z));
  }
});
test('defending assigns exactly one primary and at most one cover while maintaining shape', () => {
  const orders = planTeamTactics(snapshot());
  const defend = orders.filter(order => order.team === 'home');
  assert.equal(defend.filter(order => order.mode === 'press').length, 1);
  assert.ok(defend.filter(order => order.mode === 'cover-press').length <= 1);
  assert.equal(find(orders, 'h4').mode, 'controlled');
  assert.ok(defend.some(order => ['hold-shape', 'screen-lane'].includes(order.mode)));
});
test('the most fatigued defender is not forced to press', () => {
  const input = snapshot();
  input.players.find(p => p.id === 'h1').stamina = .05;
  const orders = planTeamTactics(input);
  assert.notEqual(find(orders, 'h1').mode, 'press');
  assert.notEqual(find(orders, 'h1').mode, 'cover-press');
});
test('pressing is unavailable without fit defenders', () => {
  const input = snapshot();
  for (const p of input.players.filter(p => p.team === 'home')) p.stamina = 0;
  const orders = planTeamTactics(input);
  assert.equal(orders.filter(order => ['press', 'cover-press'].includes(order.mode)).length, 0);
});
test('screening assignments do not duplicate covered receiver', () => {
  const input = snapshot();
  input.controlledId = 'vg';
  const screened = planTeamTactics(input).filter(order => order.team === 'home' && order.mode === 'screen-lane');
  assert.equal(new Set(screened.map(order => order.markId)).size, screened.length);
});
test('interception-aware support risk increases with an opponent on lane', () => {
  const a = { x: 0, z: 0 }, b = { x: 0, z: 18 };
  assert.ok(tacticalLaneRisk(a, b, [{ x: 0, z: 9 }])
    > tacticalLaneRisk(a, b, [{ x: 15, z: 9 }]));
});
test('goals and touchlines bound planned destinations', () => {
  const input = snapshot();
  input.ball.z = 35.8;
  input.players.find(p => p.id === 'v2').x = -23.5;
  for (const o of planTeamTactics(input)) {
    if (o.type === 'keeper' || o.type === 'manual' || o.type === 'carrier') continue;
    assert.ok(Math.abs(o.target.x) <= 23 && Math.abs(o.target.z) <= 35);
  }
});
test('stoppage phases and keepers do not participate in tactical runs', () => {
  for (const phase of ['ready', 'result', 'paused', 'finished']) {
    const input = snapshot(); input.phase = phase;
    const orders = planTeamTactics(input);
    assert.ok(orders.every(o => ['stoppage', 'preserve-keeper'].includes(o.mode)));
  }
});
test('invalid input fails closed', () => {
  const input = snapshot(); input.players[0].x = NaN;
  assert.throws(() => planTeamTactics(input), TypeError);
  const duplicate = snapshot(); duplicate.players.push({ ...duplicate.players[0] });
  assert.throws(() => planTeamTactics(duplicate), /Duplicate/);
});
test('match steering consumes tactical plans without teleportation', () => {
  const sim = new MatchSimulation();
  sim.start();
  const outfield = sim.state.players.find(p => p.id === 'v2');
  const start = { x: outfield.x, z: outfield.z };
  sim.step(1 / 120);
  const traveled = Math.hypot(outfield.x - start.x, outfield.z - start.z);
  assert.ok(traveled >= 0 && traveled < .2);
  assert.ok(outfield.vx !== 0 || outfield.vz !== 0);
});
test('the GAME-01 selector remains callable and keeps its safety contract', () => {
  const sim = new MatchSimulation();
  sim.start();
  const passer = sim.state.players.find(p => p.id === 'v4');
  const chosen = sim._chooseAiPass(passer);
  assert.ok(chosen === null || (chosen.team === passer.team && chosen.id !== passer.id));
});
test('30 Hz and 60 Hz replay clocks give identical gameplay state', () => {
  const a = new MatchSimulation(), b = new MatchSimulation();
  a.start(); b.start();
  for (let t = 0; t < 120; t++) a.step(1 / 30);
  for (let t = 0; t < 240; t++) b.step(1 / 60);
  assert.deepEqual(a.state, b.state);
});


test('secondary press covers a different opponent from carrier and screening block', () => {
  const input = snapshot();
  input.controlledId = 'vg';
  const orders = planTeamTactics(input).filter(order => order.team === 'home');
  const cover = orders.find(order => order.mode === 'cover-press');
  const screens = orders.filter(order => order.mode === 'screen-lane');
  assert.ok(cover?.markId);
  assert.notEqual(cover.markId, input.ball.ownerId);
  assert.ok(screens.every(order => order.markId !== cover.markId && order.markId !== input.ball.ownerId));
  assert.ok(Math.hypot(cover.target.x - input.ball.x, cover.target.z - input.ball.z) > .1);
});

test('settled opposition possession uses coordinated press rather than opening-pass fallback', () => {
  const sim = new MatchSimulation();
  sim.start();
  const carrier = sim.state.players.find(p => p.id === 'v4');
  Object.assign(carrier, {x: 0, z: -4, vx: 0, vz: 0});
  Object.assign(sim.state.ball, {owner: carrier.id, x: carrier.x, z: carrier.z, vx: 0, vz: 0});
  sim.state.elapsed = 5;
  sim.state.possessionTeam = 'away';
  const defenders = sim.state.players.filter(p => p.team === 'home' && p.role !== 'keeper' && p.id !== sim.state.controlledId);
  const old = defenders.map(p => ({x:p.x,z:p.z}));
  sim._updateTeams(1 / 120, {});
  assert.ok(defenders.filter(p => p.stamina < 1).length >= 1);
  assert.ok(defenders.filter(p => p.stamina < 1).length <= 2);
  defenders.forEach((p,i) => assert.ok(Math.hypot(p.x-old[i].x,p.z-old[i].z) < .2));
});
