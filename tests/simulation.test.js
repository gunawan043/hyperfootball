import test from 'node:test';
import assert from 'node:assert/strict';
import { FIELD, FootballSimulation } from '../src/simulation.js';

const simulate = (simulation, duration, input = {}, dt = 1 / 60) => {
  for (let i = 0; i < Math.round(duration / dt); i++) simulation.step(dt, typeof input === 'function' ? input(i) : input);
};
const unobstructed = () => {
  const sim = new FootballSimulation();
  sim.start();
  Object.assign(sim.state.players.find(p => p.id === 'k1'), { x: 25, z: -35 });
  sim.state.players.find(p => p.id === 'd1').x = 25;
  return sim;
};
const injectedBall = (sim, overrides) => {
  Object.assign(sim.state.ball, { owner: null, vx: 0, vy: 0, vz: 0, y: FIELD.ballRadius }, overrides);
};

test('four players, phases, attempts, and paused time follow the public contract', () => {
  const sim = new FootballSimulation();
  assert.equal(sim.state.phase, 'ready');
  assert.deepEqual(sim.state.players.map(p => p.id), ['a1', 'a2', 'd1', 'k1']);
  assert.equal(sim.state.ball.owner, 'a1');
  assert.equal(sim.state.stats.attempts, 0);
  sim.step(1 / 60, { moveX: 1 });
  assert.equal(sim.state.elapsed, 0);
  sim.start();
  assert.equal(sim.state.stats.attempts, 1);
  simulate(sim, 0.5, { moveX: 1 });
  sim.togglePause();
  const frozen = JSON.stringify(sim.state);
  simulate(sim, 0.5, { moveZ: -1, shootReleased: true });
  assert.equal(JSON.stringify(sim.state), frozen);
  sim.togglePause();
  assert.equal(sim.state.phase, 'playing');
  sim.reset();
  assert.equal(sim.state.stats.attempts, 2);
  assert.equal(sim.state.ball.owner, 'a1');
  sim.reset({ clearStats: true });
  assert.equal(sim.state.stats.attempts, 1);
  assert.equal(sim.state.elapsed, 0);
});

test('locomotion accelerates and brakes instead of instantly changing velocity', () => {
  const sim = new FootballSimulation(); sim.start();
  sim.step(1 / 60, { moveZ: -1 });
  assert.ok(sim.controlled.vz < 0 && sim.controlled.vz > -1);
  simulate(sim, 0.7, { moveZ: -1 });
  assert.ok(sim.controlled.vz < -4.5);
  const speed = -sim.controlled.vz;
  sim.step(1 / 60, {});
  assert.ok(-sim.controlled.vz > speed * 0.8);
  simulate(sim, 0.65, {});
  assert.ok(Math.abs(sim.controlled.vz) < 0.05);
});

test('fixed substeps keep movement and ball state consistent at 30 and 60 updates/s', () => {
  const a = new FootballSimulation(), b = new FootballSimulation();
  a.start(); b.start();
  simulate(a, 1.5, { moveX: -0.65, moveZ: -0.6, sprint: true }, 1 / 60);
  simulate(b, 1.5, { moveX: -0.65, moveZ: -0.6, sprint: true }, 1 / 30);
  for (const key of ['x', 'z', 'vx', 'vz', 'heading', 'stamina', 'animationPhase', 'animationSpeed']) {
    assert.ok(Math.abs(a.controlled[key] - b.controlled[key]) < 1e-8, key);
  }
  for (const key of ['x', 'y', 'z', 'vx', 'vy', 'vz']) assert.ok(Math.abs(a.state.ball[key] - b.state.ball[key]) < 1e-8, key);
  assert.deepEqual(a.controlled.motion, b.controlled.motion, 'recorded foot anchors and balance are fixed-step state');
  assert.deepEqual(a.controlled.contact, b.controlled.contact, 'physical contact history is independent of render cadence');
});

test('a pass releases the actual ball and the receiving teammate takes control', () => {
  const sim = new FootballSimulation(); sim.start();
  const before = { ...sim.state.ball };
  sim.step(1 / 60, { passPressed: true });
  assert.equal(sim.state.ball.owner, null);
  assert.equal(sim.state.stats.passes, 1);
  assert.ok(Math.hypot(sim.state.ball.x - before.x, sim.state.ball.z - before.z) < 0.5);
  simulate(sim, 1.45, {});
  assert.equal(sim.state.stats.completedPasses, 1);
  assert.equal(sim.state.controlledId, 'a2');
  assert.equal(sim.state.ball.owner, 'a2');
});

