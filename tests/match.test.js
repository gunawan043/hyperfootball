import test from 'node:test';
import assert from 'node:assert/strict';
import { MATCH_FIELD, MatchSimulation } from '../src/match-simulation.js';

const simulate = (sim, seconds, input = {}, dt = 1 / 60) => {
  for (let frame = 0; frame < Math.round(seconds / dt); frame++) sim.step(dt, typeof input === 'function' ? input(frame) : input);
};
const started = options => { const sim = new MatchSimulation(options); sim.start(); return sim; };
const clearMouth = sim => {
  for (const player of sim.state.players) Object.assign(player, { x: 20, z: 0, vx: 0, vz: 0 });
};
const inject = (sim, overrides) => Object.assign(sim.state.ball, { owner: null, x: 0, y: 0.5, z: 0, vx: 0, vy: 0, vz: 0, lastTouched: 'h4' }, overrides);
const goal = (sim, sign, lastTouched = sign < 0 ? 'h4' : 'v4') => {
  clearMouth(sim);
  inject(sim, { x: 0, z: sign * 35.75, vz: sign * 24, lastTouched });
  simulate(sim, 0.05);
};

test('the public contract contains two complete original five-player teams', () => {
  const sim = new MatchSimulation();
  assert.equal(sim.state.mode, 'match');
  assert.equal(sim.state.scenario, 'match');
  assert.equal(sim.state.field, MATCH_FIELD);
  assert.equal(MATCH_FIELD.length, 72);
  assert.equal(MATCH_FIELD.width, 48);
  assert.equal(sim.state.players.length, 10);
  assert.deepEqual(sim.state.players.map(p => p.id), ['hg', 'h1', 'h2', 'h3', 'h4', 'vg', 'v1', 'v2', 'v3', 'v4']);
  for (const team of ['home', 'away']) {
    const players = sim.state.players.filter(p => p.team === team);
    assert.equal(players.filter(p => p.role === 'keeper').length, 1);
    assert.deepEqual(players.map(p => p.position), ['GK', 'CB', 'LM', 'RM', 'ST']);
    for (const p of players) assert.ok(Number.isFinite(p.animationPhase) && p.stamina === 1);
  }
  assert.equal(sim.state.phase, 'ready');
  assert.equal(sim.state.match.remaining, 180);
  assert.equal(sim.state.stats.attempts, 0);
  assert.equal(sim.state.ball.owner, sim.state.controlledId);
  sim.step(1 / 60, { moveZ: -1 });
  assert.equal(sim.state.elapsed, 0);
  sim.start();
  assert.equal(sim.state.stats.attempts, 1);
  assert.equal(sim.state.phase, 'playing');
});

test('J performs a physical pass and a receiving home teammate becomes controlled', () => {
  const sim = started();
  const original = { ...sim.state.ball };
  const receiver = sim.state.passTargetId;
  assert.ok(receiver && receiver !== sim.state.controlledId);
  sim.step(1 / 60, { passPressed: true });
  assert.equal(sim.state.ball.owner, null);
  assert.equal(sim.state.stats.passes, 1);
  assert.equal(sim.state.stats.teams.home.passes, 1);
  assert.equal(sim.state.passTargetId, receiver);
  assert.ok(Math.hypot(sim.state.ball.x - original.x, sim.state.ball.z - original.z) < 0.5);
  simulate(sim, 1.7);
  assert.equal(sim.state.stats.completedPasses, 1);
  assert.equal(sim.state.ball.owner, receiver);
  assert.equal(sim.state.controlledId, receiver);
  assert.equal(sim.state.phase, 'playing');
  assert.equal(sim.state.lastTouch.playerId, receiver);
});

