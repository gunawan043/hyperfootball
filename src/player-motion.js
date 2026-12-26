/**
 * Recorded locomotion and real ball-contact events shared by both simulations.
 * This module knows no renderer. Foot coordinates are world-space boot-sole
 * centres; a planted foot keeps its position and yaw until it leaves the turf.
 */

const TAU = Math.PI * 2;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const lerp = (a, b, t) => a + (b - a) * t;
const angleDelta = (target, current) => Math.atan2(Math.sin(target - current), Math.cos(target - current));
const mixAngle = (a, b, t) => a + angleDelta(b, a) * t;
const smooth = value => value * value * (3 - 2 * value);
const DURATIONS = Object.freeze({ dribble: 0.20, receive: 0.32, pass: 0.28, shot: 0.38, tackle: 0.34, block: 0.18 });

function solePoint(player, sign, ahead = 0) {
  const heading = finite(player.heading);
  const speed = Math.hypot(finite(player.vx), finite(player.vz));
  const fx = Math.sin(heading), fz = Math.cos(heading);
  const dx = speed > 0.1 ? player.vx / speed : fx;
  const dz = speed > 0.1 ? player.vz / speed : fz;
  return {
    x: finite(player.x) + Math.cos(heading) * sign * 0.112 + fx * 0.064 + dx * ahead,
    y: 0,
    z: finite(player.z) - Math.sin(heading) * sign * 0.112 + fz * 0.064 + dz * ahead,
    heading,
  };
}

function makeFoot(player, sign, plantId = 0) {
  const point = solePoint(player, sign);
  return {
    ...point, plant: 1, stance: true, plantId,
    anchorX: point.x, anchorZ: point.z, anchorHeading: point.heading,
    fromX: point.x, fromZ: point.z, fromHeading: point.heading,
    lastCycle: -1,
  };
}

/** Rebase after kickoff/formation changes, never by moving the physical ball. */
export function resetPlayerMotion(player) {
  const previous = player.motion;
  player.motion = {
    epoch: finite(previous?.epoch) + 1,
    state: 'idle', speed: Math.hypot(finite(player.vx), finite(player.vz)),
    leanForward: 0, leanSide: 0, turnRate: 0, brake: 0, drive: 0,
    recovery: 0, recoveryDuration: 0, balanceCooldown: 0,
    impactForward: 0, impactSide: 0,
    intentX: 0, intentZ: 0,
    previousX: finite(player.x), previousZ: finite(player.z),
    previousVX: finite(player.vx), previousVZ: finite(player.vz), previousHeading: finite(player.heading),
    cycle: finite(player.animationPhase) / TAU,
    feet: {
      left: makeFoot(player, -1, finite(previous?.feet?.left?.plantId) + 1),
      right: makeFoot(player, 1, finite(previous?.feet?.right?.plantId) + 1),
    },
  };
  player.contactSerial = Math.max(0, Math.trunc(finite(player.contactSerial)));
  player.contact = null;
  return player.motion;
}

export function setMotionIntent(player, desiredX, desiredZ) {
  const motion = player.motion || resetPlayerMotion(player);
  motion.intentX = finite(desiredX);
  motion.intentZ = finite(desiredZ);
}

/** A short recovery changes acceleration capacity, not input ownership. */
export function motionRecoveryScale(player) {
  return 1 - 0.46 * clamp(finite(player.motion?.recovery) / 0.38, 0, 1);
}

/** Goalkeeper distributions use hands; outfield strikes require a nearby ball. */
export function isBallInStrikeReach(player, ball) {
  return player.role === 'keeper' || Math.hypot(finite(ball.x) - finite(player.x), finite(ball.z) - finite(player.z)) <= 1.25;
}

export function applyBalanceImpulse(player, worldX, worldZ, strength = 1) {
  if (player.role === 'keeper') return false;
  const motion = player.motion || resetPlayerMotion(player);
  if (motion.balanceCooldown > 0) return false;
  strength = clamp(finite(strength, 1), 0.15, 1);
  const distance = Math.hypot(worldX, worldZ);
  const nx = distance > 1e-7 ? worldX / distance : Math.sin(finite(player.heading));
  const nz = distance > 1e-7 ? worldZ / distance : Math.cos(finite(player.heading));
  const fx = Math.sin(finite(player.heading)), fz = Math.cos(finite(player.heading));
  const duration = 0.24 + strength * 0.18;
  motion.recovery = motion.recoveryDuration = duration;
  motion.balanceCooldown = duration + 0.42;
  motion.impactForward = clamp((nx * fx + nz * fz) * strength * 0.17, -0.17, 0.17);
  motion.impactSide = clamp(-(nx * fz - nz * fx) * strength * 0.21, -0.21, 0.21);
  player.vx *= 1 - strength * 0.18;
  player.vz *= 1 - strength * 0.18;
  player.action = 'stumble';
  player.actionTimer = duration;
  // A lost duel supersedes a previous touch pose. No delayed kick is queued.
  player.contact = null;
  return true;
}

