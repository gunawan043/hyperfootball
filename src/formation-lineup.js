import { LINEUP_SLOTS } from './roster.js';

/**
 * Five-a-side bench and field-swap rules. This operates only on a pre-match
 * draft. It never changes the provider catalog or any running match snapshot.
 */
const isGoalkeeper = player => player?.positionGroup === 'goalkeeper'
  || player?.primaryPosition === 'GK' || player?.profile?.primaryPosition === 'GK';

export function eligibleForPosition(player, slot) {
  if (!player || !LINEUP_SLOTS.includes(slot)) return false;
  return slot === 'GK' ? isGoalkeeper(player) : !isGoalkeeper(player);
}

export function lineupChoices(club, lineup, slot) {
  const bench = [];
  const swaps = [];
  if (!LINEUP_SLOTS.includes(slot) || !Array.isArray(club?.players)) return { bench, swaps };
  const occupying = lineup?.[slot];
  const previous = club.players.find(player => player.id === occupying);
  for (const player of club.players) {
    if (player.id === occupying || !eligibleForPosition(player, slot)) continue;
    const currentSlot = LINEUP_SLOTS.find(code => code !== slot && lineup?.[code] === player.id) || null;
    // A swap must leave a valid player in both positions. A goalkeeper is
    // never silently moved outfield, and vice versa.
    if (currentSlot && !eligibleForPosition(previous, currentSlot)) continue;
    const candidate = {
      id: player.id,
      name: player.name,
      number: Number.isInteger(player.number) ? String(player.number) : '—',
      position: player.primaryPosition || player.positionGroup || '—',
      overall: Number.isFinite(player.profile?.overall) ? String(player.profile.overall) : '—',
      fromSlot: currentSlot,
    };
    if (currentSlot) swaps.push(candidate);
    else bench.push(candidate);
  }
  return { bench, swaps };
}

export function editLineupPosition(club, lineup, slot, playerId) {
  if (!LINEUP_SLOTS.includes(slot)) return { ok: false, reason: 'invalid-slot' };
  if (!Array.isArray(club?.players) || !lineup || typeof lineup !== 'object')
    return { ok: false, reason: 'missing-lineup' };
  const player = club.players.find(item => item.id === playerId);
  if (!player) return { ok: false, reason: 'unknown-player' };
  if (!eligibleForPosition(player, slot)) return { ok: false, reason: 'ineligible-player' };

  const current = lineup[slot] || null;
  const next = Object.fromEntries(LINEUP_SLOTS.map(code => [code, lineup[code] || null]));
  if (current === playerId) return { ok: true, action: 'unchanged', lineup: next };
  const fromSlot = LINEUP_SLOTS.find(code => code !== slot && lineup[code] === playerId) || null;
  if (fromSlot) {
    const displaced = club.players.find(item => item.id === current);
    if (!eligibleForPosition(displaced, fromSlot)) return { ok: false, reason: 'invalid-swap' };
    next[fromSlot] = current;
  }
  next[slot] = playerId;
  const used = LINEUP_SLOTS.map(code => next[code]).filter(Boolean);
  if (new Set(used).size !== used.length) return { ok: false, reason: 'duplicate-player' };
  return { ok: true, action: fromSlot ? 'swap' : 'substitution', lineup: next,
    fromSlot, displacedId: current };
}
