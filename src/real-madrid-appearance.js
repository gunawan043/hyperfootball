/**
 * Conservative Real Madrid (API-Football team 541) visual prototype registry.
 * Human-reviewed palette placeholders, NOT verified likenesses or official kit assets.
 * Strict gating means demo athletes and unknown clubs never inherit the kit.
 * API roster drives player names/IDs; this file does not invent a playable squad.
 */
export const REAL_MADRID_API_TEAM_ID = 541;
const players = Object.freeze({
  'kylian mbappe': { skin: '#a77456', hair: '#201b19', boots: '#e6e9ed', face: { width: 1.02, depth: 0.98, crown: 0.85, style: 'crop' } },
  'vinicius junior': { skin: '#795039', hair: '#191717', boots: '#dbe86b', face: { width: 0.96, depth: 1.02, crown: 1.28, style: 'textured' } },
  'jude bellingham': { skin: '#986b50', hair: '#211c1a', boots: '#eeeeea', face: { width: 1.02, depth: 1.03, crown: 1.22, style: 'textured' } },
  'federico valverde': { skin: '#b98a69', hair: '#3b2921', boots: '#e8e8e8', face: { width: 0.94, depth: 1.06, crown: 0.93, style: 'crop' } },
  'arda guler': { skin: '#c29676', hair: '#30231c', boots: '#ece9de', face: { width: 0.93, depth: 1.0, crown: 1.34, style: 'side-part' } },
  'thibaut courtois': { skin: '#c09273', hair: '#34261f', boots: '#eeeeea', face: { width: 0.95, depth: 1.08, crown: 0.94, style: 'crop' } },
});
const normalName = value => typeof value === 'string'
  ? value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim()
  : '';
const aliases = Object.freeze({
  'mbappe': 'kylian mbappe', 'k mbappe': 'kylian mbappe',
  'vini jr': 'vinicius junior', 'vinicius jr': 'vinicius junior', 'vinicius': 'vinicius junior',
  'bellingham': 'jude bellingham', 'valverde': 'federico valverde',
  'guler': 'arda guler', 'courtois': 'thibaut courtois',
});
// Only the immutable canonical team ID can select a uniform. Names,
 // numbers and shirt colors from untrusted API data never activate this.
export function isRealMadridClubId(clubId) {
  return clubId === REAL_MADRID_API_TEAM_ID
    || clubId === String(REAL_MADRID_API_TEAM_ID)
    || clubId === `api-football:team:${REAL_MADRID_API_TEAM_ID}`;
}
const madridHomeKit = Object.freeze({
  shirt: '#eeeae3', trim: '#b7a47b', shorts: '#eeece9',
  socks: '#eeece9', ink: '#34333b',
});
const madridKeeperKit = Object.freeze({
  shirt: '#2d704b', trim: '#d1e1b4', shorts: '#2d704b',
  socks: '#2d704b', ink: '#ffffff',
});
/**
 * Team-level consistency: every player from Real Madrid wears the same
 * original approximation, even if no face preset was authored yet.
 * This does not claim the 2026/27 licensed kit or official jersey details.
 */
export function resolveRealMadridKit({ clubId, isKeeper = false } = {}) {
  return isRealMadridClubId(clubId) ? isKeeper ? madridKeeperKit : madridHomeKit : null;
}

/** Never infer a face from a shirt number or a generic club roster slot. */
export function resolveRealMadridAppearance({ clubId, name, isKeeper = false } = {}) {
  if (!isRealMadridClubId(clubId)) return null;
  const normalized = normalName(name);
  const preset = players[aliases[normalized] || normalized];
  if (!preset) return null;
  return Object.freeze({
    ...preset, kit: resolveRealMadridKit({ clubId, isKeeper }),
    status: 'unverified-visual-prototype',
  });
}