/** Call only when ball velocity/ownership actually changes at this player. */
export function registerBallContact(player, ball, kind, options = {}) {
  const motion = player.motion || resetPlayerMotion(player);
  const heading = finite(player.heading);
  const lateral = (finite(ball.x) - finite(player.x)) * Math.cos(heading)
    - (finite(ball.z) - finite(player.z)) * Math.sin(heading);
  const foot = options.foot === -1 || options.foot === 1 ? options.foot : lateral < -0.025 ? -1 : 1;
  const support = motion.feet[foot === -1 ? 'right' : 'left'];
  player.contactSerial = Math.max(0, Math.trunc(finite(player.contactSerial))) + 1;
  player.contact = {
    id: player.contactSerial, kind, foot, age: 0,
    duration: Math.max(0.05, finite(options.duration, DURATIONS[kind] || 0.25)),
    x: finite(ball.x), y: Math.max(0, finite(ball.y, 0.11)), z: finite(ball.z),
    heading: finite(options.heading, heading), power: clamp(finite(options.power, 0.35), 0, 1),
    supportX: support.x, supportZ: support.z, supportHeading: support.heading,
  };
  return player.contact;
}

function advanceFoot(player, motion, side, sign, dt, cadence, stanceFraction) {
  const foot = motion.feet[side];
  const offset = sign < 0 ? 0 : 0.5;
  const cycle = motion.cycle + offset;
  const phase = ((cycle % 1) + 1) % 1;
  const desired = solePoint(player, sign);
  const speed = Math.hypot(player.vx, player.vz);

  if (speed < 0.1) {
    // Finish the last swing and settle once, then leave both soles planted.
    const drift = Math.hypot(foot.x - desired.x, foot.z - desired.z);
    const yaw = Math.abs(angleDelta(desired.heading, foot.heading));
    if (!foot.stance || drift > 0.27 || yaw > 0.45) {
      const t = 1 - Math.exp(-15 * dt);
      foot.x = lerp(foot.x, desired.x, t);
      foot.z = lerp(foot.z, desired.z, t);
      foot.y = lerp(foot.y, 0, t);
      foot.heading = mixAngle(foot.heading, desired.heading, t);
      foot.plant = clamp(1 - foot.y / 0.08, 0, 1);
      if (Math.hypot(foot.x - desired.x, foot.z - desired.z) < 0.02 && foot.y < 0.005) {
        foot.x = foot.anchorX = desired.x; foot.z = foot.anchorZ = desired.z;
        foot.y = 0; foot.heading = foot.anchorHeading = desired.heading;
        if (!foot.stance) foot.plantId += 1;
        foot.stance = true; foot.plant = 1;
      } else foot.stance = false;
    } else { foot.y = 0; foot.plant = 1; }
    return;
  }

  const inStance = phase < stanceFraction;
  const ahead = Math.min(0.44, speed * stanceFraction / Math.max(0.5, cadence) * 0.5);
  if (inStance) {
    if (!foot.stance || Math.floor(cycle) !== foot.lastCycle) {
      const landing = solePoint(player, sign, ahead);
      foot.anchorX = landing.x; foot.anchorZ = landing.z; foot.anchorHeading = landing.heading;
      foot.plantId += 1;
    }
    foot.x = foot.anchorX; foot.z = foot.anchorZ; foot.y = 0;
    foot.heading = foot.anchorHeading;
    foot.plant = 1; foot.stance = true;
  } else {
    if (foot.stance) {
      foot.fromX = foot.x; foot.fromZ = foot.z; foot.fromHeading = foot.heading;
    }
    const progress = clamp((phase - stanceFraction) / (1 - stanceFraction), 0, 1);
    const landing = solePoint(player, sign, ahead);
    const blend = smooth(progress);
    foot.x = lerp(foot.fromX, landing.x, blend);
    foot.z = lerp(foot.fromZ, landing.z, blend);
    foot.y = Math.sin(progress * Math.PI) * (player.closeControl ? 0.055 : 0.07 + Math.min(speed / 7.5, 1) * 0.09);
    foot.heading = mixAngle(foot.fromHeading, landing.heading, blend);
    foot.plant = 1 - Math.min(1, Math.sin(progress * Math.PI) * 3.3);
    foot.stance = false;
  }
  foot.lastCycle = Math.floor(cycle);
}

