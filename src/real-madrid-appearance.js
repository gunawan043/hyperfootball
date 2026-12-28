/**
 * Conservative Real Madrid (API-Football team 541) visual prototype registry.
 * Human-reviewed palette placeholders, NOT verified likenesses or official kit assets.
 * Strict gating means demo athletes and unknown clubs never inherit the kit.
 * API roster drives player names/IDs; this file does not invent a playable squad.
 */
export const REAL_MADRID_API_TEAM_ID = 541;
const players = Object.freeze({
  'kylian mbappe': { skin: '#a77456', hair: '#201b19', boots: '#e6e9ed' },
  'vinicius junior': { skin: '#795039', hair: '#191717', boots: '#dbe86b' },
  'jude bellingham': { skin: '#986b50', hair: '#211c1a', boots: '#eeeeea' },
  'federico valverde': { skin: '#b98a69', hair: '#3b2921', boots: '#e8e8e8' },
  'arda guler': { skin: '#c29676', hair: '#30231c', boots: '#ece9de' },
  'thibaut courtois': { skin: '#c09273', hair: '#34261f', boots: '#eeeeea' },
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
/** Never infer the player from a number or surname outside club 541. */
export function resolveRealMadridAppearance({ clubId, name, isKeeper = false } = {}) {
  // Both the validated roster namespace and numeric API ID are accepted.
  // Reject lookalike IDs and never guess identity from shirt number alone.
  const verifiedClub = clubId === REAL_MADRID_API_TEAM_ID
    || clubId === String(REAL_MADRID_API_TEAM_ID)
    || clubId === `api-football:team:${REAL_MADRID_API_TEAM_ID}`;
  if (!verifiedClub) return null;
  const normalized = normalName(name);
  const preset = players[aliases[normalized] || normalized];
  if (!preset) return null;
  const kit = isKeeper
    ? { shirt: '#2d704b', trim: '#d1e1b4', shorts: '#2d704b', socks: '#2d704b', ink: '#ffffff' }
    : { shirt: '#eeeae3', trim: '#b7a47b', shorts: '#eeece9', socks: '#eeece9', ink: '#34333b' };
  return Object.freeze({ ...preset, kit: Object.freeze(kit), status: 'unverified-visual-prototype' });
}