test('charging and releasing shoots once, with an airborne trajectory', () => {
  const sim = new FootballSimulation(); sim.start();
  simulate(sim, 0.45, { shootHeld: true });
  assert.ok(sim.state.charge > 0.49 && sim.state.charge < 0.51);
  sim.step(1 / 60, { shootReleased: true, aimX: 0.7 });
  assert.equal(sim.state.stats.shots, 1);
  assert.equal(sim.state.ball.owner, null);
  assert.ok(sim.state.ball.vz < -20);
  assert.ok(sim.state.ball.vy > 0);
  simulate(sim, 0.12, { shootReleased: true });
  assert.equal(sim.state.stats.shots, 1);
});

test('the whole ball must cross the goal line; a valid goal is counted only once', () => {
  const sim = unobstructed();
  injectedBall(sim, { x: 0, z: FIELD.goalZ + 0.03, vz: -0.05 });
  sim.step(1 / 60, {});
  assert.equal(sim.state.stats.goals, 0);
  assert.equal(sim.state.phase, 'playing');
  injectedBall(sim, { x: 0, z: FIELD.goalZ + 0.25, vz: -15 });
  simulate(sim, 0.06, {});
  assert.equal(sim.state.stats.goals, 1);
  assert.equal(sim.state.result.kind, 'goal');
  simulate(sim, 1.5, {});
  assert.equal(sim.state.stats.goals, 1);
  assert.ok(sim.state.ball.z >= FIELD.goalZ - 2.25);
  assert.ok(Math.abs(sim.state.ball.x) < FIELD.goalWidth / 2);
});

test('shots outside the mouth or above the bar never count as goals', () => {
  for (const point of [{ x: 4.2, y: 0.11 }, { x: 0, y: 3.2 }]) {
    const sim = unobstructed();
    injectedBall(sim, { ...point, z: FIELD.goalZ + 0.25, vz: -24 });
    simulate(sim, 0.07, {});
    assert.equal(sim.state.stats.goals, 0);
    assert.equal(sim.state.result.kind, 'miss');
  }
});

test('fast shots collide with both a post and the crossbar instead of tunnelling', () => {
  for (const point of [{ x: FIELD.goalWidth / 2, y: 0.6 }, { x: 0, y: FIELD.goalHeight }]) {
    const sim = unobstructed();
    injectedBall(sim, { ...point, z: FIELD.goalZ + 0.6, vz: -38 });
    simulate(sim, 0.05, {});
    assert.equal(sim.state.stats.goals, 0);
    assert.ok(sim.state.ball.vz > 0);
    assert.equal(sim.state.lastEvent.type, 'post');
  }
});

test('crossing a touchline ends the attempt and reset preserves session statistics', () => {
  const sim = new FootballSimulation(); sim.start();
  injectedBall(sim, { x: FIELD.width / 2 + 0.05, z: -20, vx: 20 });
  simulate(sim, 0.05, {});
  assert.equal(sim.state.result.kind, 'out');
  const attempts = sim.state.stats.attempts;
  simulate(sim, 3, {});
  assert.equal(sim.state.phase, 'playing');
  assert.equal(sim.state.stats.attempts, attempts + 1);
});

test('scenario and difficulty choices validate values and retain required roles', () => {
  const sim = new FootballSimulation();
  assert.equal(sim.setDifficulty('intense'), true);
  assert.equal(sim.setDifficulty('unknown'), false);
  assert.equal(sim.state.difficulty, 'intense');
  assert.equal(sim.setScenario('finishing'), true);
  assert.equal(sim.state.phase, 'ready');
  assert.equal(sim.controlled.z, -36);
  assert.equal(sim.setScenario('unknown'), false);
  assert.equal(sim.state.scenario, 'finishing');
});

test('a normal long-range shot can be saved while a close finishing attempt can score', () => {
  for (const [scenario, outcome] of [['combination', 'save'], ['finishing', 'goal']]) {
    const sim = new FootballSimulation({ scenario }); sim.start();
    simulate(sim, 0.45, { shootHeld: true });
    sim.step(1 / 60, { shootReleased: true });
    for (let frame = 0; frame < 180 && sim.state.phase === 'playing'; frame++) sim.step(1 / 60, {});
    assert.equal(sim.state.result?.kind, outcome);
    assert.equal(sim.state.stats.shots, 1);
    assert.equal(sim.state.stats.goals, outcome === 'goal' ? 1 : 0);
    assert.equal(sim.state.stats.saves, outcome === 'save' ? 1 : 0);
  }
});

