import { resetPlayerMotion, setMotionIntent, advancePlayerMotion, registerBallContact, applyBalanceImpulse, motionRecoveryScale, isBallInStrikeReach } from './player-motion.js';
import { attribute } from './player-ratings.js';
import { attachPlayerProfile } from './player-profiles.js';

/**
 * A small, deterministic football training simulation.
 * Units are metres and seconds. This is a gameplay approximation, not a
 * biomechanical solver: player locomotion and timed touches steer a free ball.
 */

export const FIELD = Object.freeze({
  width: 68,
  length: 105,
  goalZ: -52.5,
  goalWidth: 7.32,
  goalHeight: 2.44,
  ballRadius: 0.11,
});

const STEP = 1 / 120;
const GRAVITY = 9.81;
const HALF_GOAL = FIELD.goalWidth / 2;
const POST_RADIUS = 0.06;
const TAU = Math.PI * 2;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const length = (x, z) => Math.hypot(x, z);
const difference = (a, b) => ((a - b + Math.PI * 3) % TAU) - Math.PI;
const distance = (a, b) => length(a.x - b.x, a.z - b.z);
const lerp = (a, b, t) => a + (b - a) * t;
// Individual abilities perturb the established physical tuning around 75.
// Overall is deliberately not used as a universal gameplay multiplier.
const ratingScale = (player, key, sensitivity) => clamp(1 + (attribute(player, key) - 75) * sensitivity, 0.65, 1.35);
const techniqueError = (player, key, sequence, spread) =>
  Math.sin((player.number + 1) * 1.19 + (sequence + 1) * 2.399963) * ((99 - attribute(player, key)) / 99) ** 2 * spread;

const LEVELS = Object.freeze({
  relaxed: { defenderSpeed: 2.65, pressureDelay: 0.65, tackleDelay: 0.4, keeperSpeed: 3.0, reaction: 0.37, diveReach: 0.83 },
  balanced: { defenderSpeed: 3.5, pressureDelay: 0.4, tackleDelay: 0.28, keeperSpeed: 3.6, reaction: 0.28, diveReach: 1.02 },
  intense: { defenderSpeed: 4.5, pressureDelay: 0.22, tackleDelay: 0.19, keeperSpeed: 4.3, reaction: 0.19, diveReach: 1.16 },
});

const SCENARIOS = Object.freeze({
  combination: [[-7, -25], [9, -32], [0, -38], [0, -50.8]],
  finishing: [[-7.5, -36], [9, -39], [2, -43], [-0.3, -50.8]],
  dribbling: [[-10, -22], [12, -31], [-7, -35], [-0.4, -50.8]],
});

const newStats = () => ({ attempts: 0, goals: 0, shots: 0, passes: 0, completedPasses: 0, saves: 0, streak: 0, bestStreak: 0 });

function makePlayer(id, role, team, number, name, position) {
  return attachPlayerProfile({
    id, role, team, number, name,
    x: position[0], z: position[1], vx: 0, vz: 0,
    heading: role === 'attacker' ? Math.PI : 0,
    stamina: 1, action: 'idle', actionTimer: 0, diveDirection: 0,
    closeControl: false, sprinting: false,
    animationPhase: number * 0.25, animationSpeed: 0,
  });
}

export class FootballSimulation {
  constructor({ difficulty = 'balanced', scenario = 'combination' } = {}) {
    this._started = false;
    this._eventSeq = 0;
    this._accumulator = 0;
    this.state = {
      phase: 'ready', elapsed: 0, attemptTime: 0,
      players: [], ball: {}, controlledId: 'a1', charge: 0,
      stats: newStats(), lastEvent: { id: 0, type: 'ready', text: 'Siap membangun serangan.' },
      result: null, lastTouch: null,
      difficulty: LEVELS[difficulty] ? difficulty : 'balanced',
      scenario: SCENARIOS[scenario] ? scenario : 'combination',
    };
    this.reset({ clearStats: true });
  }

  get controlled() {
    return this.state.players.find(player => player.id === this.state.controlledId);
  }

  start() {
    if (this.state.phase === 'paused') {
      this.togglePause();
      return;
    }
    if (this.state.phase !== 'ready') return;
    this._started = true;
    this.state.phase = 'playing';
    this.state.stats.attempts = Math.max(1, this.state.stats.attempts);
    this._event('start', 'Cari ruang, kombinasikan umpan, lalu selesaikan.');
  }

  togglePause() {
    if (this.state.phase === 'paused') {
      this.state.phase = this._resumePhase || 'playing';
      this._resumePhase = null;
      return;
    }
    if (this.state.phase === 'playing' || this.state.phase === 'result') {
      this._resumePhase = this.state.phase;
      this.state.phase = 'paused';
      this.state.charge = 0;
      this._pendingEdges = {};
    }
  }

  setDifficulty(difficulty) {
    if (!LEVELS[difficulty]) return false;
    this.state.difficulty = difficulty;
    return true;
  }

  setScenario(scenario) {
    if (!SCENARIOS[scenario]) return false;
    this.reset({ scenario });
    return true;
  }

