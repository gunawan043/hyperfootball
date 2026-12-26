/**
 * Stateless pass selection for outfield AI. Coordinates are metres in the x/z
 * plane, velocities are m/s, and times are seconds. No live roster, ratings,
 * clock or random generator is consulted; the caller supplies a match snapshot.
 *
 * Defaults mirror the nominal target and release speed in MatchSimulation._pass
 * at checkpoint 74963ab. Technique error and vertical ball motion are deliberately
 * outside this conservative, two-dimensional interception estimate.
 */
export const AI_PASS_KICK = Object.freeze({
  leadDivisor: 21, leadMin: 0.12, leadMax: 0.85, leadScale: 0.38,
  maxTargetX: 23, maxTargetZ: 34.5,
  speedBase: 10.4, speedScale: 0.57, minSpeed: 11, maxSpeed: 24,
  groundDrag: 0.43, rollingDeceleration: 0.46,
});

const MIN_PASS_DISTANCE = 2.2;
const MAX_PASS_DISTANCE = 35;
const MAX_FLIGHT_TIME = 4;
const SAMPLE_INTERVAL = 0.04;
const DEFAULT_SAFETY_MARGIN = 0.25;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const hasPosition = value => value && Number.isFinite(value.x) && Number.isFinite(value.z);
const validId = id => typeof id === 'string' && id.length > 0;
const optionalNumber = (value, fallback) => value === undefined ? fallback : value;
const velocity = value => ({ vx: optionalNumber(value.vx, 0), vz: optionalNumber(value.vz, 0) });
const hasVelocity = value => Number.isFinite(value.vx) && Number.isFinite(value.vz);
const lexical = (a, b) => a < b ? -1 : a > b ? 1 : 0;

function kickSettings(input) {
  if (input === undefined) return AI_PASS_KICK;
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const kick = { ...AI_PASS_KICK, ...input };
  if (!Object.keys(AI_PASS_KICK).every(key => Number.isFinite(kick[key]) && kick[key] >= 0)) return null;
  if (kick.leadDivisor <= 0 || kick.leadMax < kick.leadMin || kick.maxTargetX <= 0
    || kick.maxTargetZ <= 0 || kick.minSpeed <= 0 || kick.maxSpeed < kick.minSpeed) return null;
  return kick;
}

function project(ball, passer, receiver, kick) {
  if (!hasPosition(receiver) || !validId(receiver.id)) return null;
  const movement = velocity(receiver);
  if (!hasVelocity(movement)) return null;
  const passerDistance = distance(passer, receiver);
  const leadTime = clamp(passerDistance / kick.leadDivisor, kick.leadMin, kick.leadMax) * kick.leadScale;
  const target = {
    x: clamp(receiver.x + movement.vx * leadTime, -kick.maxTargetX, kick.maxTargetX),
    z: clamp(receiver.z + movement.vz * leadTime, -kick.maxTargetZ, kick.maxTargetZ),
  };
  const d = distance(ball, target);
  if (!Number.isFinite(passerDistance) || !Number.isFinite(leadTime) || !Number.isFinite(d) || d < 0.5) return null;
  const speed = clamp(kick.speedBase + d * kick.speedScale, kick.minSpeed, kick.maxSpeed);
  return { receiverId: receiver.id, target, leadTime, passerDistance, distance: d, speed };
}

/**
 * Return the nominal release geometry, or null for invalid/degenerate geometry.
 * This helper does not apply team membership or candidate-distance eligibility.
 * Only ball, passer and optional kick settings are needed on the snapshot.
 */
export function projectAiPass(snapshot, receiver) {
  if (!snapshot || !hasPosition(snapshot.ball) || !hasPosition(snapshot.passer)) return null;
  const kick = kickSettings(snapshot.kick);
  return kick ? project(snapshot.ball, snapshot.passer, receiver, kick) : null;
}

function opponentState(input) {
  if (!hasPosition(input)) return null;
  const opponent = {
    x: input.x, z: input.z, ...velocity(input),
    maxSpeed: optionalNumber(input.maxSpeed, 4.55),
    reactionTime: optionalNumber(input.reactionTime, 0.22),
    controlRadius: optionalNumber(input.controlRadius, 0.94),
  };
  if (!hasVelocity(opponent) || !['maxSpeed', 'reactionTime', 'controlRadius']
    .every(key => Number.isFinite(opponent[key]) && opponent[key] >= 0)) return null;
  return opponent;
}

/** Continuous rolling approximation: dv/dt = -drag * v - deceleration. */
function rollingDistance(speed, time, kick) {
  const drag = kick.groundDrag, deceleration = kick.rollingDeceleration;
  // Avoid cancellation for effectively zero drag; also support a constant-speed
  // calibration by explicitly setting both loss coefficients to zero.
  if (drag < 1e-8) {
    const t = deceleration > 0 ? Math.min(time, speed / deceleration) : time;
    return Math.max(0, speed * t - 0.5 * deceleration * t * t);
  }
  const stopTime = deceleration > 0 ? Math.log1p(drag * speed / deceleration) / drag : Infinity;
  const t = Math.min(time, stopTime);
  const decayDistance = -Math.expm1(-drag * t) / drag;
  return Math.max(0, speed * decayDistance + deceleration / drag * (decayDistance - t));
}