test('action edges survive a render interval smaller than the internal timestep', () => {
  const sim = new FootballSimulation(); sim.start();
  sim.step(1 / 240, { passPressed: true });
  assert.equal(sim.state.stats.passes, 0);
  sim.step(1 / 240, {});
  assert.equal(sim.state.stats.passes, 1);
  simulate(sim, 0.1, {});
  assert.equal(sim.state.stats.passes, 1);
});

test('three minutes of mixed actions never generate non-finite or runaway state', () => {
  const sim = new FootballSimulation(); sim.start();
  for (let frame = 0; frame < 60 * 180; frame++) {
    const phase = frame % 240;
    sim.step(1 / 60, {
      moveX: Math.sin(frame * 0.025), moveZ: -Math.cos(frame * 0.019),
      sprint: phase < 100, passPressed: phase === 100,
      closeControl: phase >= 90 && phase < 140,
      shootHeld: phase > 140 && phase < 170,
      shootReleased: phase === 170, switchPressed: phase === 225,
      aimX: Math.sin(frame * 0.03),
    });
    if (frame % 30 !== 0) continue;
    for (const entity of [...sim.state.players, sim.state.ball]) {
      for (const key of ['x', 'z', 'vx', 'vz']) assert.ok(Number.isFinite(entity[key]), `${frame}: ${key}`);
      assert.ok(Math.abs(entity.x) < 42);
      assert.ok(Math.abs(entity.z) < 65);
    }
    assert.ok(Number.isFinite(sim.state.ball.y) && sim.state.ball.y >= FIELD.ballRadius);
    for (const player of sim.state.players) {
      assert.ok(Number.isFinite(player.animationPhase));
      assert.ok(Number.isFinite(player.animationSpeed));
    }
  }
});

const firstTouchAttempt = ({ heading = 0, speed = 0, incoming = 10, closeControl = false, sprint = false } = {}) => {
  const sim = new FootballSimulation({ difficulty: 'relaxed' });
  sim.start();
  Object.assign(sim.controlled, { x: 0, z: -20, vx: 0, vz: speed, heading });
  Object.assign(sim.state.players.find(player => player.id === 'd1'), { x: 25, z: -35 });
  injectedBall(sim, { x: 0, z: -19.35, vz: -incoming });
  const before = { ...sim.state.ball };
  sim.step(1 / 120, { moveZ: speed > 0 ? 1 : 0, closeControl, sprint });
  return { sim, before };
};

test('close control keeps the dribble closer, limits pace, and overrides sprint', () => {
  const normal = new FootballSimulation({ difficulty: 'relaxed' });
  const close = new FootballSimulation({ difficulty: 'relaxed' });
  for (const sim of [normal, close]) {
    sim.start();
    sim.state.players.find(player => player.id === 'd1').x = 25;
  }
  simulate(normal, 2, { moveX: -1 });
  simulate(close, 2, { moveX: -1, closeControl: true, sprint: true });
  const speed = sim => Math.hypot(sim.controlled.vx, sim.controlled.vz);
  const gap = sim => Math.hypot(sim.controlled.x - sim.state.ball.x, sim.controlled.z - sim.state.ball.z);
  assert.ok(speed(normal) > 4.8);
  assert.ok(speed(close) > 2 && speed(close) < 2.5);
  assert.ok(gap(close) < gap(normal) - 0.2);
  assert.equal(close.state.ball.owner, close.state.controlledId);
  assert.equal(close.controlled.closeControl, true);
  assert.equal(close.controlled.sprinting, false);
  assert.equal(close.controlled.stamina, 1);
  close.reset();
  assert.equal(close.controlled.closeControl, false);
  assert.equal(close.controlled.sprinting, false);
  assert.equal(close.state.lastTouch, null);
});

test('receiving while sprinting leaves a heavier moving ball than a prepared reception', () => {
  const prepared = firstTouchAttempt();
  const sprinting = firstTouchAttempt({ speed: 7, sprint: true });
  const a = prepared.sim.state.lastTouch;
  const b = sprinting.sim.state.lastTouch;
  assert.equal(a.quality, 'clean');
  assert.equal(b.quality, 'heavy');
  assert.equal(b.controlMode, 'sprint');
  assert.ok(b.outgoingSpeed > a.outgoingSpeed * 1.5);
  assert.ok(Math.abs(a.incomingSpeed - b.incomingSpeed) < 1e-9);
  for (const { sim, before } of [prepared, sprinting]) {
    assert.equal(sim.state.ball.owner, 'a1');
    assert.equal(sim.controlled.action, 'receive');
    assert.equal(sim.controlled.actionTimer, 0.32);
    const travel = Math.hypot(sim.state.ball.x - before.x, sim.state.ball.z - before.z);
    assert.ok(travel > 0 && travel <= 10 / 120 + 0.005, 'first contact changes velocity without moving the ball to the foot');
  }
});

