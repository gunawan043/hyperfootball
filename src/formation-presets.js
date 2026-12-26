/**
 * Original playable 5v5 shape presets. Every shape uses exactly the
 * simulator's established GK, CB, LM, RM and ST participant slots.
 * UI positions are percentages, kick-off positions are metres.
 * These are NOT 11-a-side formations.
 */
const preset = (id, name, subtitle, spots, kickoff) => Object.freeze({
  id, name, subtitle,
  spots: Object.freeze(spots.map(([slot, x, y, role]) => Object.freeze({ slot, x, y, role }))),
  kickoff: Object.freeze(Object.fromEntries(Object.entries(kickoff).map(([slot, pair]) => [slot, Object.freeze(pair)]))),
});

export const FORMATION_PRESETS = Object.freeze({
  diamond: preset('diamond', '1–2–1', 'Seimbang · 1 bek, 2 tengah, 1 depan', [
    ['ST', 50, 18, 'ST'], ['LM', 23, 43, 'LM'], ['RM', 77, 43, 'RM'],
    ['CB', 50, 66, 'CB'], ['GK', 50, 87, 'GK'],
  ], {
    GK: [0, -33.7], CB: [0, -18], LM: [-11, -6], RM: [11, -6], ST: [0, -8],
  }),
  shield: preset('shield', '2–1–1', 'Bertahan · 2 bek, 1 tengah, 1 depan', [
    ['ST', 50, 18, 'ST'], ['RM', 50, 44, 'CM'], ['LM', 73, 67, 'LB'],
    ['CB', 27, 67, 'CB'], ['GK', 50, 87, 'GK'],
  ], {
    GK: [0, -33.7], CB: [-8, -20], LM: [8, -20], RM: [0, -11], ST: [0, -7],
  }),
  spear: preset('spear', '1–1–2', 'Menyerang · 1 bek, 1 tengah, 2 depan', [
    ['ST', 33, 20, 'ST'], ['RM', 67, 20, 'RF'], ['LM', 50, 48, 'CM'],
    ['CB', 50, 70, 'CB'], ['GK', 50, 87, 'GK'],
  ], {
    GK: [0, -33.7], CB: [0, -21], LM: [0, -11], RM: [11, -5], ST: [-11, -5],
  }),
});

export const FORMATION_IDS = Object.freeze(Object.keys(FORMATION_PRESETS));

export function resolveFormation(id) {
  return FORMATION_PRESETS[id] || FORMATION_PRESETS.diamond;
}

export function isFormation(id) { return FORMATION_IDS.includes(id); }

/** Off-ball lane adjustments to keep a selected shape after kickoff.
 * Receiver, ball carrier and active pressing agents are handled separately.
 */
export function formationTarget(position, team, formation, target, attackDirection) {
  const id = resolveFormation(formation).id;
  const lateral = team === 'home' ? 1 : -1;
  const dir = attackDirection === -1 ? -1 : 1;
  if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.z)) return target;
  let { x, z } = target;
  if (id === 'shield') {
    if (position === 'CB') { x = -8 * lateral + x * .22; z -= dir * 4; }
    else if (position === 'LM') { x = 8 * lateral + x * .22; z -= dir * 7.2; }
    else if (position === 'RM') { x *= .35; z -= dir * 2; }
  }
  if (id === 'spear') {
    if (position === 'ST') x = -11 * lateral + x * .2;
    else if (position === 'RM') { x = 11 * lateral + x * .2; z += dir * 5; }
    else if (position === 'LM') { x *= .25; z -= dir * 1.5; }
    else if (position === 'CB') z -= dir * 3;
  }
  return { x: Math.max(-21, Math.min(21, x)), z: Math.max(-34, Math.min(34, z)) };
}