function flightTime(plan, kick) {
  const range = rollingDistance(plan.speed, MAX_FLIGHT_TIME, kick);
  if (!Number.isFinite(range) || range < plan.distance) return Infinity;
  let low = 0, high = MAX_FLIGHT_TIME;
  for (let iteration = 0; iteration < 32; iteration++) {
    const middle = (low + high) / 2;
    const travelled = rollingDistance(plan.speed, middle, kick);
    if (!Number.isFinite(travelled)) return Infinity;
    if (travelled < plan.distance) low = middle;
    else high = middle;
  }
  return high;
}

function interceptionMargin(ball, plan, travelTime, opponents, kick) {
  if (!Number.isFinite(travelTime)) return -Infinity;
  const steps = Math.max(1, Math.ceil(travelTime / SAMPLE_INTERVAL));
  const interval = travelTime / steps;
  const dx = plan.target.x - ball.x, dz = plan.target.z - ball.z;
  let margin = Infinity;
  for (const opponent of opponents) {
    let sampledMargin = Infinity;
    for (let step = 0; step <= steps; step++) {
      const t = step * interval;
      const fraction = step === steps ? 1 : Math.min(1, rollingDistance(plan.speed, t, kick) / plan.distance);
      // Maintain current momentum during the reaction window; afterward allow
      // pursuit in any direction. This favours safety over predicting AI intent.
      const committedTime = Math.min(t, opponent.reactionTime);
      const x = opponent.x + opponent.vx * committedTime;
      const z = opponent.z + opponent.vz * committedTime;
      const reach = opponent.controlRadius + opponent.maxSpeed * Math.max(0, t - opponent.reactionTime);
      const clearance = Math.hypot(ball.x + dx * fraction - x, ball.z + dz * fraction - z) - reach;
      sampledMargin = Math.min(sampledMargin, clearance);
    }
    // Bound clearance lost between neighbouring samples. A fast crossing cannot
    // become safe merely because it occurred between two sampled ball positions.
    const relativeSpeed = plan.speed + Math.max(Math.hypot(opponent.vx, opponent.vz), opponent.maxSpeed);
    margin = Math.min(margin, sampledMargin - relativeSpeed * interval / 2);
  }
  return margin;
}

/**
 * Snapshot contract:
 * - ball: {x,z}; passer: {id,x,z}; attackDirection: -1 or 1.
 * - candidates: teammate outfield slots {id,x,z,vx?,vz?,role?}.
 * - opponents: {x,z,vx?,vz?,maxSpeed?,reactionTime?,controlRadius?}.
 * - kick?: partial AI_PASS_KICK; safetyMargin?: metres, default 0.25.
 *
 * Missing velocities mean zero. Optional opponent defaults are 4.55 m/s,
 * 0.22 s and 0.94 m; adapters may supply physical values from the match snapshot.
 * Malformed scene/opponent/configuration data fails closed with []; malformed
 * candidates are skipped. Duplicate eligible receiver IDs fail closed as well.
 * The caller is responsible for team membership and the actual kick guards.
 *
 * Results are sorted by slot ID without modifying inputs. interceptionMargin is
 * clearance outside opponents' reachable areas: larger means safer, not a
 * success probability. No opponents yields Infinity; an unreachable pass yields
 * travelTime Infinity and margin -Infinity. Results are diagnostics, not replay
 * state. A candidate is safe only when its margin is greater than safetyMargin.
 */
export function evaluateAiPasses(snapshot) {
  if (!snapshot || !hasPosition(snapshot.ball) || !hasPosition(snapshot.passer)
    || !validId(snapshot.passer.id) || ![-1, 1].includes(snapshot.attackDirection)
    || !Array.isArray(snapshot.candidates) || !Array.isArray(snapshot.opponents)) return [];
  const kick = kickSettings(snapshot.kick);
  const safetyMargin = optionalNumber(snapshot.safetyMargin, DEFAULT_SAFETY_MARGIN);
  if (!kick || !Number.isFinite(safetyMargin) || safetyMargin < 0) return [];
  const opponents = [];
  for (const input of snapshot.opponents) {
    const opponent = opponentState(input);
    if (!opponent) return [];
    opponents.push(opponent);
  }

  const evaluations = [], ids = new Set();
  for (const receiver of snapshot.candidates) {
    if (!receiver || receiver.id === snapshot.passer.id || receiver.role === 'keeper') continue;
    const plan = project(snapshot.ball, snapshot.passer, receiver, kick);
    if (!plan || plan.passerDistance <= MIN_PASS_DISTANCE || plan.passerDistance >= MAX_PASS_DISTANCE) continue;
    if (ids.has(plan.receiverId)) return [];
    ids.add(plan.receiverId);
    const travelTime = flightTime(plan, kick);
    const margin = interceptionMargin(snapshot.ball, plan, travelTime, opponents, kick);
    const safe = margin > safetyMargin;
    // Rank only after the safety gate. Progress can never rescue an unsafe pass.
    const progress = (plan.target.z - snapshot.passer.z) * snapshot.attackDirection;
    const score = progress * 0.4 + Math.min(8, margin) * 0.85 - Math.abs(plan.distance - 13) * 0.27;
    evaluations.push({ ...plan, travelTime, interceptionMargin: margin, safe, score });
  }
  return evaluations.sort((a, b) => lexical(a.receiverId, b.receiverId));
}

/** Return a simulation-slot ID, or null so possession AI can keep carrying. */
export function chooseAiPass(snapshot) {
  let best = null;
  for (const candidate of evaluateAiPasses(snapshot)) {
    if (!candidate.safe) continue;
    if (!best || candidate.score > best.score
      || (candidate.score === best.score && lexical(candidate.receiverId, best.receiverId) < 0)) best = candidate;
  }
  return best?.receiverId ?? null;
}