/** Once per fixed simulation substep, after movement, impulses and gait. */
export function advancePlayerMotion(player, dt) {
  if (!(Number.isFinite(dt) && dt > 0)) return;
  dt = Math.min(dt, 0.1);
  const motion = player.motion || resetPlayerMotion(player);
  const vx = finite(player.vx), vz = finite(player.vz), heading = finite(player.heading);
  const speed = Math.hypot(vx, vz);
  const displacement = Math.hypot(finite(player.x) - motion.previousX, finite(player.z) - motion.previousZ);
  if (displacement > 1.25) {
    // External setup/restart jumps rebase visual anchors, retaining real new
    // contact events that may already have occurred during this substep.
    motion.feet.left = makeFoot(player, -1, motion.feet.left.plantId + 1);
    motion.feet.right = makeFoot(player, 1, motion.feet.right.plantId + 1);
    motion.previousVX = vx; motion.previousVZ = vz; motion.previousHeading = heading;
    motion.epoch += 1;
    if (player.contact && player.contact.age <= dt + 1e-9) {
      const support = motion.feet[player.contact.foot === -1 ? 'right' : 'left'];
      player.contact.supportX = support.x;
      player.contact.supportZ = support.z;
      player.contact.supportHeading = support.heading;
    } else player.contact = null;
  }
  const ax = (vx - motion.previousVX) / dt, az = (vz - motion.previousVZ) / dt;
  const fx = Math.sin(heading), fz = Math.cos(heading);
  const forwardAcceleration = ax * fx + az * fz;
  const lateralAcceleration = ax * fz - az * fx;
  const turnRate = clamp(angleDelta(heading, motion.previousHeading) / dt, -9, 9);
  const desiredSpeed = Math.hypot(motion.intentX, motion.intentZ);
  const travelAcceleration = speed > 0.1 ? (ax * vx + az * vz) / speed : 0;
  const brakeTarget = desiredSpeed < speed * 0.78 || motion.intentX * vx + motion.intentZ * vz < 0
    ? clamp(-travelAcceleration / 18, 0, 1) : 0;
  const driveTarget = desiredSpeed > speed + 0.18 ? clamp(travelAcceleration / 20, 0, 1) : 0;
  const ease = 1 - Math.exp(-11 * dt);
  motion.speed = lerp(motion.speed, speed, ease);
  motion.turnRate = lerp(motion.turnRate, turnRate, ease);
  motion.brake = lerp(motion.brake, brakeTarget, ease);
  motion.drive = lerp(motion.drive, driveTarget, ease);
  motion.recovery = Math.max(0, motion.recovery - dt);
  motion.balanceCooldown = Math.max(0, motion.balanceCooldown - dt);
  const impact = motion.recoveryDuration > 0 ? motion.recovery / motion.recoveryDuration : 0;
  const forwardLean = clamp(forwardAcceleration * 0.014 + speed * 0.006, -0.20, 0.22) + motion.impactForward * impact;
  const sideLean = clamp(-lateralAcceleration * 0.012 - turnRate * speed * 0.007, -0.24, 0.24) + motion.impactSide * impact;
  motion.leanForward = lerp(motion.leanForward, clamp(forwardLean, -0.27, 0.30), ease);
  motion.leanSide = lerp(motion.leanSide, clamp(sideLean, -0.30, 0.30), ease);

  const activity = clamp(speed / 0.65, 0, 1);
  const cadence = (1.12 + speed * 0.18) * (player.closeControl ? 1.12 : 1);
  motion.cycle += dt * cadence * activity;
  const stanceFraction = 0.48 - clamp(speed / 7.5, 0, 1) * 0.18;
  advanceFoot(player, motion, 'left', -1, dt, cadence, stanceFraction);
  advanceFoot(player, motion, 'right', 1, dt, cadence, stanceFraction);

  if (player.contact) {
    player.contact.age = Math.min(player.contact.duration, player.contact.age + dt);
    if (player.contact.age >= player.contact.duration - 1e-9) player.contact = null;
  }
  motion.state = motion.recovery > 0 ? 'stumble'
    : player.action === 'tackle' && player.actionTimer > 0 ? 'tackle'
    : player.action === 'kick' && player.actionTimer > 0 ? 'strike'
    : player.action === 'receive' && player.actionTimer > 0 ? 'receive'
    : motion.brake > 0.20 && speed > 0.3 ? 'brake'
    : Math.abs(motion.turnRate) > 0.8 && speed > 0.65 ? 'cut'
    : motion.drive > 0.26 ? 'accelerate'
    : speed > 0.16 ? 'run' : 'idle';
  motion.previousX = finite(player.x); motion.previousZ = finite(player.z);
  motion.previousVX = vx; motion.previousVZ = vz; motion.previousHeading = heading;
}