test('pass direction selects a useful teammate on that side, and tiny-frame action edges are retained', () => {
  const left = started(), right = started();
  left.step(1 / 240, { moveX: -1, passPressed: true });
  assert.equal(left.state.stats.passes, 0);
  left.step(1 / 240, { moveX: -1 });
  right.step(1 / 60, { moveX: 1, passPressed: true });
  assert.equal(left.state.stats.passes, 1);
  assert.equal(right.state.stats.passes, 1);
  assert.ok(left.state.players.find(p => p.id === left.state.passTargetId).x < 0);
  assert.ok(right.state.players.find(p => p.id === right.state.passTargetId).x > 0);
  assert.notEqual(left.state.passTargetId, right.state.passTargetId);
});

test('player movement retains inertia, sprint costs stamina, and E slows close control', () => {
  const sim = started();
  sim.step(1 / 60, { moveX: 1, sprint: true });
  assert.ok(sim.controlled.vx > 0 && sim.controlled.vx < 1);
  simulate(sim, 0.8, { moveX: 1, sprint: true });
  const fast = sim.controlled.vx;
  assert.ok(fast > 6.8);
  assert.ok(sim.controlled.stamina < 0.94);
  sim.step(1 / 60, {});
  assert.ok(sim.controlled.vx > fast * 0.8);
  simulate(sim, 0.7, { moveX: 1, closeControl: true });
  assert.ok(sim.controlled.vx < 2.5);
  assert.equal(sim.controlled.closeControl, true);
  assert.equal(sim.controlled.sprinting, false);
});

test('Q changes to a nearby useful home outfield player and never selects a keeper', () => {
  const sim = started();
  const before = sim.state.controlledId;
  sim.step(1 / 60, { switchPressed: true });
  assert.notEqual(sim.state.controlledId, before);
  for (let n = 0; n < 20; n++) {
    sim.step(1 / 60, { switchPressed: true });
    assert.equal(sim.controlled.team, 'home');
    assert.notEqual(sim.controlled.role, 'keeper');
  }
});

test('standing tackle requires reach, respects its cooldown and transfers continuous possession', () => {
  const sim = started();
  simulate(sim, 0.6);
  const home = sim.controlled, away = sim.state.players.find(p => p.id === 'v4');
  const arrange = (near = true) => {
    for (const p of sim.state.players) Object.assign(p, { x: p.team === 'home' ? -20 : 20, z: 10, vx: 0, vz: 0 });
    Object.assign(home, { x: 0, z: 0, heading: Math.PI });
    Object.assign(away, { x: 0, z: near ? -1.25 : -12, heading: 0 });
    inject(sim, { owner: away.id, lastTouched: away.id, x: 0, z: near ? -0.8 : -11.4, y: 0.11 });
  };
  arrange(false);
  sim.step(1 / 60, { tacklePressed: true });
  assert.equal(sim.state.ball.owner, away.id);
  assert.equal(sim.state.stats.teams.home.tackles, 0);
  simulate(sim, 0.9);
  arrange(true);
  sim.step(1 / 60, { tacklePressed: true });
  assert.equal(sim.state.ball.owner, home.id);
  assert.equal(sim.state.stats.teams.home.tackles, 1);
  assert.equal(sim.state.phase, 'playing');
  arrange(true);
  sim.step(1 / 60, { tacklePressed: true });
  assert.equal(sim.state.ball.owner, away.id);
  assert.equal(sim.state.stats.teams.home.tackles, 1);
  simulate(sim, 0.9);
  arrange(true);
  sim.step(1 / 60, { tacklePressed: true });
  assert.equal(sim.state.ball.owner, home.id);
  assert.equal(sim.state.stats.teams.home.tackles, 2);
});

