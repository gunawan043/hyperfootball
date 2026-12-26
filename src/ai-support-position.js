/** Deterministic lateral adjustment for non-ball-carrying attacking support. */
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * Preserve the formation's forward/depth target while choosing an open lateral
 * lane. Input entities are snapshots; no mutation or hidden timers are used.
 */
export function chooseSupportPosition({ player, target, opponents = [], teammates = [] }) {
  if (![player?.x, player?.z, target?.x, target?.z].every(Number.isFinite)) return null;
  const x0 = clamp(target.x, -20, 20);
  const z = clamp(target.z, -34, 34);
  const base = { x: x0, z };
  const valid = list => list.filter(p => Number.isFinite(p?.x) && Number.isFinite(p?.z));
  const threats = valid(opponents);
  const allies = valid(teammates).filter(p => p.id !== player.id);
  // No defenders near the lane means no unnecessary side-to-side wandering.
  if (threats.every(p => gap(base, p) >= 5) && allies.every(p => gap(base, p) >= 3)) return base;

  const offsets = [0, -4, 4, -8, 8];
  let best = base, bestScore = -Infinity;
  for (const offset of offsets) {
    const candidate = { x: clamp(x0 + offset, -20, 20), z };
    const nearestOpponent = threats.reduce((min, p) => Math.min(min, gap(candidate, p)), Infinity);
    const nearestAlly = allies.reduce((min, p) => Math.min(min, gap(candidate, p)), Infinity);
    // Formation preference breaks equal scores in favour of the original lane.
    const score = Math.min(nearestOpponent, 8) * 1.9 + Math.min(nearestAlly, 5) * 0.8
      - Math.abs(candidate.x - x0) * 0.3;
    if (score > bestScore + 1e-9) { bestScore = score; best = candidate; }
  }
  return best;
}
