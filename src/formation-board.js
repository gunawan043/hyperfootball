import { resolveFormation } from './formation-presets.js';

/** Five-a-side formation board. Pure, immutable model; no fabricated ratings.
 * The established five participant IDs do not change with tactical shape.
 */
export const FIVE_A_SIDE_POSITIONS = resolveFormation('diamond').spots;

const defaultName = 'Belum dipilih';
export function formationBoard(club, lineup = {}, formation = 'diamond') {
  const players = Array.isArray(club?.players) ? club.players : [];
  return resolveFormation(formation).spots.map(({ slot, x, y, role }) => {
    const playerId = typeof lineup[slot] === 'string' ? lineup[slot] : null;
    const player = players.find(item => item.id === playerId) || null;
    return {
      slot, x, y, role, playerId: player?.id || null,
      name: player?.name || defaultName,
      number: Number.isInteger(player?.number) ? String(player.number) : '—',
      overall: Number.isFinite(player?.profile?.overall) ? String(player.profile.overall) : '—',
    };
  });
}