test('a charged real shot can be saved, held briefly, and distributed into continuous play', () => {
  const sim = started();
  for (const p of sim.state.players) if (p.role !== 'keeper') Object.assign(p, { x: 20, z: 0 });
  Object.assign(sim.controlled, { x: 0, z: -20, heading: Math.PI });
  inject(sim, { owner: sim.controlled.id, x: 0, z: -20.65, y: 0.11 });
  simulate(sim, 0.3, { shootHeld: true });
  assert.ok(sim.state.charge > 0.3);
  sim.step(1 / 60, { shootReleased: true, aimX: 0.2 });
  assert.equal(sim.state.stats.shots, 1);
  assert.equal(sim.state.ball.owner, null);
  assert.ok(sim.state.ball.vz < -20 && sim.state.ball.vy > 0);
  let caught = false;
  for (let frame = 0; frame < 150; frame++) {
    sim.step(1 / 60);
    if (sim.state.ball.owner === 'vg') caught = true;
  }
  assert.equal(caught, true);
  assert.equal(sim.state.stats.teams.away.saves, 1);
  assert.equal(sim.state.stats.saves, 0, 'legacy aggregate belongs to home team');
  assert.equal(sim.state.stats.teams.away.passes, 1);
  assert.notEqual(sim.state.ball.owner, 'vg', 'keeper does not recatch its own release');
  assert.equal(sim.state.phase, 'playing');
  assert.equal(sim.state.stats.attempts, 1, 'saving is not a restart');
});

test('the complete ball must cross either goal line before scoring and a goal is counted once', () => {
  for (const sign of [-1, 1]) {
    const sim = started(); clearMouth(sim);
    inject(sim, { z: sign * 36.03, vz: sign * 0.1 });
    sim.step(1 / 60);
    assert.equal(sim.state.stats.goals, 0);
    assert.equal(sim.state.phase, 'playing');
    goal(sim, sign);
    const team = sign < 0 ? 'home' : 'away';
    assert.equal(sim.state.score[team], 1);
    assert.equal(sim.state.score[team === 'home' ? 'away' : 'home'], 0);
    assert.equal(sim.state.stats.goals, 1);
    assert.equal(sim.state.result.kind, 'goal');
    assert.equal(sim.state.result.team, team);
    assert.equal(sim.state.result.goalZ, sign * 36);
    const clock = sim.state.elapsed;
    simulate(sim, 1);
    assert.equal(sim.state.stats.goals, 1);
    assert.equal(sim.state.elapsed, clock);
    assert.ok(Math.abs(sim.state.ball.z) <= 38.25);
  }
});

test('own goals are awarded by the goal end and kickoff belongs to the conceding team', () => {
  for (const sign of [-1, 1]) {
    const sim = started();
    const scorer = sign < 0 ? 'v1' : 'h1';
    goal(sim, sign, scorer);
    const team = sign < 0 ? 'home' : 'away', conceded = team === 'home' ? 'away' : 'home';
    assert.equal(sim.state.score[team], 1);
    assert.equal(sim.state.result.scorerId, scorer);
    assert.match(sim.state.result.subtitle, /bunuh diri/);
    assert.equal(sim.state.restart.team, conceded);
    const clock = sim.state.elapsed;
    sim.continueAfterResult();
    assert.equal(sim.state.phase, 'playing');
    assert.equal(sim.state.elapsed, clock);
    assert.equal(sim.state.match.kickoffTeam, conceded);
    assert.equal(sim.state.players.find(p => p.id === sim.state.ball.owner).team, conceded);
    assert.equal(sim.state.stats.attempts, 2);
    assert.equal(sim.state.attemptTime, 0);
    assert.equal(sim.state.stats.goals, 1);
  }
});

test('shots beyond the posts or above the bar produce end-line restarts, never goals', () => {
  for (const sign of [-1, 1]) for (const point of [{ x: 4.25, y: 0.5 }, { x: 0, y: 3.2 }]) {
    const sim = started(); clearMouth(sim);
    inject(sim, { ...point, z: sign * 35.75, vz: sign * 24, lastTouched: sign < 0 ? 'h4' : 'v4' });
    simulate(sim, 0.06);
    assert.equal(sim.state.stats.goals, 0);
    assert.equal(sim.state.result.kind, 'goalkick');
    assert.equal(sim.state.result.team, sign < 0 ? 'away' : 'home');
  }
});