  reset({ clearStats = false, scenario } = {}) {
    const state = this.state;
    const previousPlayers = new Map(state.players.map(player => [player.id, player]));
    if (SCENARIOS[scenario]) state.scenario = scenario;
    if (clearStats) {
      state.stats = newStats();
      state.elapsed = 0;
    }
    const positions = SCENARIOS[state.scenario];
    state.players = [
      makePlayer('a1', 'attacker', 'home', 10, 'ARDI', positions[0]),
      makePlayer('a2', 'attacker', 'home', 7, 'RAKA', positions[1]),
      makePlayer('d1', 'defender', 'away', 4, 'D. PUTRA', positions[2]),
      makePlayer('k1', 'keeper', 'away', 1, 'KIPER', positions[3]),
    ];
    for (const player of state.players) {
      const previous = previousPlayers.get(player.id);
      player.contactSerial = previous?.contactSerial || 0;
      if (previous?.motion) player.motion = {
        epoch: previous.motion.epoch,
        feet: {
          left: { plantId: previous.motion.feet?.left?.plantId },
          right: { plantId: previous.motion.feet?.right?.plantId },
        },
      };
      resetPlayerMotion(player);
    }
    const first = state.players[0];
    state.ball = {
      x: first.x, y: FIELD.ballRadius, z: first.z - 0.72,
      vx: 0, vy: 0, vz: 0, radius: FIELD.ballRadius,
      owner: first.id, lastTouched: first.id,
    };
    state.controlledId = 'a1';
    state.charge = 0;
    state.result = null;
    state.lastTouch = null;
    state.attemptTime = 0;
    state.phase = this._started ? 'playing' : 'ready';
    if (this._started) state.stats.attempts += 1;
    this._accumulator = 0;
    this._pendingEdges = {};
    this._touchClock = 0;
    this._kickLock = 0;
    this._kickInfo = null;
    this._shotAge = 0;
    this._resultCountdown = 0;
    this._pressureTime = 0;
    this._tackleTime = 0;
    this._idleBallTime = 0;
    this._resumePhase = null;
    this._defenderTarget = { x: positions[2][0], z: positions[2][1] };
    this._event(this._started ? 'reset' : 'ready', this._started ? 'Percobaan baru. Bangun peluangmu.' : 'Siap membangun serangan.');
  }

