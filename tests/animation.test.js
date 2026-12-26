import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { createFootballer } from '../src/footballer.js';
import { resetPlayerMotion, registerBallContact, applyBalanceImpulse } from '../src/player-motion.js';
import { MatchSimulation } from '../src/match-simulation.js';

// Jersey construction needs a canvas, but these regressions concern the rig's
// world transforms and snapshot isolation. They deliberately do not claim GPU
// or visual validation.
const originalDocument = Object.getOwnPropertyDescriptor(global, 'document');
before(() => {
  Object.defineProperty(global, 'document', {
    configurable: true,
    value: {
      createElement(type) {
        assert.equal(type, 'canvas');
        const context = {
          clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
          closePath() {}, stroke() {}, fillText() {},
        };
        return { width: 0, height: 0, getContext: () => context };
      },
    },
  });
});
after(() => {
  if (originalDocument) Object.defineProperty(global, 'document', originalDocument);
  else delete global.document;
});

const frame = (overrides = {}) => ({
  x: -4, z: -37, vx: 0.6, vz: -2.1, heading: 2.9,
  action: 'receive', actionTimer: 0.19, closeControl: true,
  animationSpeed: 2.2, animationPhase: 16.6,
  ...overrides,
});

function worldPose(actor) {
  actor.group.updateMatrixWorld(true);
  const values = [];
  actor.group.traverse(object => values.push(...object.matrixWorld.elements));
  assert.ok(values.every(Number.isFinite), 'every world transform must remain finite');
  return values;
}

function athlete(t, options) {
  const actor = createFootballer(options);
  t.after(() => actor.dispose());
  return actor;
}

function recordedFrame(overrides = {}) {
  const player = frame({ x: 0, z: 0, vx: 0, vz: 0, heading: 0, role: 'attacker',
    action: 'idle', actionTimer: 0, animationSpeed: 0, closeControl: false,
    animationPhase: 0, ...overrides });
  resetPlayerMotion(player);
  return player;
}

function landmark(actor, name) {
  actor.group.updateMatrixWorld(true);
  const object = actor.group.getObjectByName(name);
  assert.ok(object, `landmark ${name} exists`);
  return object.getWorldPosition(new Vector3());
}

function assertSoleAt(actor, side, target, tolerance = 0.006) {
  const actual = landmark(actor, `${side}-sole`);
  assert.ok(actual.distanceTo(new Vector3(target.x, target.y || 0, target.z)) < tolerance,
    `${side} sole stays at the recorded target: ${actual.toArray()}`);
}

function freezeTree(value) {
  for (const child of Object.values(value)) if (child && typeof child === 'object') freezeTree(child);
  return Object.freeze(value);
}

test('a recorded animation snapshot restores the identical world pose after a replay rewind', t => {
  const actor = athlete(t, { number: 10 });
  const recorded = frame();
  actor.update(recorded, 1 / 60, 8.4);
  const expected = worldPose(actor);

  actor.update(frame({
    x: 14, action: 'kick', actionTimer: 0.11, kickHeading: -2.5,
    closeControl: false, animationSpeed: 7.1, animationPhase: 284,
  }), 0.06, 44);
  actor.update(recorded, 0, 8.4);
  assert.deepEqual(worldPose(actor), expected);
});

test('posing never mutates recorded state and receive/kick transforms do not leak into later frames', t => {
  const actor = athlete(t, { number: 10 });
  const fresh = athlete(t, { number: 10 });
  const receiving = Object.freeze(frame({ receiveSide: -1 }));
  const original = { ...receiving };
  actor.update(receiving, 1 / 60, 8.4);
  actor.update(frame({ action: 'kick', actionTimer: 0.12, kickHeading: -2.8 }), 1 / 60, 9);
  assert.deepEqual(receiving, original);

  const running = Object.freeze(frame({
    action: 'run', actionTimer: 0, closeControl: false,
    animationSpeed: 4.1, animationPhase: 22.8,
  }));
  actor.update(running, 0, 10.8);
  fresh.update(running, 0, 10.8);
  assert.deepEqual(worldPose(actor), worldPose(fresh));
  assert.equal(actor.group.position.x, running.x);
  assert.equal(actor.group.position.z, running.z);
});

