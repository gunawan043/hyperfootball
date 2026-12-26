/**
 * Two people can share ONE keyboard without conflicting movement axes.
 * P1: WASD / left Shift / E / J / K or Space / Q / F
 * P2: arrows / right Shift / L / U / I / O / P
 * In single-player the legacy arrow and right-Shift aliases still belong P1.
 */
export const PLAYER_TWO_KEYS = Object.freeze({
  pass: 'KeyU', shoot: 'KeyI', switch: 'KeyO', tackle: 'KeyP',
  close: 'KeyL', sprint: 'ShiftRight',
});

export function readKeyboardAxes(keys, localMultiplayer = false) {
  const down = code => Boolean(keys?.has(code));
  const x1 = Number(down('KeyD') || (!localMultiplayer && down('ArrowRight')))
    - Number(down('KeyA') || (!localMultiplayer && down('ArrowLeft')));
  const y1 = Number(down('KeyW') || (!localMultiplayer && down('ArrowUp')))
    - Number(down('KeyS') || (!localMultiplayer && down('ArrowDown')));
  const home = {
    x: x1, y: y1,
    sprint: down('ShiftLeft') || (!localMultiplayer && down('ShiftRight')),
    closeControl: down('KeyE'),
  };
  if (!localMultiplayer) return { home, away: null };
  return {
    home,
    away: {
      x: Number(down('ArrowRight')) - Number(down('ArrowLeft')),
      y: Number(down('ArrowUp')) - Number(down('ArrowDown')),
      sprint: down(PLAYER_TWO_KEYS.sprint),
      closeControl: down(PLAYER_TWO_KEYS.close),
    },
  };
}