test('swept posts and crossbars at both ends reflect fast shots before they can score', () => {
  for (const sign of [-1, 1]) for (const point of [{ x: MATCH_FIELD.goalWidth / 2 + 0.06, y: 0.6 }, { x: 0, y: MATCH_FIELD.goalHeight + 0.06 }]) {
    const sim = started(); clearMouth(sim);
    inject(sim, { ...point, z: sign * 35.4, vz: sign * 38 });
    simulate(sim, 0.05);
    assert.equal(sim.state.stats.goals, 0);
    assert.ok(sim.state.ball.vz * sign < 0, 'shot rebounds toward the pitch');
    assert.equal(sim.state.lastEvent.type, 'post');
  }
});

test('touchline restarts go to the opposing last-touch team and preserve score/active time', () => {
  const sim = started();
  inject(sim, { x: 23.95, z: 10, vx: 18, lastTouched: 'v2' });
  simulate(sim, 0.05);
  assert.equal(sim.state.result.kind, 'kickin');
  assert.equal(sim.state.restart.team, 'home');
  const elapsed = sim.state.elapsed;
  simulate(sim, 0.5);
  assert.equal(sim.state.elapsed, elapsed);
  sim.continueAfterResult();
  assert.equal(sim.state.stats.attempts, 2);
  assert.equal(sim.state.attemptTime, 0);
  assert.equal(sim.state.elapsed, elapsed);
  assert.equal(sim.controlled.team, 'home');
  assert.equal(sim.state.ball.owner, sim.state.controlledId);
  assert.ok(Math.abs(sim.state.ball.x) < MATCH_FIELD.width / 2);
});

test('corner versus goal kick is determined by last touch at both ends', () => {
  for (const sign of [-1, 1]) for (const defenderTouch of [true, false]) {
    const sim = started(); clearMouth(sim);
    const defending = sign < 0 ? 'away' : 'home';
    const attacking = defending === 'home' ? 'away' : 'home';
    const lastTeam = defenderTouch ? defending : attacking;
    inject(sim, { x: 9, z: sign * 35.9, vz: sign * 16, lastTouched: lastTeam === 'home' ? 'h1' : 'v1' });
    simulate(sim, 0.05);
    assert.equal(sim.state.result.kind, defenderTouch ? 'corner' : 'goalkick');
    assert.equal(sim.state.restart.team, defenderTouch ? attacking : defending);
    sim.continueAfterResult();
    assert.equal(sim.state.phase, 'playing');
    const owner = sim.state.players.find(p => p.id === sim.state.ball.owner);
    assert.equal(owner.team, defenderTouch ? attacking : defending);
    assert.equal(owner.role === 'keeper', !defenderTouch);
    if (!defenderTouch) {
      simulate(sim, 2);
      assert.notEqual(sim.state.ball.owner, owner.id, 'goal kick is distributed by the AI keeper');
    }
  }
});

test('pausing freezes the entire match and goal presentation can resume after a replay pause', () => {
  const sim = started(); simulate(sim, 0.4, { moveX: 1 });
  sim.togglePause();
  const frozen = JSON.stringify(sim.state);
  simulate(sim, 1, { shootReleased: true, moveZ: -1 });
  assert.equal(JSON.stringify(sim.state), frozen);
  sim.togglePause();
  assert.equal(sim.state.phase, 'playing');
  goal(sim, -1);
  sim.togglePause();
  const score = { ...sim.state.score }, elapsed = sim.state.elapsed;
  assert.equal(sim.continueAfterResult(), true);
  assert.equal(sim.state.phase, 'playing');
  assert.deepEqual(sim.state.score, score);
  assert.equal(sim.state.elapsed, elapsed);
});