test('receiving, kicking and keeper diving remain finite while paused or seeking in either direction', t => {
  const outfield = athlete(t, { number: 7 });
  const keeper = athlete(t, { number: 1, isKeeper: true });
  const actions = [
    { action: 'idle', duration: 0 },
    { action: 'run', duration: 0 },
    { action: 'receive', duration: 0.32 },
    { action: 'kick', duration: 0.38 },
    { action: 'dive', duration: 0.85 },
  ];
  for (let index = 0; index < 120; index++) {
    const { action, duration } = actions[index % actions.length];
    const sample = Object.freeze(frame({
      action, actionTimer: duration * ((index % 20) / 20),
      animationSpeed: (index % 70) / 10, animationPhase: index * 0.17,
      closeControl: index % 3 === 0, diveDirection: index % 2 ? 1 : -1,
      receiveSide: index % 2 ? -1 : 1, kickHeading: index % 2 ? -3.1 : 3.1,
    }));
    const time = index % 2 ? 30 - index * 0.03 : index * 0.02;
    const dt = index % 2 ? 0 : 1 / 60;
    outfield.update(sample, dt, time);
    keeper.update(sample, dt, time);
    worldPose(outfield);
    worldPose(keeper);
  }
});

test('recorded planted soles stay on the same turf points while the body translates and turns', t => {
  const actor = athlete(t, { number: 10 });
  const player = recordedFrame();
  const left = { ...player.motion.feet.left }, right = { ...player.motion.feet.right };
  actor.update(player, 0, 0);
  assertSoleAt(actor, 'left', left);
  assertSoleAt(actor, 'right', right);
  // Both support points belong to the same recorded plant; only the pelvis
  // and heading advance. A sinusoidal-only leg cycle would slide these feet.
  Object.assign(player, { x: 0.11, z: 0.08, heading: 0.2, vx: 1.4, vz: 1.7, animationSpeed: 2.2, animationPhase: 0.6 });
  Object.assign(player.motion, { leanForward: 0.13, leanSide: -0.11, turnRate: 1.7, state: 'cut' });
  actor.update(freezeTree(player), 1 / 60, 0.2);
  assertSoleAt(actor, 'left', left);
  assertSoleAt(actor, 'right', right);
  for (const side of ['left', 'right']) {
    const hip = landmark(actor, `${side}-hip`), knee = landmark(actor, `${side}-knee`), ankle = landmark(actor, `${side}-ankle`);
    assert.ok(Math.abs(hip.distanceTo(knee) - 0.43) < 1e-8);
    assert.ok(Math.abs(knee.distanceTo(ankle) - 0.43) < 1e-8);
  }
});

test('the selected boot meets the near ball surface at the recorded strike while the other foot supports it', t => {
  for (const sign of [-1, 1]) {
    const actor = athlete(t, { number: 10 });
    const player = recordedFrame({ action: 'kick', actionTimer: 0.38, shotPreparation: 0.7, shotPreparationFoot: sign });
    const ball = { x: sign * 0.12, y: 0.11, z: 0.65, vx: 0, vy: 2, vz: 30 };
    const originalBall = { ...ball };
    registerBallContact(player, ball, 'shot', { heading: 0, power: 0.55 });
    const expected = structuredClone(player);
    actor.update(freezeTree(player), 0, 0);
    const side = sign < 0 ? 'left' : 'right', support = sign < 0 ? 'right' : 'left';
    const toe = landmark(actor, `${side}-toe`);
    const nearSurface = new Vector3(ball.x, ball.y, ball.z - 0.11);
    assert.ok(toe.distanceTo(nearSurface) < 0.015, `${side} toe reaches the contact surface`);
    assertSoleAt(actor, support, { x: player.contact.supportX, z: player.contact.supportZ });
    assert.deepEqual(player, expected, 'posing cannot rewrite recorded contact or foot anchors');
    assert.deepEqual(ball, originalBall, 'boot placement never teleports or modifies the physical ball');
  }
});

test('shot preparation draws back the requested boot without moving the grounded support foot', t => {
  const actor = athlete(t, { number: 7 });
  for (const sign of [-1, 1]) {
    const player = recordedFrame({ shotPreparation: 1, shotPreparationFoot: sign });
    const side = sign < 0 ? 'left' : 'right', support = sign < 0 ? 'right' : 'left';
    actor.update(player, 0, 0);
    const foot = landmark(actor, `${side}-sole`);
    assert.ok(foot.z < player.motion.feet[side].z - 0.15, 'striking foot is drawn behind the stance');
    assert.ok(foot.y > 0.1, 'backswing lifts the striking boot');
    assertSoleAt(actor, support, player.motion.feet[support]);
  }
});

