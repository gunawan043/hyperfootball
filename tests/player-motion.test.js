import test from 'node:test';
import assert from 'node:assert/strict';
import { resetPlayerMotion, setMotionIntent, advancePlayerMotion, registerBallContact, applyBalanceImpulse, motionRecoveryScale } from '../src/player-motion.js';

const athlete = overrides => {
  const player = { id: 'p', number: 10, role: 'attacker', x: 0, z: 0, vx: 0, vz: 0, heading: 0, animationPhase: 0,
    action: 'idle', actionTimer: 0, closeControl: false, ...overrides };
  resetPlayerMotion(player);
  return player;
};

const advance = (player, dt, desiredX = player.vx, desiredZ = player.vz) => {
  setMotionIntent(player, desiredX, desiredZ);
  player.x += player.vx * dt;
  player.z += player.vz * dt;
  player.actionTimer = Math.max(0, player.actionTimer - dt);
  advancePlayerMotion(player, dt);
};

test('a planted boot keeps world position and yaw as the body moves and turns, then lifts for the next step', () => {
  const player = athlete({ vx: 0, vz: 5, heading: 0 });
  let plantedSamples = 0, liftedSamples = 0, landings = 0;
  for (let frame = 0; frame < 360; frame++) {
    const old = structuredClone(player.motion.feet);
    player.heading += 0.6 / 120;
    player.vx = Math.sin(player.heading) * 5;
    player.vz = Math.cos(player.heading) * 5;
    advance(player, 1 / 120);
    for (const side of ['left', 'right']) {
      const foot = player.motion.feet[side], previous = old[side];
      assert.ok([foot.x, foot.y, foot.z, foot.heading, foot.plant].every(Number.isFinite));
      assert.ok(Math.hypot(foot.x - player.x, foot.z - player.z) < 0.85, 'normal steps stay within a human-sized stride');
      if (foot.stance && previous.stance && foot.plantId === previous.plantId) {
        assert.equal(foot.x, previous.x);
        assert.equal(foot.z, previous.z);
        assert.equal(foot.heading, previous.heading);
        assert.equal(foot.y, 0);
        plantedSamples++;
      }
      if (foot.y > 0.04) liftedSamples++;
      if (foot.plantId !== previous.plantId) landings++;
    }
  }
  assert.ok(plantedSamples > 120);
  assert.ok(liftedSamples > 120);
  assert.ok(landings > 8);
});

test('acceleration and braking produce opposing weight shifts and curved motion leans into the turn', () => {
  const player = athlete();
  let maximumDrive = 0, maximumForwardLean = 0;
  for (let frame = 0; frame < 60; frame++) {
    player.vz += 0.1;
    advance(player, 1 / 120, 0, 6);
    maximumDrive = Math.max(maximumDrive, player.motion.drive);
    maximumForwardLean = Math.max(maximumForwardLean, player.motion.leanForward);
  }
  assert.ok(maximumDrive > 0.4 && maximumForwardLean > 0.12);
  let minimumBrakeLean = 0, maximumBrake = 0;
  for (let frame = 0; frame < 45; frame++) {
    player.vz *= Math.exp(-8 / 120);
    advance(player, 1 / 120, 0, 0);
    minimumBrakeLean = Math.min(minimumBrakeLean, player.motion.leanForward);
    maximumBrake = Math.max(maximumBrake, player.motion.brake);
  }
  assert.ok(minimumBrakeLean < -0.08 && maximumBrake > 0.3);

  const right = athlete({ vz: 4 }), left = athlete({ vz: 4 });
  for (let frame = 0; frame < 80; frame++) for (const [turning, sign] of [[right, 1], [left, -1]]) {
    turning.heading += sign * 1.5 / 120;
    turning.vx = Math.sin(turning.heading) * 4;
    turning.vz = Math.cos(turning.heading) * 4;
    advance(turning, 1 / 120);
  }
  assert.equal(right.motion.state, 'cut');
  assert.equal(left.motion.state, 'cut');
  assert.ok(right.motion.leanSide < -0.06 && left.motion.leanSide > 0.06);
  assert.ok(Math.abs(right.motion.leanSide + left.motion.leanSide) < 1e-10);
});

test('contact events retain real impact coordinates, choose the nearby foot and expire only in active simulation time', () => {
  const player = athlete();
  const ball = { x: -0.18, y: 0.11, z: 0.65, vx: 0, vy: 0, vz: 18 };
  const physicalBall = structuredClone(ball);
  const first = registerBallContact(player, ball, 'pass', { heading: 0.2, power: 0.6 });
  assert.equal(first.foot, -1);
  assert.deepEqual([first.x, first.y, first.z], [-0.18, 0.11, 0.65]);
  assert.equal(first.supportX, player.motion.feet.right.x);
  assert.equal(first.supportZ, player.motion.feet.right.z);
  assert.deepEqual(ball, physicalBall, 'visual contact recording cannot move the physical ball');
  advancePlayerMotion(player, 0.05);
  assert.equal(player.contact.age, 0.05);
  const paused = structuredClone(player);
  advancePlayerMotion(player, 0);
  advancePlayerMotion(player, NaN);
  assert.deepEqual(player, paused);
  const epoch = player.motion.epoch;
  resetPlayerMotion(player);
  assert.equal(player.contact, null);
  assert.ok(player.motion.epoch > epoch);
  const second = registerBallContact(player, { ...ball, x: 0.01 }, 'shot');
  assert.ok(second.id > first.id);
  assert.equal(second.foot, 1, 'centred ball uses the same right-foot choice as shot preparation');
  for (let i = 0; i < 50; i++) advancePlayerMotion(player, 1 / 120);
  assert.equal(player.contact, null);
});

test('a balance loss interrupts a touch, reduces acceleration briefly and cannot chain-stun every frame', () => {
  const player = athlete({ vx: 4, vz: 0 });
  registerBallContact(player, { x: 0.5, y: 0.11, z: 0 }, 'dribble');
  const speedBefore = Math.hypot(player.vx, player.vz);
  assert.equal(applyBalanceImpulse(player, -1, 0, 0.8), true);
  assert.equal(player.action, 'stumble');
  assert.equal(player.contact, null);
  assert.ok(Math.hypot(player.vx, player.vz) < speedBefore);
  assert.ok(motionRecoveryScale(player) < 0.65);
  assert.equal(applyBalanceImpulse(player, -1, 0, 0.8), false);
  for (let i = 0; i < 55; i++) advance(player, 1 / 120, 4, 0);
  assert.equal(player.motion.recovery, 0);
  assert.equal(motionRecoveryScale(player), 1);
  assert.ok(player.motion.balanceCooldown > 0, 'recovery ends before another strong collision may retrigger it');
});

test('a deliberate external reposition rebases feet and fresh contact support without retaining a remote old plant', () => {
  const player = athlete();
  const oldEpoch = player.motion.epoch;
  player.x = 12; player.z = -20;
  registerBallContact(player, { x: 12, y: 0.11, z: -19.4 }, 'receive');
  advancePlayerMotion(player, 1 / 120);
  assert.ok(player.motion.epoch > oldEpoch);
  assert.equal(player.contact.kind, 'receive');
  assert.ok(Math.hypot(player.contact.supportX - player.x, player.contact.supportZ - player.z) < 0.3);
  for (const foot of Object.values(player.motion.feet)) assert.ok(Math.hypot(foot.x - player.x, foot.z - player.z) < 0.3);
});