test('a goal on the final active substep keeps its tail then ends the match without a kickoff', () => {
  const sim = started({ duration: 1 }); clearMouth(sim);
  sim.state.elapsed = 1 - 1 / 120;
  inject(sim, { z: -36.05, vz: -24 });
  sim.step(1 / 120);
  assert.equal(sim.state.result.kind, 'goal');
  assert.equal(sim.state.match.remaining, 0);
  const attempts = sim.state.stats.attempts;
  simulate(sim, 0.75);
  assert.equal(sim.state.phase, 'result');
  assert.equal(sim.state.elapsed, 1);
  sim.continueAfterResult();
  assert.equal(sim.state.phase, 'finished');
  assert.equal(sim.state.result.kind, 'fulltime');
  assert.equal(sim.state.stats.attempts, attempts);
  assert.equal(sim.state.score.home, 1);
});

test('a non-goal boundary crossing at time expiry immediately finishes instead of scheduling a restart', () => {
  const sim = started({ duration: 1 });
  sim.state.elapsed = 1 - 1 / 120;
  inject(sim, { x: 24.05, z: 10, vx: 20 });
  sim.step(1 / 120);
  assert.equal(sim.state.phase, 'finished');
  assert.equal(sim.state.result.kind, 'fulltime');
  assert.equal(sim.state.restart, null);
  assert.equal(sim.state.stats.attempts, 1);
});

test('fixed substeps preserve positions, physics, decisions and clock at 30 and 60 Hz', () => {
  const a = started(), b = started();
  for (const sim of [a, b]) sim.step(1 / 60, { passPressed: true, moveX: 1 });
  simulate(a, 12, { moveZ: -0.7, moveX: 0.4, sprint: true }, 1 / 60);
  simulate(b, 12, { moveZ: -0.7, moveX: 0.4, sprint: true }, 1 / 30);
  assert.equal(a.state.phase, b.state.phase);
  assert.equal(a.state.controlledId, b.state.controlledId);
  for (let i = 0; i < a.state.players.length; i++) for (const key of ['x', 'z', 'vx', 'vz', 'heading', 'stamina', 'animationPhase', 'animationSpeed']) assert.ok(Math.abs(a.state.players[i][key] - b.state.players[i][key]) < 1e-8, `${i}/${key}`);
  for (const key of ['x', 'y', 'z', 'vx', 'vy', 'vz']) assert.ok(Math.abs(a.state.ball[key] - b.state.ball[key]) < 1e-8, key);
  assert.deepEqual(a.state.stats, b.state.stats);
  assert.equal(a.state.elapsed, b.state.elapsed);
});

test('a complete unattended 180-second match has real away build-up, shots, saves and a final whistle', () => {
  const sim = started();
  let maximumAttackZ = -Infinity, sawKeeper = false, wallFrames = 0;
  for (; wallFrames < 60 * 280 && sim.state.phase !== 'finished'; wallFrames++) {
    sim.step(1 / 60);
    if (sim.state.possessionTeam === 'away') maximumAttackZ = Math.max(maximumAttackZ, sim.state.ball.z);
    sawKeeper ||= sim.state.ball.owner === 'hg';
    for (const player of sim.state.players) {
      for (const key of ['x', 'z', 'vx', 'vz', 'heading', 'stamina', 'animationPhase', 'animationSpeed']) assert.ok(Number.isFinite(player[key]), `${player.id}.${key}`);
      assert.ok(Math.abs(player.x) < 25 && Math.abs(player.z) < 37);
      for (const key of ['speed', 'leanForward', 'leanSide', 'turnRate', 'recovery', 'cycle']) assert.ok(Number.isFinite(player.motion[key]), `${player.id}.motion.${key}`);
      for (const foot of Object.values(player.motion.feet)) {
        assert.ok([foot.x, foot.y, foot.z, foot.heading, foot.plant].every(Number.isFinite));
        assert.ok(Math.abs(foot.x) < 27 && Math.abs(foot.z) < 40);
      }
    }
    for (const key of ['x', 'y', 'z', 'vx', 'vy', 'vz']) assert.ok(Number.isFinite(sim.state.ball[key]), key);
    assert.ok(Math.abs(sim.state.ball.z) < 42 && Math.abs(sim.state.ball.x) < 30);
    assert.notEqual(sim.controlled.role, 'keeper');
  }
  assert.equal(sim.state.phase, 'finished');
  assert.equal(sim.state.elapsed, 180);
  assert.equal(sim.state.match.remaining, 0);
  assert.equal(sim.state.match.finished, true);
  assert.ok(maximumAttackZ > 20, 'away physically carries the ball toward the home goal');
  assert.ok(sim.state.stats.teams.away.passes >= 3);
  assert.ok(sim.state.stats.teams.away.completedPasses >= 2);
  assert.ok(sim.state.stats.teams.away.shots >= 2);
  assert.ok(sim.state.stats.teams.away.tackles >= 1);
  assert.equal(sawKeeper, true);
  assert.ok(sim.state.stats.saves > 0);
  assert.equal(sim.state.stats.goals, sim.state.score.home + sim.state.score.away);
  assert.ok(wallFrames / 60 >= 180, 'presentation pauses add wall time, not active time');
  const final = JSON.stringify(sim.state);
  simulate(sim, 1, { moveZ: -1, shootReleased: true });
  assert.equal(JSON.stringify(sim.state), final);
  sim.reset({ clearStats: false });
  assert.equal(sim.state.phase, 'playing');
  assert.equal(sim.state.elapsed, 0);
  assert.deepEqual(sim.state.score, { home: 0, away: 0 });
  assert.equal(sim.state.stats.attempts, 1);
  assert.equal(sim.state.stats.goals, 0);
});

