import { INSTRUCTION_SLOTS } from './player-instructions.js';

/**
 * Read-only presentation of instructions ALREADY supported by the 5v5 engine.
 * No invented formations, player ratings, or simulated future positions.
 * The displayed pitch spots remain the underlying formation's base markers.
 */
export const PREVIEW_PHASES = Object.freeze(['attack', 'defense']);

const COPY = Object.freeze({
  attack: Object.freeze({
    forward: Object.freeze({ label: 'MAJU', detail: 'Mendukung serangan ketika AI bebas bergerak.', tone: 'advance' }),
    hold: Object.freeze({ label: 'JAGA', detail: 'Menjaga kedalaman posisi ketika menyerang.', tone: 'hold' }),
  }),
  defense: Object.freeze({
    press: Object.freeze({ label: 'TEKAN', detail: 'Menekan lawan ketika AI bertahan.', tone: 'press' }),
    hold: Object.freeze({ label: 'JAGA', detail: 'Mempertahankan bentuk pertahanan.', tone: 'hold' }),
  }),
});

/**
 * @param {'GK'|'CB'|'LM'|'RM'|'ST'} slot
 * @param {Record<string,{attack?:string,defense?:string}>} instructions
 * @param {'attack'|'defense'} phase
 * @returns {{label:string,detail:string,tone:string}|null}
 */
export function describeTacticalPreview(slot, instructions, phase) {
  if (!PREVIEW_PHASES.includes(phase)) throw new RangeError('Fase pratinjau tidak dikenal.');
  if (!INSTRUCTION_SLOTS.includes(slot)) return null; // GK remains keeper AI, no field instruction
  const rule = instructions?.[slot]?.[phase] ?? 'balanced';
  return Object.hasOwn(COPY[phase], rule) ? COPY[phase][rule] : null; // Never inherit arbitrary prototype keys
}