test('charging after a real match dribble retains the backswing while settling touches continue', t => {
  const sim = new MatchSimulation();
  sim.start();
  // Approach the ball first, then release movement and hold the shot button.
  // The ball is still physically settling, so real dribble contacts coexist
  // with the preparation pose; this is not an injected contact-only fixture.
  for (let frame = 0; frame < 30; frame++) sim.step(1 / 60, { moveZ: -1 });
  for (let frame = 0; frame < 36; frame++) sim.step(1 / 60, { shootHeld: true });
  const player = sim.controlled, ball = sim.state.ball;
  assert.equal(ball.owner, player.id);
  assert.equal(player.contact?.kind, 'dribble');
  assert.ok(sim.state.charge > 0.6);
  assert.ok(Math.hypot(player.vx, player.vz) < 0.1, 'the athlete has come to a near standstill');
  const lateral = (ball.x - player.x) * Math.cos(player.heading) - (ball.z - player.z) * Math.sin(player.heading);
  const preparationFoot = lateral < -0.025 ? -1 : 1;
  const side = preparationFoot < 0 ? 'left' : 'right', support = preparationFoot < 0 ? 'right' : 'left';
  const actor = athlete(t, { number: player.number, name: player.name, team: player.team });
  const original = structuredClone(sim.state);
  actor.update({ ...player, shotPreparation: sim.state.charge, shotPreparationFoot: preparationFoot }, 0, sim.state.elapsed);
  const foot = landmark(actor, `${side}-sole`), resting = player.motion.feet[side];
  const drawBack = (foot.x - resting.x) * Math.sin(player.heading) + (foot.z - resting.z) * Math.cos(player.heading);
  assert.ok(drawBack < -0.18, 'routine dribble contacts must not pull the charging boot back in front of the body');
  assert.ok(foot.y > 0.1, 'the backswing remains lifted');
  assertSoleAt(actor, support, { ...player.motion.feet[support], y: 0 });
  assert.deepEqual(sim.state, original, 'preparation priority never rewrites actual contacts or physics');
});

test('recorded contact, recovery and planted-foot poses restore exactly across rewind and action changes', t => {
  const actor = athlete(t, { number: 10 });
  const fresh = athlete(t, { number: 10 });
  const samples = [];
  for (const kind of ['dribble', 'receive', 'pass', 'shot', 'tackle', 'block']) {
    const player = recordedFrame({ action: kind === 'receive' ? 'receive' : kind === 'tackle' ? 'tackle' : 'kick', actionTimer: 0.24 });
    registerBallContact(player, { x: -0.12, y: 0.11, z: 0.62 }, kind, { heading: -0.1, power: 0.65 });
    player.contact.age = player.contact.duration * 0.28;
    player.motion.leanForward = 0.07;
    samples.push(freezeTree(player));
  }
  const stumble = recordedFrame({ vx: 2, vz: 3, animationSpeed: 3.6 });
  applyBalanceImpulse(stumble, 1, -0.4, 0.85);
  stumble.motion.leanSide = -0.16;
  samples.push(freezeTree(stumble));
  for (let index = 0; index < samples.length; index++) {
    const sample = samples[index];
    actor.update(sample, 1 / 60, 5);
    const expected = worldPose(actor);
    actor.update(samples[(index + 3) % samples.length], 0.07, 18);
    actor.update(sample, 0, 5);
    fresh.update(sample, 0.06, 5);
    assert.deepEqual(worldPose(actor), expected, 'rewind restores the same contacts and recovery pose');
    assert.deepEqual(worldPose(actor), worldPose(fresh), 'a recorded pose has no dependency on render history');
  }
});

test('unreachable contacts and missing optional motion data stay finite without stretching the leg bones', t => {
  const actor = athlete(t, { number: 4 });
  const cases = [
    { x: 3.5, y: 0.11, z: -1.5 },
    { x: 0.4, y: 2.3, z: 0.4 },
    { x: 0, y: 0.11, z: 0.1 },
  ];
  for (const ball of cases) {
    const player = recordedFrame({ action: 'kick', actionTimer: 0.38 });
    registerBallContact(player, ball, 'shot');
    delete player.motion.feet.left.heading;
    delete player.motion.feet.right.heading;
    actor.update(player, 0, 0);
    worldPose(actor);
    for (const side of ['left', 'right']) {
      const hip = landmark(actor, `${side}-hip`), knee = landmark(actor, `${side}-knee`), ankle = landmark(actor, `${side}-ankle`);
      assert.ok(Math.abs(hip.distanceTo(knee) - 0.43) < 1e-8);
      assert.ok(Math.abs(knee.distanceTo(ankle) - 0.43) < 1e-8);
    }
  }
});