test('difficulty values validate and a custom-duration match ends without manual resets', () => {
  const sim = started({ duration: 2 });
  assert.equal(sim.setDifficulty('intense'), true);
  assert.equal(sim.setDifficulty('missing'), false);
  assert.equal(sim.state.difficulty, 'intense');
  simulate(sim, 2.1);
  assert.equal(sim.state.phase, 'finished');
  assert.equal(sim.state.match.duration, 2);
  assert.equal(sim.state.elapsed, 2);
});

test('dribbling records the actual impulse point and leaves an overhit ball untouched until a foot can reach it', () => {
  const sim = started();
  for (const player of sim.state.players) Object.assign(player, { x: player.team === 'home' ? -20 : 20, z: 10, vx: 0, vz: 0 });
  Object.assign(sim.controlled, { x: 0, z: 0, vx: 0, vz: 0, heading: Math.PI });
  inject(sim, { owner: sim.controlled.id, x: 0, z: -1.6, y: 0.11, vx: 0, vz: 0 });
  simulate(sim, 0.1);
  assert.equal(sim.state.ball.vx, 0);
  assert.equal(sim.state.ball.vz, 0);
  assert.equal(sim.state.ball.z, -1.6, 'a held ownership reference cannot pull a distant ball toward the boot');
  assert.equal(sim.controlled.contact, null);
  sim.state.ball.z = -0.38;
  sim.step(1 / 120);
  const contact = sim.controlled.contact;
  assert.equal(contact.kind, 'dribble');
  assert.equal(contact.z, -0.38, 'event records the physical point before flight integration');
  assert.ok(sim.state.ball.vz < -1);
  assert.ok(sim.state.ball.z < contact.z);
  const point = { x: contact.x, y: contact.y, z: contact.z };
  sim.step(1 / 120);
  assert.deepEqual({ x: contact.x, y: contact.y, z: contact.z }, point, 'recorded impact is not dragged with the moving ball');
});

