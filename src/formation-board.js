/**
 * Original five-a-side team board layout. All coordinates are percentages of
 * the visual pitch, with attacking direction toward the upper goal.
 * Not a claim that the game already supports eleven-a-side formations.
 */
export const FIVE_A_SIDE_POSITIONS = Object.freeze([
  Object.freeze({ slot: 'ST', x: 50, y: 18 }),
  Object.freeze({ slot: 'LM', x: 23, y: 43 }),
  Object.freeze({ slot: 'RM', x: 77, y: 43 }),
  Object.freeze({ slot: 'CB', x: 50, y: 66 }),
  Object.freeze({ slot: 'GK', x: 50, y: 87 }),
]);

const defaultName = 'Belum dipilih';
export function formationBoard(club, lineup = {}) {
  const players = Array.isArray(club?.players) ? club.players : [];
  return FIVE_A_SIDE_POSITIONS.map(({ slot, x, y }) => {
    const playerId = typeof lineup[slot] === 'string' ? lineup[slot] : null;
    const player = players.find(item => item.id === playerId) || null;
    return {
      slot, x, y, playerId: player?.id || null,
      name: player?.name || defaultName,
      number: Number.isInteger(player?.number) ? String(player.number) : '—',
      overall: Number.isFinite(player?.profile?.overall) ? String(player.profile.overall) : '—',
    };
  });
}