test('incoming speed and receiver orientation change the first-touch outcome', () => {
  const soft = firstTouchAttempt({ incoming: 7 }).sim.state.lastTouch;
  const firm = firstTouchAttempt({ incoming: 18 }).sim.state.lastTouch;
  const awkward = firstTouchAttempt({ incoming: 18, heading: Math.PI }).sim.state.lastTouch;
  assert.ok(firm.outgoingSpeed > soft.outgoingSpeed * 2);
  assert.ok(awkward.outgoingSpeed > firm.outgoingSpeed);
  assert.equal(firm.quality, 'clean');
  assert.equal(awkward.quality, 'heavy');
});

test('close control cushions the same awkward arrival without altering contact position', () => {
  const normal = firstTouchAttempt({ incoming: 18, heading: Math.PI }).sim;
  const close = firstTouchAttempt({ incoming: 18, heading: Math.PI, closeControl: true }).sim;
  assert.equal(normal.state.lastTouch.quality, 'heavy');
  assert.equal(close.state.lastTouch.quality, 'clean');
  assert.equal(close.state.lastTouch.controlMode, 'close');
  assert.ok(close.state.lastTouch.outgoingSpeed < normal.state.lastTouch.outgoingSpeed * 0.5);
  assert.deepEqual(
    [close.state.ball.x, close.state.ball.y, close.state.ball.z],
    [normal.state.ball.x, normal.state.ball.y, normal.state.ball.z],
  );
  const contactZ = normal.state.ball.z;
  simulate(normal, 0.1);
  simulate(close, 0.1, { closeControl: true });
  assert.ok(Math.abs(normal.state.ball.z - contactZ) > Math.abs(close.state.ball.z - contactZ), 'the retained momentum changes the subsequent trajectory');
});

test('holding close control prepares the automatic receiver and counts the pass once', () => {
  const sim = new FootballSimulation();
  sim.start();
  sim.step(1 / 60, { passPressed: true, closeControl: true });
  for (let frame = 0; frame < 150 && !sim.state.lastTouch; frame++) sim.step(1 / 60, { closeControl: true });
  assert.equal(sim.state.lastTouch?.playerId, 'a2');
  assert.equal(sim.state.lastTouch?.controlMode, 'close');
  assert.equal(sim.state.lastTouch?.quality, 'clean');
  assert.equal(sim.state.controlledId, 'a2');
  assert.equal(sim.state.stats.passes, 1);
  assert.equal(sim.state.stats.completedPasses, 1);
  simulate(sim, 0.5, { closeControl: true });
  assert.equal(sim.state.stats.completedPasses, 1);
  assert.equal(sim.state.ball.owner, 'a2');
  sim.reset();
  assert.equal(sim.state.lastTouch, null);
  assert.equal(sim.state.stats.completedPasses, 1);
});

test('gait phase and smoothed speed are recorded state and freeze when paused', () => {
  const sim = unobstructed();
  const initialPhase = sim.controlled.animationPhase;
  simulate(sim, 0.5, { moveX: -1 });
  assert.ok(sim.controlled.animationPhase > initialPhase);
  assert.ok(sim.controlled.animationSpeed > 3);
  sim.togglePause();
  const frozen = sim.controlled.animationPhase;
  const frozenMotion = structuredClone(sim.controlled.motion);
  const frozenContact = structuredClone(sim.controlled.contact);
  simulate(sim, 0.2, { moveX: 1 });
  assert.equal(sim.controlled.animationPhase, frozen);
  assert.deepEqual(sim.controlled.motion, frozenMotion);
  assert.deepEqual(sim.controlled.contact, frozenContact);
  sim.togglePause();
  injectedBall(sim, { x: 0, z: FIELD.goalZ + 0.25, vz: -20 });
  simulate(sim, 0.05);
  assert.equal(sim.state.result?.kind, 'goal');
  const resultPhase = sim.controlled.animationPhase;
  simulate(sim, 0.1);
  assert.ok(sim.controlled.animationPhase > resultPhase, 'the recorded stride continues while the player slows after the goal');
});

