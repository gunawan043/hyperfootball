import {
  RATING_MODEL_VERSION, ATTRIBUTE_KEYS, OUTFIELD_ATTRIBUTE_KEYS, GOALKEEPER_ATTRIBUTE_KEYS,
  normalizePosition, sanitizeAttributes, calculateSummaries, calculateOverall, requiredAttributes,
} from './player-ratings.js';

const freezeTree = object => {
  for (const value of Object.values(object)) if (value && typeof value === 'object') freezeTree(value);
  return Object.freeze(object);
};
const confidenceValue = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
const stars = value => Number.isInteger(value) && value >= 1 && value <= 5 ? value : null;

/** Plain data only: safely copied by replay snapshots and future career saves. */
export function createPlayerProfile(definition = {}) {
  const primary = normalizePosition(definition.primaryPosition ?? definition.roles?.primary);
  const alternates = definition.alternatePositions ?? definition.roles?.alternate ?? [];
  const alternate = [...new Set((Array.isArray(alternates) ? alternates : []).map(normalizePosition)
    .filter(position => position && position !== primary))];
  const attributes = sanitizeAttributes(definition.attributes);
  const required = requiredAttributes(primary);
  const known = required.filter(key => attributes[key] !== null).length;
  const coverage = required.length ? known / required.length : 0;
  const hasValues = Object.values(attributes).some(value => value !== null);
  const source = hasValues ? definition.source ?? definition.ratings?.source ?? 'custom-calibration' : 'unrated';
  const sourceLabel = source === 'prototype-calibration' ? 'Kalibrasi prototipe'
    : source === 'unrated' ? 'Belum dinilai' : definition.sourceLabel ?? definition.ratings?.sourceLabel ?? 'Penilaian kustom';
  const status = !hasValues ? 'unrated' : coverage < 1 ? 'partial' : source === 'prototype-calibration' ? 'prototype' : 'rated';
  const confidence = source === 'unrated' ? null : confidenceValue(definition.confidence ?? definition.ratings?.confidence);
  const profile = {
    playerId: definition.playerId ?? null,
    identityKind: definition.identityKind ?? 'unresolved',
    roles: { primary, alternate },
    primaryPosition: primary,
    alternatePositions: [...alternate],
    preferredFoot: ['left', 'right'].includes(definition.preferredFoot) ? definition.preferredFoot : null,
    weakFoot: stars(definition.weakFoot),
    skillMoves: stars(definition.skillMoves),
    attributes,
    summaries: calculateSummaries(attributes, primary),
    overall: calculateOverall(attributes, primary),
    ratings: {
      modelVersion: RATING_MODEL_VERSION,
      revision: Number.isInteger(definition.revision) && definition.revision > 0 ? definition.revision : 1,
      source, sourceLabel, status, confidence, coverage,
      confidenceLabel: source === 'prototype-calibration' ? 'Penilaian desain untuk pemain fiktif'
        : confidence === null ? 'Keyakinan data belum dinilai' : 'Keyakinan dari sumber penilaian',
      assessedAt: typeof definition.assessedAt === 'string' ? definition.assessedAt : null,
      provenance: Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key,
        attributes[key] === null ? null : typeof definition.provenance?.[key] === 'string' ? definition.provenance[key] : source,
      ])),
      attributeConfidence: Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key,
        attributes[key] === null ? null : confidenceValue(definition.attributeConfidence?.[key]),
      ])),
    },
    appearance: {
      status: definition.appearance?.status ?? 'placeholder',
      modelAssetId: typeof definition.appearance?.modelAssetId === 'string' ? definition.appearance.modelAssetId : null,
      presetId: typeof definition.appearance?.presetId === 'string' ? definition.appearance.presetId : null,
    },
  };
  return freezeTree(profile);
}

// These authored values belong only to the fictional prototype roster. They
// are not estimates of real footballers and are not imported from a game.
const prototype = (primaryPosition, alternatePositions, overrides, options = {}) => ({
  identityKind: 'fictional', primaryPosition, alternatePositions,
  preferredFoot: options.preferredFoot ?? 'right', weakFoot: options.weakFoot ?? 3, skillMoves: options.skillMoves ?? 3,
  source: 'prototype-calibration', sourceLabel: 'Kalibrasi prototipe', confidence: null,
  attributes: {
    ...Object.fromEntries(OUTFIELD_ATTRIBUTE_KEYS.map(key => [key, 70])),
    ...Object.fromEntries(GOALKEEPER_ATTRIBUTE_KEYS.map(key => [key, null])),
    ...overrides,
  },
  appearance: { status: 'prototype', modelAssetId: 'procedural-footballer', presetId: options.presetId ?? null },
});

