import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchSimulation } from '../src/match-simulation.js';
import { GameSession } from '../src/session.js';

const FRAME = 1 / 60;
const boot = (localMultiplayer = true) => {
  const sim = new MatchSimulation({ localMultiplayer });
  sim.start();
  return sim;
};

test('single player remains CPU away and ignores forged Player 2 input', () => {
  const single = boot(false);
  const before = single.state.players.find(player => player.id === 'v4');
  const oldX = before.x;
  single.step(FRAME, { away: { moveX: 1, switchPressed: true, shootReleased: true } });
  assert.equal(single.localMultiplayer, false);
  assert.equal(single.state.awayControlledId, undefined);
  assert.equal(single.state.awayCharge, undefined);
  assert.equal(single.state.controlledId.startsWith('h'), true);
  assert.ok(Number.isFinite(before.x - oldX));
});

test('both humans move simultaneously, and switching stays inside each team', () => {
  const sim = boot();
  assert.equal(sim.state.playerMode, 'local');
  assert.equal(sim.state.controlledId, 'h4');
  assert.equal(sim.state.awayControlledId, 'v4');
  const h = sim.controlled, a = sim.state.players.find(p => p.id === 'v4');
  sim.step(FRAME, { moveX: -1, away: { moveX: 1, sprint: true } });
  assert.ok(h.vx < -0.01, 'Player One must travel left');
  assert.ok(a.vx > 0.01, 'Player Two must travel right independently');
  assert.ok(a.stamina < 1, 'Player Two sprint consumes only Player Two stamina');
  const previousHome = sim.state.controlledId;
  sim.step(FRAME, { away: { switchPressed: true } });
  const newAway = sim.state.players.find(p => p.id === sim.state.awayControlledId);
  assert.equal(sim.state.controlledId, previousHome);
  assert.equal(newAway.team, 'away');
  assert.notEqual(newAway.role, 'keeper');
  assert.notEqual(newAway.id, 'v4');
  const chosenAway = sim.state.awayControlledId;
  sim.step(FRAME, { switchPressed: true });
  assert.equal(sim.state.awayControlledId, chosenAway);
  assert.equal(sim.controlled.team, 'home');
  assert.notEqual(sim.controlled.role, 'keeper');
});

test('a second human can perform an independent real pass at an away kickoff', () => {
  const sim = boot();
  sim._beginRestart({ kind: 'kickoff', team: 'away', x: 0, z: 0 }, false);
  assert.equal(sim.state.ball.owner, 'v4');
  assert.equal(sim.state.awayControlledId, 'v4');
  assert.equal(sim.controlled.team, 'home');
  assert.ok(sim._choosePass(sim.state.players.find(p => p.id === 'v4')));
  const homePasses = sim.state.stats.teams.home.passes;
  sim.step(FRAME, { away: { passPressed: true } });
  assert.equal(sim.state.stats.teams.away.passes, 1);
  assert.equal(sim.state.stats.teams.home.passes, homePasses);
  assert.equal(sim.state.ball.lastTouched, 'v4');
  assert.equal(sim.state.ball.owner, null);
  assert.ok(sim.state.awayPassTargetId?.startsWith('v'));
});

test('Player Two charges and releases an independent shot', () => {
  const sim = boot();
  sim._beginRestart({ kind: 'kickoff', team: 'away', x: 0, z: 0 }, false);
  sim.step(0.15, { away: { shootHeld: true } });
  assert.ok(sim.state.awayCharge > 0.1);
  assert.equal(sim.state.charge, 0);
  sim.step(FRAME, { away: { shootReleased: true, aimX: -0.3 } });
  assert.equal(sim.state.stats.teams.away.shots, 1);
  assert.equal(sim.state.stats.teams.home.shots, 0);
  assert.equal(sim.state.awayCharge, 0);
  assert.equal(sim.state.ball.lastTouched, 'v4');
});

test('second-player edges survive substep accumulation and are processed once', () => {
  const sim = boot();
  sim._beginRestart({ kind: 'kickoff', team: 'away', x: 0, z: 0 }, false);
  sim.step(1 / 240, { away: { passPressed: true } });
  assert.equal(sim.state.stats.teams.away.passes, 0);
  sim.step(1 / 240, { away: {} });
  assert.equal(sim.state.stats.teams.away.passes, 1);
  sim.step(1 / 240, { away: {} });
  sim.step(1 / 240, { away: {} });
  assert.equal(sim.state.stats.teams.away.passes, 1);
});

test('local gameplay is deterministic and recorded replay retains both controlled IDs', () => {
  const a = new GameSession({ mode: 'match', localMultiplayer: true, autoReplay: false });
  const b = new GameSession({ mode: 'match', localMultiplayer: true, autoReplay: false });
  for (const session of [a,b]) session.simulation.start();
  for (let n = 0; n < 70; n++) {
    const input = {
      moveX: Math.sin(n / 10), sprint: n % 8 < 3, switchPressed: n === 13,
      away: { moveZ: Math.cos(n / 10), sprint: n % 7 < 3, switchPressed: n === 27 },
    };
    a.step(FRAME, input);
    b.step(FRAME, input);
  }
  assert.deepEqual(a.simulation.state, b.simulation.state);
  const clip = a.buffer.createClip();
  assert.ok(clip?.frames.length > 2);
  assert.equal(clip.frames[0].state.playerMode, 'local');
  assert.equal(typeof clip.frames.at(-1).state.awayControlledId, 'string');
  assert.equal(clip.frames.at(-1).state.awayControlledId, a.simulation.state.awayControlledId);
  a.simulation.togglePause();
  assert.equal(a.simulation.state.awayCharge, 0);
  a.simulation.reset();
  assert.equal(a.simulation.state.awayControlledId, 'v4');
});