test('training records real pass, dribble and reception contact positions without teleporting the ball', () => {
  const sim = new FootballSimulation(); sim.start();
  const passer = sim.controlled;
  const before = { ...sim.state.ball };
  sim.step(1 / 120, { passPressed: true });
  assert.equal(passer.contact.kind, 'pass');
  assert.equal(passer.contact.x, before.x);
  assert.equal(passer.contact.z, before.z);
  assert.equal(passer.contact.y, before.y);
  assert.ok(passer.contact.age > 0 && passer.contact.age < 0.02);
  assert.ok(Math.hypot(sim.state.ball.x - passer.contact.x, sim.state.ball.z - passer.contact.z) > 0);
  assert.equal(sim.state.stats.passes, 1);
  for (let frame = 0; frame < 200 && !sim.state.lastTouch; frame++) sim.step(1 / 120, { closeControl: true });
  const receiver = sim.controlled;
  assert.equal(receiver.id, 'a2');
  assert.equal(receiver.contact.kind, 'receive');
  assert.equal(receiver.contact.x, sim.state.ball.x);
  assert.equal(receiver.contact.z, sim.state.ball.z);
  assert.ok([-1, 1].includes(receiver.contact.foot));
  const receivedId = receiver.contact.id;
  for (let frame = 0; frame < 30 && receiver.contact?.kind !== 'dribble'; frame++) sim.step(1 / 120, { closeControl: true, moveX: 1 });
  assert.equal(receiver.contact.kind, 'dribble');
  assert.ok(receiver.contact.id > receivedId);
  assert.equal(sim.state.stats.completedPasses, 1);
});

test('all training presets reset planted feet and contact state while keeping event identity monotonic', () => {
  const sim = new FootballSimulation(); sim.start();
  sim.step(1 / 120, { passPressed: true });
  let serial = sim.state.players[0].contactSerial;
  let epoch = sim.state.players[0].motion.epoch;
  for (const scenario of ['finishing', 'dribbling', 'combination']) {
    sim.reset({ scenario });
    assert.equal(sim.state.ball.owner, 'a1');
    assert.equal(sim.controlled.contact, null);
    assert.equal(sim.controlled.contactSerial, serial);
    assert.ok(sim.controlled.motion.epoch > epoch);
    for (const player of sim.state.players) for (const foot of Object.values(player.motion.feet)) {
      assert.equal(foot.y, 0);
      assert.equal(foot.plant, 1);
      assert.ok(Math.hypot(foot.x - player.x, foot.z - player.z) < 0.2);
    }
    epoch = sim.controlled.motion.epoch;
    sim.step(1 / 120, { passPressed: true });
    assert.ok(sim.state.players[0].contact.id > serial);
    serial = sim.state.players[0].contactSerial;
  }
});

test('an overhit owned ball cannot be passed or shot remotely and rejected actions are never queued', () => {
  for (const [input, stat, kind] of [
    [{ passPressed: true }, 'passes', 'pass'],
    [{ shootReleased: true }, 'shots', 'shot'],
  ]) {
    const sim = unobstructed(), baseline = unobstructed();
    for (const trial of [sim, baseline]) Object.assign(trial.state.ball, {
      owner: trial.controlled.id, x: trial.controlled.x, z: trial.controlled.z - 1.8,
      y: FIELD.ballRadius, vx: 0, vy: 0, vz: -1,
    });
    sim.step(1 / 120, input);
    baseline.step(1 / 120);
    assert.deepEqual(sim.state.ball, baseline.state.ball, 'the rejected strike adds no impulse or teleport');
    assert.deepEqual(sim.state.stats, baseline.state.stats);
    assert.equal(sim.controlled.contact, null);
    assert.equal(sim.controlled.action, baseline.controlled.action);
    assert.equal(sim.state.lastEvent.type, 'reach');

    Object.assign(sim.state.ball, { x: sim.controlled.x, z: sim.controlled.z - 1.2, vx: 0, vy: 0, vz: 0 });
    sim.step(1 / 120);
    assert.equal(sim.state.stats[stat], 0, 'bringing the ball within reach does not fire an old command');
    assert.equal(sim.controlled.contact, null);
    sim.step(1 / 120, input);
    assert.equal(sim.state.stats[stat], 1, 'a fresh command within reach releases immediately');
    assert.equal(sim.controlled.contact.kind, kind);
    assert.equal(sim.state.ball.owner, null);
  }
});