const ardi = prototype('ST', ['CF'], {
  acceleration: 78, sprintSpeed: 79, finishing: 84, attackPositioning: 83, shotPower: 82,
  shortPassing: 72, vision: 68, longPassing: 60, crossing: 57,
  dribbling: 78, ballControl: 80, agility: 76, balance: 76,
  defensiveAwareness: 36, interceptions: 34, tackling: 32,
  strength: 76, stamina: 77, jumping: 80, aggression: 64,
}, { weakFoot: 4, presetId: 'ardi' });
const raka = prototype('LM', ['LW', 'RW'], {
  acceleration: 86, sprintSpeed: 84, finishing: 69, attackPositioning: 74, shotPower: 70,
  shortPassing: 78, vision: 75, longPassing: 72, crossing: 82,
  dribbling: 86, ballControl: 83, agility: 87, balance: 81,
  defensiveAwareness: 47, interceptions: 48, tackling: 42,
  strength: 60, stamina: 81, jumping: 65, aggression: 57,
}, { preferredFoot: 'left', skillMoves: 4, presetId: 'raka' });
const wira = prototype('CB', ['CDM'], {
  acceleration: 64, sprintSpeed: 68, finishing: 37, attackPositioning: 42, shotPower: 66,
  shortPassing: 71, vision: 58, longPassing: 68, crossing: 40,
  dribbling: 54, ballControl: 65, agility: 59, balance: 76,
  defensiveAwareness: 85, interceptions: 81, tackling: 84,
  strength: 84, stamina: 76, jumping: 82, aggression: 78,
}, { skillMoves: 2, presetId: 'wira' });
const nabil = prototype('RM', ['CM', 'CAM'], {
  acceleration: 74, sprintSpeed: 73, finishing: 67, attackPositioning: 75, shotPower: 73,
  shortPassing: 85, vision: 86, longPassing: 83, crossing: 78,
  dribbling: 77, ballControl: 84, agility: 76, balance: 78,
  defensiveAwareness: 60, interceptions: 63, tackling: 54,
  strength: 65, stamina: 82, jumping: 58, aggression: 58,
}, { weakFoot: 4, presetId: 'nabil' });
const fajar = prototype('CB', ['RB'], {
  acceleration: 69, sprintSpeed: 72, finishing: 40, attackPositioning: 46, shotPower: 70,
  shortPassing: 67, vision: 55, longPassing: 62, crossing: 48,
  dribbling: 58, ballControl: 62, agility: 63, balance: 78,
  defensiveAwareness: 79, interceptions: 78, tackling: 85,
  strength: 86, stamina: 79, jumping: 83, aggression: 83,
}, { skillMoves: 2, presetId: 'fajar' });
const mika = prototype('LM', ['LW', 'ST'], {
  acceleration: 87, sprintSpeed: 88, finishing: 75, attackPositioning: 73, shotPower: 75,
  shortPassing: 72, vision: 67, longPassing: 61, crossing: 75,
  dribbling: 82, ballControl: 78, agility: 84, balance: 73,
  defensiveAwareness: 38, interceptions: 42, tackling: 39,
  strength: 63, stamina: 76, jumping: 72, aggression: 65,
}, { preferredFoot: 'left', skillMoves: 4, presetId: 'mika' });
const dimas = prototype('RM', ['CM', 'CDM'], {
  acceleration: 71, sprintSpeed: 71, finishing: 64, attackPositioning: 68, shotPower: 76,
  shortPassing: 82, vision: 80, longPassing: 85, crossing: 74,
  dribbling: 71, ballControl: 80, agility: 70, balance: 80,
  defensiveAwareness: 73, interceptions: 75, tackling: 70,
  strength: 77, stamina: 86, jumping: 67, aggression: 70,
}, { weakFoot: 4, presetId: 'dimas' });
const bima = prototype('ST', ['CF'], {
  acceleration: 73, sprintSpeed: 76, finishing: 82, attackPositioning: 81, shotPower: 87,
  shortPassing: 69, vision: 65, longPassing: 57, crossing: 51,
  dribbling: 71, ballControl: 76, agility: 66, balance: 82,
  defensiveAwareness: 35, interceptions: 38, tackling: 35,
  strength: 87, stamina: 74, jumping: 86, aggression: 78,
}, { skillMoves: 2, presetId: 'bima' });
const keeper = (overrides, presetId) => prototype('GK', [], {
  acceleration: 50, sprintSpeed: 48, finishing: 15, attackPositioning: 20, shotPower: 60,
  shortPassing: 61, vision: 57, longPassing: 65, crossing: 25,
  dribbling: 31, ballControl: 49, agility: 72, balance: 75,
  defensiveAwareness: 44, interceptions: 49, tackling: 25,
  strength: 75, stamina: 62, jumping: 79, aggression: 52,
  gkDiving: 76, gkHandling: 78, gkKicking: 67, gkReflexes: 79, gkPositioning: 77,
  ...overrides,
}, { skillMoves: 1, weakFoot: 2, presetId });
const bagas = keeper({ gkHandling: 82, gkPositioning: 80 }, 'bagas');
const reza = keeper({ gkDiving: 83, gkReflexes: 85, gkHandling: 73, gkKicking: 63 }, 'reza');
const putra = prototype('CB', ['CDM'], { ...fajar.attributes, tackling: 79, defensiveAwareness: 78 }, { skillMoves: 2, presetId: 'putra' });

const DEFINITIONS = freezeTree({
  hg: bagas, h1: wira, h2: raka, h3: nabil, h4: ardi,
  vg: reza, v1: fajar, v2: mika, v3: dimas, v4: bima,
  a1: ardi, a2: raka, d1: putra, k1: keeper({}, 'training-keeper'),
});
export const DEMO_PLAYER_IDS = Object.freeze(Object.keys(DEFINITIONS));

/**
 * Attach a fresh immutable profile without changing a player's existing name,
 * team, role, visual identity or transient simulation state. Unknown IDs remain
 * unassessed, ready for a future roster provider and independent calibration.
 */
export function attachPlayerProfile(player, overrides = {}) {
  if (!player || typeof player !== 'object') throw new TypeError('A player object is required.');
  const base = DEFINITIONS[player.id] ?? {};
  const rolePosition = { keeper: 'GK', defender: 'CB', midfielder: 'CM', attacker: 'ST' }[player.role] ?? null;
  player.profile = createPlayerProfile({
    ...base,
    primaryPosition: base.primaryPosition ?? normalizePosition(player.position) ?? rolePosition,
    ...overrides,
    playerId: player.id ?? null,
    attributes: { ...base.attributes, ...overrides.attributes },
    appearance: { ...base.appearance, ...overrides.appearance },
  });
  return player;
}
