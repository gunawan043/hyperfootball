/**
 * Original Hyperfootball rating model. These are game-design coefficients,
 * not EA/Konami ratings or a reconstruction of their proprietary formulas.
 * Missing or invalid scouting values remain null in every displayed rating.
 */
export const RATING_MODEL_VERSION = 'hyperfootball-1';

export const ATTRIBUTE_LABELS = Object.freeze({
  acceleration: 'Akselerasi', sprintSpeed: 'Kecepatan sprint',
  finishing: 'Penyelesaian akhir', attackPositioning: 'Posisi menyerang', shotPower: 'Kekuatan tembakan',
  shortPassing: 'Umpan pendek', vision: 'Visi', longPassing: 'Umpan panjang', crossing: 'Umpan silang',
  dribbling: 'Dribel', ballControl: 'Kontrol bola', agility: 'Kelincahan', balance: 'Keseimbangan',
  defensiveAwareness: 'Kesadaran bertahan', interceptions: 'Intersep', tackling: 'Tackle',
  strength: 'Kekuatan tubuh', stamina: 'Daya tahan', jumping: 'Lompatan', aggression: 'Agresivitas',
  gkDiving: 'Jangkauan terjangan', gkHandling: 'Tangkapan', gkKicking: 'Distribusi kiper',
  gkReflexes: 'Refleks kiper', gkPositioning: 'Posisi kiper',
});

const freezeTree = object => {
  for (const value of Object.values(object)) if (value && typeof value === 'object') freezeTree(value);
  return Object.freeze(object);
};

export const SUMMARY_LABELS = Object.freeze({
  PAC: 'Kecepatan', SHO: 'Tembakan', PAS: 'Umpan', DRI: 'Dribel', DEF: 'Bertahan', PHY: 'Fisik',
  DIV: 'Terjangan', HAN: 'Tangkapan', KIC: 'Distribusi', REF: 'Refleks', SPD: 'Kecepatan', POS: 'Posisi',
});

export const SUMMARY_WEIGHTS = freezeTree({
  PAC: { acceleration: 0.45, sprintSpeed: 0.55 },
  SHO: { finishing: 0.5, attackPositioning: 0.25, shotPower: 0.25 },
  PAS: { shortPassing: 0.4, vision: 0.25, longPassing: 0.2, crossing: 0.15 },
  DRI: { dribbling: 0.4, ballControl: 0.3, agility: 0.2, balance: 0.1 },
  DEF: { defensiveAwareness: 0.4, interceptions: 0.3, tackling: 0.3 },
  PHY: { strength: 0.4, stamina: 0.35, jumping: 0.15, aggression: 0.1 },
  DIV: { gkDiving: 1 }, HAN: { gkHandling: 1 }, KIC: { gkKicking: 1 },
  REF: { gkReflexes: 1 }, SPD: { acceleration: 0.45, sprintSpeed: 0.55 }, POS: { gkPositioning: 1 },
});

export const OUTFIELD_SUMMARY_KEYS = Object.freeze(['PAC', 'SHO', 'PAS', 'DRI', 'DEF', 'PHY']);
export const GOALKEEPER_SUMMARY_KEYS = Object.freeze(['DIV', 'HAN', 'KIC', 'REF', 'SPD', 'POS']);
export const OUTFIELD_ATTRIBUTE_KEYS = Object.freeze(
  OUTFIELD_SUMMARY_KEYS.flatMap(key => Object.keys(SUMMARY_WEIGHTS[key])),
);
export const GOALKEEPER_ATTRIBUTE_KEYS = Object.freeze([
  'gkDiving', 'gkHandling', 'gkKicking', 'gkReflexes', 'gkPositioning',
]);
export const ATTRIBUTE_KEYS = Object.freeze(Object.keys(ATTRIBUTE_LABELS));

export const ATTRIBUTE_GROUPS = freezeTree([
  ...OUTFIELD_SUMMARY_KEYS.map(key => ({ key, label: SUMMARY_LABELS[key], attributes: Object.keys(SUMMARY_WEIGHTS[key]) })),
  { key: 'GK', label: 'Penjaga gawang', attributes: [...GOALKEEPER_ATTRIBUTE_KEYS], goalkeeperOnly: true },
]);