test('a successful standing tackle has its own contact, makes the loser recover, and cannot release a prepared shot after possession is lost', () => {
  const sim = started();
  simulate(sim, 0.6);
  const home = sim.controlled;
  const away = sim.state.players.find(player => player.id === 'v4');
  for (const player of sim.state.players) Object.assign(player, { x: player.team === 'home' ? -20 : 20, z: 12, vx: 0, vz: 0 });
  Object.assign(home, { x: 0, z: 0, vx: 0, vz: 0, heading: Math.PI });
  Object.assign(away, { x: 0, z: -1.2, vx: 0, vz: 0, heading: 0, pressureTime: 0.5, tackleCooldown: 0 });
  inject(sim, { owner: home.id, x: 0, z: -0.65, y: 0.11, lastTouched: home.id });
  sim.state.charge = 0.8;
  const shots = sim.state.stats.shots;
  sim.step(1 / 120, { shootReleased: true });
  assert.equal(sim.state.ball.owner, away.id, 'the opponent reaches the ball before the prepared release');
  assert.equal(away.action, 'tackle');
  assert.equal(away.contact.kind, 'tackle');
  assert.equal(home.action, 'stumble');
  assert.ok(home.motion.recovery > 0);
  assert.equal(home.contact, null);
  assert.equal(sim.state.stats.shots, shots, 'a lost shot preparation never creates a phantom shot');
  assert.equal(sim.state.charge, 0);
  assert.equal(sim.state.stats.teams.away.tackles, 1);
});

test('recorded motion, planted soles and contact identities are invariant at 30 versus 60 outer updates per second', () => {
  const a = started(), b = started();
  simulate(a, 3, { moveX: 0.7, moveZ: -0.4, closeControl: true }, 1 / 60);
  simulate(b, 3, { moveX: 0.7, moveZ: -0.4, closeControl: true }, 1 / 30);
  for (let i = 0; i < a.state.players.length; i++) {
    assert.deepEqual(a.state.players[i].motion, b.state.players[i].motion);
    assert.deepEqual(a.state.players[i].contact, b.state.players[i].contact);
    assert.equal(a.state.players[i].contactSerial, b.state.players[i].contactSerial);
  }
  const before = structuredClone(a.state);
  a.togglePause();
  const paused = structuredClone(a.state);
  a.step(0.08, { moveX: -1, tacklePressed: true });
  assert.deepEqual(a.state, paused);
  a.togglePause();
  a.reset();
  for (const player of a.state.players) {
    const previous = before.players.find(other => other.id === player.id);
    assert.ok(player.motion.epoch > previous.motion.epoch);
    assert.equal(player.contact, null);
    assert.equal(player.contactSerial, previous.contactSerial);
    for (const foot of Object.values(player.motion.feet)) assert.ok(Math.hypot(foot.x - player.x, foot.z - player.z) < 0.3);
  }
});

test('an out-of-reach pass or shot gives feedback without a fake impulse, statistic, contact or delayed release', () => {
  for (const [input, stat, kind] of [[{ passPressed: true }, 'passes', 'pass'], [{ shootReleased: true }, 'shots', 'shot']]) {
    const sim = started();
    for (const player of sim.state.players) Object.assign(player, { x: player.team === 'home' ? -20 : 20, z: 12, vx: 0, vz: 0 });
    Object.assign(sim.controlled, { x: 0, z: 0, vx: 0, vz: 0, heading: Math.PI });
    inject(sim, { owner: sim.controlled.id, x: 0, z: -1.7, y: 0.11, vx: 0, vy: 0, vz: 0 });
    sim.state.charge = 0.7;
    const original = structuredClone(sim.state.ball);
    sim.step(1 / 120, input);
    assert.equal(sim.state.stats[stat], 0);
    assert.equal(sim.controlled.contact, null);
    assert.deepEqual(sim.state.ball, original);
    assert.equal(sim.state.lastEvent.type, 'reach');
    assert.match(sim.state.lastEvent.text, /Dekati bola/);

    sim.state.ball.z = -0.5;
    sim.step(1 / 120);
    assert.equal(sim.state.stats[stat], 0, 'moving back in reach never auto-fires the rejected command');
    assert.equal(sim.state.ball.owner, sim.controlled.id);
    sim.state.charge = 0.7;
    sim.step(1 / 120, input);
    assert.equal(sim.state.stats[stat], 1, 'a fresh valid command remains immediate');
    assert.equal(sim.controlled.contact.kind, kind);
    assert.equal(sim.state.ball.owner, null);
  }
});