  /** Edge actions are buffered even if a very small render delta has no substep. */
  step(dt, input = {}) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    if (this.state.phase === 'paused' || this.state.phase === 'ready') return;
    const normalized = {
      moveX: clamp(finite(input.moveX), -1, 1),
      moveZ: clamp(finite(input.moveZ), -1, 1),
      sprint: Boolean(input.sprint),
      closeControl: Boolean(input.closeControl),
      shootHeld: Boolean(input.shootHeld),
      aimX: Number.isFinite(input.aimX) ? clamp(input.aimX, -1, 1) : undefined,
    };
    for (const key of ['passPressed', 'switchPressed', 'shootReleased']) {
      this._pendingEdges[key] ||= Boolean(input[key]);
    }
    this._accumulator += Math.min(dt, 0.1);
    while (this._accumulator + 1e-10 >= STEP) {
      this._accumulator -= STEP;
      this._substep(STEP, { ...normalized, ...this._pendingEdges });
      this._pendingEdges = {};
    }
    this._accumulator = Math.max(0, this._accumulator);
  }

  _event(type, text) {
    this.state.lastEvent = { id: ++this._eventSeq, type, text };
  }

  _finish(kind, title, subtitle) {
    if (this.state.phase !== 'playing') return;
    this.state.phase = 'result';
    this.state.result = { kind, title, subtitle };
    this.state.charge = 0;
    this._resultCountdown = 2.8;
    if (kind !== 'goal') this.state.stats.streak = 0;
    this._event(kind, title);
  }

  _substep(dt, input) {
    const state = this.state;
    for (const player of state.players) {
      player.closeControl = false;
      player.sprinting = false;
      player.actionTimer = Math.max(0, player.actionTimer - dt);
      if (player.actionTimer === 0) {
        player.action = length(player.vx, player.vz) > 0.25 ? 'run' : 'idle';
        player.diveDirection = 0;
      }
    }

    if (state.phase === 'result') {
      for (const player of state.players) {
        const factor = Math.exp(-8 * dt);
        player.vx *= factor;
        player.vz *= factor;
        player.x += player.vx * dt;
        player.z += player.vz * dt;
      }
      this._advanceAnimation(dt);
      this._integrateBall(dt, false);
      if (state.result?.kind !== 'goal') {
        // Keep a missed ball near the training ground during the short result
        // presentation rather than letting the camera follow it indefinitely.
        const settle = Math.exp(-1.9 * dt);
        state.ball.vx *= settle;
        state.ball.vz *= settle;
      }
      this._resultCountdown -= dt;
      if (this._resultCountdown <= 0) this.reset();
      return;
    }

    state.elapsed += dt;
    state.attemptTime += dt;
    this._kickLock = Math.max(0, this._kickLock - dt);
    this._touchClock = Math.max(0, this._touchClock - dt);
    if (this._kickInfo?.type === 'shot') this._shotAge += dt;

    if (input.switchPressed) {
      state.controlledId = state.controlledId === 'a1' ? 'a2' : 'a1';
      state.charge = 0;
      this._event('switch', `${this.controlled.name} dalam kendalimu.`);
    }

    const controlled = this.controlled;
    const moveLength = length(input.moveX, input.moveZ);
    const moveScale = moveLength > 1 ? 1 / moveLength : 1;
    const charging = input.shootHeld && state.ball.owner === controlled.id;
    const closeControl = Boolean(input.closeControl);
    const sprinting = input.sprint && controlled.stamina > 0.08 && !charging && !closeControl;
    controlled.closeControl = closeControl;
    controlled.sprinting = sprinting && moveLength > 0.1;
    const maxSpeed = (closeControl ? 2.35 : sprinting ? 7.35 : 4.95) * (charging ? 0.68 : 1);
    const desiredX = input.moveX * moveScale * maxSpeed;
    const desiredZ = input.moveZ * moveScale * maxSpeed;
    this._movePlayer(controlled, desiredX, desiredZ, dt, closeControl ? 7.4 : sprinting ? 4.7 : 6.6);
    controlled.stamina = clamp(controlled.stamina + (sprinting && moveLength > 0.1
      ? -0.095 / ratingScale(controlled, 'stamina', 0.006)
      : 0.065 * ratingScale(controlled, 'stamina', 0.004)) * dt, 0, 1);

    this._updateSupport(dt, input);
    this._updateDefender(dt);
    this._updateKeeper(dt);
    this._resolvePlayerContacts();

    if (charging) state.charge = clamp(state.charge + dt / 0.9, 0, 1);
    else if (state.ball.owner !== controlled.id) state.charge = 0;
    if (input.passPressed) this._pass();
    if (input.shootReleased) {
      this._shoot(input.aimX);
      state.charge = 0;
    } else if (!input.shootHeld && state.charge > 0) {
      // Losing browser focus cancels a charged shot instead of firing it later.
      state.charge = 0;
    }

    this._touchBall(dt, sprinting);
    this._integrateBall(dt, true);
    if (state.phase !== 'playing') { this._advanceAnimation(dt); return; }
    this._claimBall();
    this._checkDefenderPossession(dt);

    if (!state.ball.owner && length(state.ball.vx, state.ball.vz) < 0.12) {
      this._idleBallTime += dt;
      if (this._idleBallTime > 12) this._finish('restart', 'Bola berhenti', 'Percobaan berikutnya segera dimulai.');
    } else this._idleBallTime = 0;
    this._advanceAnimation(dt);
  }

  /** Store gait state in the simulation so replay scrubbing preserves the pose. */
  _advanceAnimation(dt) {
    for (const player of this.state.players) {
      const speed = length(player.vx, player.vz);
      player.animationSpeed += (speed - player.animationSpeed) * (1 - Math.exp(-12 * dt));
      const activity = clamp(player.animationSpeed / 0.8, 0, 1);
      player.animationPhase += dt * (2.5 + player.animationSpeed * 1.5) * activity;
      advancePlayerMotion(player, dt);
    }
  }

  _movePlayer(player, desiredX, desiredZ, dt, responsiveness = 5.7) {
    const pace = ratingScale(player, 'sprintSpeed', 0.0025);
    desiredX *= pace; desiredZ *= pace;
    setMotionIntent(player, desiredX, desiredZ);
    const recoveryScale = motionRecoveryScale(player);
    desiredX *= recoveryScale; desiredZ *= recoveryScale;
    const speed = length(player.vx, player.vz);
    const desiredSpeed = length(desiredX, desiredZ);
    // Braking and turning keep inertia; changing direction is not a velocity snap.
    const reverse = player.vx * desiredX + player.vz * desiredZ < -0.5;
    const agility = ratingScale(player, 'agility', 0.004);
    const acceleration = ratingScale(player, 'acceleration', 0.0055);
    const factor = 1 - Math.exp(-(desiredSpeed < 0.05 ? 7.8 * agility : responsiveness * acceleration * (reverse ? 0.72 * agility : 1)) * dt);
    player.vx = lerp(player.vx, desiredX, factor);
    player.vz = lerp(player.vz, desiredZ, factor);
    player.x += player.vx * dt;
    player.z += player.vz * dt;
    if (desiredSpeed > 0.15) {
      const target = Math.atan2(desiredX, desiredZ);
      const turnLimit = (5.4 - Math.min(speed, 7.5) * 0.26) * agility * dt;
      const turn = clamp(difference(target, player.heading), -turnLimit, turnLimit);
      player.heading += turn;
    }
    const xBoundary = FIELD.width / 2 - 0.35;
    if (Math.abs(player.x) > xBoundary) {
      player.x = clamp(player.x, -xBoundary, xBoundary);
      player.vx *= 0.2;
    }
    const minZ = FIELD.goalZ + (player.role === 'keeper' ? 0.3 : 0.45);
    if (player.z < minZ || player.z > -0.4) {
      player.z = clamp(player.z, minZ, -0.4);
      player.vz *= 0.2;
    }
  }

  _updateSupport(dt, input) {
    const state = this.state;
    const controlled = this.controlled;
    const support = state.players.find(player => player.role === 'attacker' && player.id !== controlled.id);
    const ball = state.ball;
    const receivingPass = this._kickInfo?.type === 'pass' && this._kickInfo.to === support.id && !ball.owner;
    // Hold close control while the pass travels to ask the automatic receiver
    // to slow and cushion it. Manual player switching uses the same input.
    support.closeControl = receivingPass && Boolean(input.closeControl);
    let targetX, targetZ;
    if (receivingPass) {
      // Receiver meets the moving ball, then takes control after a first touch.
      const chaseTime = clamp(distance(support, ball) / 19, 0.04, 0.45);
      targetX = ball.x + ball.vx * chaseTime;
      targetZ = ball.z + ball.vz * chaseTime;
    } else if (ball.owner === support.id) {
      targetX = support.x;
      targetZ = support.z;
    } else if (!ball.owner && this._kickInfo?.type !== 'shot' && distance(support, ball) < distance(controlled, ball) - 1) {
      targetX = ball.x;
      targetZ = ball.z;
    } else {
      const side = controlled.x < 0 ? 1 : -1;
      targetX = clamp(controlled.x * 0.25 + side * 10.5, -23, 23);
      targetZ = clamp(controlled.z - 6.0, FIELD.goalZ + 8.5, -16);
    }
    const dx = targetX - support.x;
    const dz = targetZ - support.z;
    const d = length(dx, dz);
    const speed = Math.min(support.closeControl ? 2.35 : 4.55, Math.max(0, d - 0.3) * 2.4);
    this._movePlayer(support, d > 0.01 ? dx / d * speed : 0, d > 0.01 ? dz / d * speed : 0, dt);
    support.stamina = Math.min(1, support.stamina + dt * 0.05 * ratingScale(support, 'stamina', 0.004));
  }

  _updateDefender(dt) {
    const state = this.state;
    const defender = state.players.find(player => player.role === 'defender');
    const ball = state.ball;
    const level = LEVELS[state.difficulty];
    this._pressureTime += dt;
    if (this._pressureTime >= level.pressureDelay / ratingScale(defender, 'defensiveAwareness', 0.004)) {
      this._pressureTime = 0;
      const owner = state.players.find(player => player.id === ball.owner);
      const dx = ball.x - defender.x;
      const dz = ball.z - defender.z;
      const close = length(dx, dz) < 5.5;
      const anticipation = (owner ? 0.35 : 0.1) * ratingScale(defender, 'defensiveAwareness', 0.004);
      this._defenderTarget = {
        x: clamp(ball.x + (owner?.vx || ball.vx) * anticipation, -29, 29),
        z: clamp(ball.z + (owner?.vz || ball.vz) * anticipation - (close ? 0.2 : 2.2), FIELD.goalZ + 5, -8),
      };
    }
    const dx = this._defenderTarget.x - defender.x;
    const dz = this._defenderTarget.z - defender.z;
    const d = length(dx, dz);
    const speed = Math.min(level.defenderSpeed, Math.max(0, d - 0.3) * 2.3);
    this._movePlayer(defender, d > 0.01 ? dx / d * speed : 0, d > 0.01 ? dz / d * speed : 0, dt, 4.7);
    if (d < 0.5) defender.heading += difference(Math.atan2(ball.x - defender.x, ball.z - defender.z), defender.heading) * (1 - Math.exp(-7 * dt));
  }

  _updateKeeper(dt) {
    const state = this.state;
    const keeper = state.players.find(player => player.role === 'keeper');
    const ball = state.ball;
    const level = LEVELS[state.difficulty];
    const keeperZ = FIELD.goalZ + 1.15;
    let targetX = clamp(ball.x * 0.11, -1.35, 1.35);
    const incoming = !ball.owner && ball.vz < -2 && ball.z > FIELD.goalZ - 0.1;
    let timeToKeeper = Infinity;
    if (incoming) {
      timeToKeeper = (keeperZ - ball.z) / ball.vz;
      if (this._shotAge >= level.reaction / ratingScale(keeper, 'gkReflexes', 0.009) || this._kickInfo?.type !== 'shot') {
        targetX = clamp(ball.x + ball.vx * Math.max(0, timeToKeeper), -3.15, 3.15);
        if (timeToKeeper < 0.36 && timeToKeeper > 0 && Math.abs(targetX - keeper.x) > 0.65 && keeper.action !== 'dive') {
          keeper.action = 'dive';
          keeper.actionTimer = 0.85;
          keeper.diveDirection = Math.sign(targetX - keeper.x) || 1;
        }
      } else targetX = keeper.x;
    }
    const dx = targetX - keeper.x;
    const keeperSpeed = level.keeperSpeed * ratingScale(keeper, 'gkPositioning', 0.0025);
    let vx = clamp(dx * 5.2, -keeperSpeed, keeperSpeed);
    if (keeper.action === 'dive') {
      vx = keeper.actionTimer > 0.40 ? keeper.diveDirection * keeperSpeed * 1.35 : 0;
    }
    this._movePlayer(keeper, vx, clamp((keeperZ - keeper.z) * 4, -1.5, 1.5), dt, 10);
    keeper.x = clamp(keeper.x, -3.85, 3.85);
    keeper.heading = Math.atan2(ball.x - keeper.x, ball.z - keeper.z);
  }

  _resolvePlayerContacts() {
    const players = this.state.players;
    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) {
        const a = players[i], b = players[j];
        const dx = b.x - a.x, dz = b.z - a.z;
        const d = length(dx, dz);
        const min = (a.role === 'keeper' || b.role === 'keeper') ? 0.57 : 0.62;
        if (d >= min) continue;
        const nx = d > 0.0001 ? dx / d : 1;
        const nz = d > 0.0001 ? dz / d : 0;
        const separation = (min - d) * 0.5;
        a.x -= nx * separation; a.z -= nz * separation;
        b.x += nx * separation; b.z += nz * separation;
        const relative = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        if (relative < 0) {
          a.vx += relative * nx * 0.30; a.vz += relative * nz * 0.30;
          b.vx -= relative * nx * 0.30; b.vz -= relative * nz * 0.30;
          if (relative < -1.7 && a.team !== b.team && a.role !== 'keeper' && b.role !== 'keeper') {
            const strength = clamp(-relative / 7, 0.2, 0.65);
            applyBalanceImpulse(a, -nx, -nz, strength / ratingScale(a, 'balance', 0.004));
            applyBalanceImpulse(b, nx, nz, strength / ratingScale(b, 'balance', 0.004));
          }
        }
      }
    }
  }

  _pass() {
    const state = this.state;
    const from = this.controlled;
    if (state.ball.owner !== from.id || this._kickLock > 0 || state.ball.y > 0.7 || from.motion?.recovery > 0.1) return;
    if (!isBallInStrikeReach(from, state.ball)) {
      this._event('reach', 'Bola terlalu jauh. Dekati bola sebelum menendang.');
      return;
    }
    const to = state.players.find(player => player.role === 'attacker' && player.id !== from.id);
    const lead = clamp(distance(from, to) / 23, 0.15, 0.8) * 0.45;
    const targetX = to.x + to.vx * lead;
    const targetZ = to.z + to.vz * lead;
    const dx = targetX - state.ball.x, dz = targetZ - state.ball.z;
    const d = length(dx, dz);
    if (d < 0.5) return;
    const speed = clamp(9 + d * 0.62, 10, 23);
    const passing = d > 20 ? 'longPassing' : 'shortPassing';
    const angle = Math.atan2(dx, dz) + techniqueError(from, passing, state.stats.passes, 0.045);
    this._kick(Math.sin(angle) * speed, 0.35, Math.cos(angle) * speed, from, 'pass', clamp(speed / 30, 0, 1));
    this._kickInfo = { type: 'pass', from: from.id, to: to.id };
    state.stats.passes += 1;
    state.charge = 0;
    this._event('pass', `Umpan menuju ${to.name}.`);
  }

  _shoot(aimX) {
    const state = this.state;
    const player = this.controlled;
    if (state.ball.owner !== player.id || this._kickLock > 0 || state.ball.y > 0.8 || player.motion?.recovery > 0.1) return;
    if (!isBallInStrikeReach(player, state.ball)) {
      this._event('reach', 'Bola terlalu jauh. Dekati bola sebelum menendang.');
      return;
    }
    const power = Math.max(0.12, state.charge);
    let targetX = Math.abs(finite(aimX)) > 0.12 ? aimX * 3.12 : (player.x <= 0 ? 2.35 : -2.35);
    const desiredHeading = Math.atan2(targetX - state.ball.x, FIELD.goalZ - state.ball.z);
    // Body orientation and lateral momentum produce a small, readable aim cost.
    targetX += (Math.sin(difference(player.heading, desiredHeading)) * 0.42 + player.vx * 0.045)
      / ratingScale(player, 'finishing', 0.006);
    const dx = targetX - state.ball.x;
    const dz = FIELD.goalZ - 0.3 - state.ball.z;
    const d = Math.max(1, length(dx, dz));
    const speed = (23.5 + power * 14.5) * ratingScale(player, 'shotPower', 0.0025);
    const flightTime = d / speed;
    const targetHeight = 0.35 + power * 0.95;
    const vy = clamp((targetHeight - state.ball.y + 0.5 * GRAVITY * flightTime * flightTime) / flightTime, 1.25, 10.2);
    const angle = Math.atan2(dx, dz) + techniqueError(player, 'finishing', state.stats.shots, 0.04);
    this._kick(Math.sin(angle) * speed, vy, Math.cos(angle) * speed, player, 'shot', power);
    this._kickInfo = { type: 'shot', from: player.id };
    this._shotAge = 0;
    state.stats.shots += 1;
    this._event('shot', power > 0.72 ? 'Tembakan bertenaga!' : 'Tembakan dilepas.');
  }

  _kick(vx, vy, vz, player, kind = 'shot', power = 0.5) {
    const ball = this.state.ball;
    ball.owner = null;
    ball.lastTouched = player.id;
    ball.vx = vx; ball.vy = vy; ball.vz = vz;
    player.action = 'kick';
    player.actionTimer = 0.38;
    player.kickHeading = Math.atan2(vx, vz);
    registerBallContact(player, ball, kind, { heading: player.kickHeading, power });
    this._kickLock = 0.29;
    this._touchClock = 0.21;
  }

  _touchBall(dt, sprinting) {
    const ball = this.state.ball;
    if (!ball.owner) return;
    const owner = this.state.players.find(player => player.id === ball.owner);
    if (!owner || owner.role !== 'attacker') return;
    if (distance(owner, ball) > 2.35 || ball.y > 1.1) {
      ball.owner = null;
      return;
    }
    if (this._touchClock > 0 || this._kickLock > 0 || owner.motion?.recovery > 0.1) return;
    if (distance(owner, ball) > 1.12) return;
    const speed = length(owner.vx, owner.vz);
    const moving = speed > 0.25;
    const closeControl = owner.closeControl;
    const ownerSprinting = sprinting && owner.id === this.state.controlledId;
    const fx = moving ? owner.vx / speed : Math.sin(owner.heading);
    const fz = moving ? owner.vz / speed : Math.cos(owner.heading);
    const touchScale = 1 / ratingScale(owner, 'dribbling', 0.003);
    const lead = (closeControl ? (moving ? 0.43 : 0.47) : moving ? (ownerSprinting ? 1.04 : 0.77) : 0.66) * touchScale;
    const targetX = owner.x + fx * lead;
    const targetZ = owner.z + fz * lead;
    const controlGain = closeControl ? 7.8 : moving ? 5.4 : 6.5;
    const beforeVX = ball.vx, beforeVZ = ball.vz;
    ball.vx = owner.vx + (targetX - ball.x) * controlGain;
    ball.vz = owner.vz + (targetZ - ball.z) * controlGain;
    const ballSpeed = length(ball.vx, ball.vz);
    const speedLimit = closeControl ? 6.2 : 11;
    if (ballSpeed > speedLimit) { ball.vx *= speedLimit / ballSpeed; ball.vz *= speedLimit / ballSpeed; }
    if (moving && ball.y < 0.15) ball.vy = closeControl ? 0.08 : speed > 5.3 ? 0.38 : 0.17;
    ball.lastTouched = owner.id;
    if (length(ball.vx - beforeVX, ball.vz - beforeVZ) > 0.15) registerBallContact(owner, ball, 'dribble', {
      heading: Math.atan2(fx, fz), power: clamp(speed / 9, 0.12, 0.85),
    });
    this._touchClock = (closeControl ? 0.095 : moving ? (ownerSprinting ? 0.24 : 0.17) : 0.10) * touchScale;
  }

  _claimBall() {
    const state = this.state;
    const ball = state.ball;
    if (ball.owner || this._kickLock > 0 || ball.y > 0.77) return;
    if (this._kickInfo?.type === 'shot' && length(ball.vx, ball.vz) > 12) return;
    const attackers = state.players.filter(player => player.role === 'attacker').sort((a, b) => distance(a, ball) - distance(b, ball));
    for (const player of attackers) {
      if (player.motion?.recovery > 0.12) continue;
      const contactDistance = distance(player, ball);
      if (contactDistance > 0.93) continue;
      const incomingSpeed = length(ball.vx, ball.vz);
      const playerSpeed = length(player.vx, player.vz);
      const relativeX = ball.vx - player.vx;
      const relativeZ = ball.vz - player.vz;
      const relativeSpeed = length(relativeX, relativeZ);
      const forwardX = Math.sin(player.heading), forwardZ = Math.cos(player.heading);
      const facing = contactDistance > 0.001
        ? clamp(((ball.x - player.x) * forwardX + (ball.z - player.z) * forwardZ) / contactDistance, -1, 1)
        : 1;
      const awkwardAngle = (1 - facing) * 0.5;
      const closeControl = player.closeControl;
      // This is a deterministic gameplay model of cushioning, not a detailed
      // foot/contact solver. Fast relative arrivals, awkward body orientation,
      // and sprinting leave more momentum in the ball and delay the next touch.
      const difficulty = clamp(
        clamp((relativeSpeed - 5) / 19, 0, 1) * 0.48
        + clamp(playerSpeed / 7.35, 0, 1) * 0.14
        + awkwardAngle * 0.18
        + (player.sprinting ? 0.26 : 0)
        - (closeControl ? 0.34 : 0)
        + (80 - attribute(player, 'ballControl')) / 220,
        0, 1,
      );
      const retention = closeControl ? lerp(0.045, 0.20, difficulty) : lerp(0.095, 0.39, difficulty);
      const push = (playerSpeed > 0.25 ? 0.18 + difficulty * 0.85 : 0.1) * (closeControl ? 0.6 : 1);
      const carryX = playerSpeed > 0.25 ? player.vx / playerSpeed : forwardX;
      const carryZ = playerSpeed > 0.25 ? player.vz / playerSpeed : forwardZ;
      ball.owner = player.id;
      ball.lastTouched = player.id;
      ball.vx = player.vx * (closeControl ? 0.88 : 0.98) + relativeX * retention + carryX * push;
      ball.vz = player.vz * (closeControl ? 0.88 : 0.98) + relativeZ * retention + carryZ * push;
      ball.vy = Math.max(0, ball.vy * lerp(0.08, 0.35, difficulty));
      this._touchClock = closeControl ? lerp(0.055, 0.13, difficulty) : lerp(0.075, 0.27, difficulty);
      player.action = 'receive';
      player.actionTimer = 0.32;
      player.receiveSide = ((ball.x - player.x) * forwardZ - (ball.z - player.z) * forwardX) < 0 ? -1 : 1;
      registerBallContact(player, ball, 'receive', { foot: player.receiveSide, heading: Math.atan2(carryX, carryZ), power: difficulty });
      const quality = difficulty >= 0.5 || (!closeControl && playerSpeed > 5.8) ? 'heavy' : 'clean';
      state.lastTouch = {
        playerId: player.id, quality, incomingSpeed,
        outgoingSpeed: length(ball.vx, ball.vz), time: state.elapsed,
        controlMode: closeControl ? 'close' : player.sprinting ? 'sprint' : 'normal',
      };
      if (this._kickInfo?.type === 'pass' && this._kickInfo.to === player.id) {
        state.stats.completedPasses += 1;
        state.controlledId = player.id;
      }
      this._event('receive', quality === 'heavy'
        ? `Sentuhan ${player.name} memanjang. Kurangi kecepatan untuk mengontrol bola.`
        : `Sentuhan ${player.name} terkontrol. Lanjutkan serangan.`);
      this._kickInfo = null;
      break;
    }
  }

  _checkDefenderPossession(dt) {
    const state = this.state;
    const defender = state.players.find(player => player.role === 'defender');
    const ball = state.ball;
    if (ball.y > 0.72 || this._kickLock > 0.18) { this._tackleTime = 0; return; }
    const d = distance(defender, ball);
    const speed = length(ball.vx, ball.vz);
    if (!ball.owner && d < 0.58 * ratingScale(defender, 'defensiveAwareness', 0.002) && speed < 27) {
      ball.vx *= -0.22; ball.vz = Math.abs(ball.vz) * 0.2 + 2.5;
      ball.lastTouched = defender.id;
      registerBallContact(defender, ball, 'block', { heading: Math.atan2(ball.vx, ball.vz), power: clamp(speed / 27, 0, 1) });
      defender.action = 'tackle'; defender.actionTimer = 0.34;
      this._finish('intercept', this._kickInfo?.type === 'pass' ? 'Umpan dipotong' : 'Serangan dipotong', 'Coba ciptakan sudut umpan yang lebih terbuka.');
      return;
    }
    if (ball.owner && d < 0.80 * ratingScale(defender, 'tackling', 0.002)) {
      this._tackleTime += dt;
      if (this._tackleTime >= LEVELS[state.difficulty].tackleDelay / ratingScale(defender, 'tackling', 0.005)) {
        const previousOwner = state.players.find(player => player.id === ball.owner);
        ball.owner = null;
        ball.vx = defender.vx * 0.4; ball.vz = 2.4;
        ball.lastTouched = defender.id;
        registerBallContact(defender, ball, 'tackle', { heading: Math.atan2(ball.vx, ball.vz), power: 0.6 });
        defender.action = 'tackle'; defender.actionTimer = 0.34;
        if (previousOwner) applyBalanceImpulse(previousOwner, previousOwner.x - defender.x, previousOwner.z - defender.z, 0.65 / ratingScale(previousOwner, 'strength', 0.004));
        this._finish('tackle', 'Bola direbut', 'Gunakan perubahan arah atau lepaskan umpan lebih awal.');
      }
    } else this._tackleTime = Math.max(0, this._tackleTime - dt * 2);
  }

  _integrateBall(dt, canScore) {
    const state = this.state;
    const ball = state.ball;
    const old = { x: ball.x, y: ball.y, z: ball.z };
    ball.vy -= GRAVITY * dt;
    const grounded = ball.y <= FIELD.ballRadius + 0.012 && ball.vy <= 0;
    const drag = Math.exp(-(grounded ? 0.43 : 0.055) * dt);
    ball.vx *= drag; ball.vz *= drag;
    if (grounded) {
      const speed = length(ball.vx, ball.vz);
      const next = Math.max(0, speed - 0.46 * dt);
      if (speed > 0) { ball.vx *= next / speed; ball.vz *= next / speed; }
    }
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    ball.z += ball.vz * dt;
    if (ball.y < FIELD.ballRadius) {
      ball.y = FIELD.ballRadius;
      ball.vy = Math.abs(ball.vy) > 1.0 ? -ball.vy * 0.52 : 0;
    }

    this._collideGoalFrame(old, dt);

    if (canScore && this._keeperContact(old)) return;

    const fullCrossing = old.z + FIELD.ballRadius > FIELD.goalZ && ball.z + FIELD.ballRadius <= FIELD.goalZ;
    if (canScore && fullCrossing) {
      const fraction = clamp((FIELD.goalZ - FIELD.ballRadius - old.z) / (ball.z - old.z), 0, 1);
      const crossX = lerp(old.x, ball.x, fraction);
      const crossY = lerp(old.y, ball.y, fraction);
      if (Math.abs(crossX) + FIELD.ballRadius < HALF_GOAL && crossY + FIELD.ballRadius < FIELD.goalHeight) {
        ball.owner = null;
        state.stats.goals += 1;
        state.stats.streak += 1;
        state.stats.bestStreak = Math.max(state.stats.bestStreak, state.stats.streak);
        this._finish('goal', 'GOL!', state.stats.completedPasses > 0 ? 'Pergerakan, kombinasi, penyelesaian.' : 'Penempatan bola yang tepat.');
      } else {
        this._finish('miss', crossY > FIELD.goalHeight ? 'Di atas mistar' : 'Tembakan melebar', 'Atur posisi tubuh dan arah tembakan berikutnya.');
      }
    }

    if (state.result?.kind === 'goal' && ball.z < FIELD.goalZ) {
      const back = FIELD.goalZ - 2.25 + FIELD.ballRadius;
      if (ball.z < back) { ball.z = back; ball.vz = Math.abs(ball.vz) * 0.15; ball.vx *= 0.6; }
      if (Math.abs(ball.x) > HALF_GOAL - FIELD.ballRadius) {
        ball.x = clamp(ball.x, -HALF_GOAL + FIELD.ballRadius, HALF_GOAL - FIELD.ballRadius);
        ball.vx *= -0.18;
      }
      if (ball.y > FIELD.goalHeight - FIELD.ballRadius) {
        ball.y = FIELD.goalHeight - FIELD.ballRadius;
        ball.vy = -Math.abs(ball.vy) * 0.2;
      }
    }

    if (canScore && state.phase === 'playing' && (Math.abs(ball.x) - FIELD.ballRadius > FIELD.width / 2 || ball.z - FIELD.ballRadius > 0.5)) {
      ball.owner = null;
      this._finish('out', 'Bola keluar', 'Percobaan baru dimulai dari posisi latihan.');
    }
  }

  /** Swept circle tests prevent fast shots from tunnelling through the frame. */
  _collideGoalFrame(old, dt) {
    const ball = this.state.ball;
    const radius = FIELD.ballRadius + POST_RADIUS;
    const dx = ball.x - old.x, dy = ball.y - old.y, dz = ball.z - old.z;
    let hit = null;
    const sweep = (u, v, du, dv, accept, axis) => {
      const a = du * du + dv * dv;
      if (a < 1e-12) return;
      const b = 2 * (u * du + v * dv);
      const c = u * u + v * v - radius * radius;
      const discriminant = b * b - 4 * a * c;
      if (discriminant < 0) return;
      const t = (-b - Math.sqrt(discriminant)) / (2 * a);
      if (t < 0 || t > 1 || (hit && hit.t <= t) || !accept(t)) return;
      const nx = (u + du * t) / radius;
      const nz = (v + dv * t) / radius;
      hit = axis === 'post' ? { t, nx, ny: 0, nz } : { t, nx: 0, ny: nx, nz };
    };
    for (const postX of [-HALF_GOAL, HALF_GOAL]) {
      sweep(old.x - postX, old.z - FIELD.goalZ, dx, dz,
        t => old.y + dy * t <= FIELD.goalHeight + radius, 'post');
    }
    sweep(old.y - FIELD.goalHeight, old.z - FIELD.goalZ, dy, dz,
      t => Math.abs(old.x + dx * t) <= HALF_GOAL + POST_RADIUS, 'bar');
    if (!hit) return;
    const dot = ball.vx * hit.nx + ball.vy * hit.ny + ball.vz * hit.nz;
    if (dot >= 0) return;
    ball.vx -= 1.72 * dot * hit.nx;
    ball.vy -= 1.72 * dot * hit.ny;
    ball.vz -= 1.72 * dot * hit.nz;
    const remain = (1 - hit.t) * dt;
    ball.x = old.x + dx * hit.t + hit.nx * 0.003 + ball.vx * remain;
    ball.y = Math.max(FIELD.ballRadius, old.y + dy * hit.t + hit.ny * 0.003 + ball.vy * remain);
    ball.z = old.z + dz * hit.t + hit.nz * 0.003 + ball.vz * remain;
    ball.owner = null;
    this._kickLock = Math.max(this._kickLock, 0.1);
    this._event('post', hit.ny ? 'Membentur mistar!' : 'Membentur tiang!');
  }

  _keeperContact(old) {
    const state = this.state;
    const ball = state.ball;
    const keeper = state.players.find(player => player.role === 'keeper');
    if (ball.owner === keeper.id || ball.z < FIELD.goalZ || ball.z > keeper.z + 2.2) return false;
    const dx = ball.x - old.x, dz = ball.z - old.z;
    const segmentLength = dx * dx + dz * dz;
    const t = segmentLength > 1e-8 ? clamp(((keeper.x - old.x) * dx + (keeper.z - old.z) * dz) / segmentLength, 0, 1) : 1;
    const nearestX = old.x + dx * t, nearestZ = old.z + dz * t;
    const nearestY = lerp(old.y, ball.y, t);
    const diving = keeper.action === 'dive';
    const reach = (diving ? LEVELS[state.difficulty].diveReach : 0.64) * ratingScale(keeper, diving ? 'gkDiving' : 'gkPositioning', 0.003);
    const height = (diving ? 1.88 : 2.15) * ratingScale(keeper, 'gkDiving', 0.001);
    if (length(nearestX - keeper.x, nearestZ - keeper.z) > reach || nearestY > height || nearestY < 0) return false;
    if (this._kickInfo?.type === 'shot') state.stats.saves += 1;
    ball.owner = null;
    ball.lastTouched = keeper.id;
    ball.vx = (ball.x - keeper.x) * 4;
    ball.vz = Math.abs(ball.vz) * 0.22 + 2.8;
    ball.vy = 2.3;
    if (!diving) {
      keeper.action = 'dive'; keeper.actionTimer = 0.85;
      keeper.diveDirection = Math.sign(ball.x - keeper.x) || 1;
    }
    this._finish('save', 'Diselamatkan kiper', 'Buka sudut tembak atau cari rekan di posisi lebih baik.');
    return true;
  }
}