export const POSITION_WEIGHTS = freezeTree({
  ST: { PAC: 0.15, SHO: 0.4, PAS: 0.1, DRI: 0.2, DEF: 0, PHY: 0.15 },
  CF: { PAC: 0.12, SHO: 0.33, PAS: 0.15, DRI: 0.25, DEF: 0, PHY: 0.15 },
  LW: { PAC: 0.25, SHO: 0.25, PAS: 0.15, DRI: 0.3, DEF: 0, PHY: 0.05 },
  RW: { PAC: 0.25, SHO: 0.25, PAS: 0.15, DRI: 0.3, DEF: 0, PHY: 0.05 },
  CAM: { PAC: 0.1, SHO: 0.2, PAS: 0.35, DRI: 0.3, DEF: 0, PHY: 0.05 },
  CM: { PAC: 0.08, SHO: 0.1, PAS: 0.35, DRI: 0.22, DEF: 0.1, PHY: 0.15 },
  CDM: { PAC: 0.05, SHO: 0.03, PAS: 0.25, DRI: 0.12, DEF: 0.35, PHY: 0.2 },
  LM: { PAC: 0.2, SHO: 0.12, PAS: 0.3, DRI: 0.23, DEF: 0.05, PHY: 0.1 },
  RM: { PAC: 0.2, SHO: 0.12, PAS: 0.3, DRI: 0.23, DEF: 0.05, PHY: 0.1 },
  LB: { PAC: 0.2, SHO: 0.03, PAS: 0.18, DRI: 0.12, DEF: 0.32, PHY: 0.15 },
  RB: { PAC: 0.2, SHO: 0.03, PAS: 0.18, DRI: 0.12, DEF: 0.32, PHY: 0.15 },
  LWB: { PAC: 0.22, SHO: 0.05, PAS: 0.23, DRI: 0.17, DEF: 0.2, PHY: 0.13 },
  RWB: { PAC: 0.22, SHO: 0.05, PAS: 0.23, DRI: 0.17, DEF: 0.2, PHY: 0.13 },
  CB: { PAC: 0.07, SHO: 0.02, PAS: 0.08, DRI: 0.03, DEF: 0.55, PHY: 0.25 },
  GK: { DIV: 0.2, HAN: 0.2, KIC: 0.1, REF: 0.25, SPD: 0.05, POS: 0.2 },
});

export function normalizePosition(position) {
  if (typeof position !== 'string') return null;
  const value = position.trim().toUpperCase();
  return Object.hasOwn(POSITION_WEIGHTS, value) ? value : null;
}

export const isValidRating = value => typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 99;

export function sanitizeAttributes(attributes = {}) {
  return Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, isValidRating(attributes?.[key]) ? attributes[key] : null]));
}

function weightedValue(values, weights) {
  let result = 0;
  for (const [key, weight] of Object.entries(weights)) {
    if (weight === 0) continue;
    if (!isValidRating(values?.[key])) return null;
    result += values[key] * weight;
  }
  return Math.max(1, Math.min(99, result));
}

const rawSummaries = (attributes, position) => Object.fromEntries(
  (normalizePosition(position) === 'GK' ? GOALKEEPER_SUMMARY_KEYS : OUTFIELD_SUMMARY_KEYS)
    .map(key => [key, weightedValue(attributes, SUMMARY_WEIGHTS[key])]),
);

/** Unknown values are not treated as zero and weights are never renormalized. */
export function calculateSummaries(attributes, position = 'CM') {
  return Object.fromEntries(Object.entries(rawSummaries(attributes, position))
    .map(([key, value]) => [key, value === null ? null : Math.round(value)]));
}

/** Round only once: rounded display summaries never feed the overall value. */
export function calculateOverall(attributes, position) {
  const normalized = normalizePosition(position);
  if (!normalized) return null;
  const value = weightedValue(rawSummaries(attributes, normalized), POSITION_WEIGHTS[normalized]);
  return value === null ? null : Math.round(value);
}

export function requiredAttributes(position) {
  const weights = POSITION_WEIGHTS[normalizePosition(position)];
  if (!weights) return [];
  return [...new Set(Object.entries(weights).filter(([, weight]) => weight > 0)
    .flatMap(([key]) => Object.keys(SUMMARY_WEIGHTS[key])))];
}

/**
 * Runtime-only fallback preserves playability when scouting data is absent.
 * It never writes an invented value into the player profile or displayed OVR.
 */
export function attribute(player, key, fallback = 70) {
  const value = (player?.profile?.attributes ?? player?.attributes)?.[key];
  return isValidRating(value) ? value : isValidRating(fallback) ? fallback : 70;
}

/** Normalized, deterministic coefficients; callers decide physical units. */
export function getGameplayRatings(player, fallback = 70) {
  return Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, (attribute(player, key, fallback) - 1) / 98]));
}
