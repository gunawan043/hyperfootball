/**
 * B0.4b: Original per-position tactical instructions for the playable 5v5
 * match. Slots are stable even when players are substituted. GK is managed
 * separately by keeper AI and does not accept outfield instructions.
 */
export const INSTRUCTION_SLOTS = Object.freeze(['CB', 'LM', 'RM', 'ST']);
export const ATTACK_INSTRUCTIONS = Object.freeze(['balanced', 'forward', 'hold']);
export const DEFENSE_INSTRUCTIONS = Object.freeze(['balanced', 'press', 'hold']);

const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const record = v => v != null && typeof v === 'object' && !Array.isArray(v);
const validKey = (key, allowed) => allowed.includes(key);

export function normalizeInstructions(value) {
  if (value == null) return {};
  if (!record(value)) throw new TypeError('Instruksi pemain harus berupa objek posisi.');
  const result = {};
  for (const slot of Object.keys(value)) {
    if (!validKey(slot, INSTRUCTION_SLOTS)) throw new TypeError('Posisi instruksi pemain tidak valid.');
    const rule = value[slot];
    if (!record(rule) || Object.keys(rule).some(key => !['attack', 'defense'].includes(key))) {
      throw new TypeError('Instruksi serangan/bertahan pemain tidak valid.');
    }
    if (own(rule, 'attack') && !validKey(rule.attack, ATTACK_INSTRUCTIONS)) {
      throw new TypeError('Instruksi menyerang pemain tidak valid.');
    }
    if (own(rule, 'defense') && !validKey(rule.defense, DEFENSE_INSTRUCTIONS)) {
      throw new TypeError('Instruksi bertahan pemain tidak valid.');
    }
    const attack = rule.attack ?? 'balanced';
    const defense = rule.defense ?? 'balanced';
    if (attack !== 'balanced' || defense !== 'balanced') result[slot] = { attack, defense };
  }
  return result;
}

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

/**
 * Pure target/press transformation after the AI tactical planner has run.
 * No modification to controlled player, carrier, intended receiver,
 * committed pass lane, or goalkeeper: caller must enforce those exclusions.
 */
export function applyPlayerInstruction(order, instruction, {
  player, ball, possessionTeam, direction,
} = {}) {
  if (!order || !player || !ball || !Number.isFinite(direction)
    || !Number.isFinite(order.target?.x) || !Number.isFinite(order.target?.z))
    return order;
  const attack = instruction?.attack ?? 'balanced';
  const defense = instruction?.defense ?? 'balanced';
  if (possessionTeam === player.team && attack !== 'balanced' && order.type === 'support') {
    const shift = attack === 'forward' ? 6.8 : attack === 'hold' ? -5.4 : 0;
    return shift ? {
      ...order, mode: attack === 'forward' ? 'individual-forward' : 'individual-hold',
      target: { x: order.target.x, z: clamp(order.target.z + direction * shift, -34, 34) },
    } : order;
  }
  if (possessionTeam != null && possessionTeam !== player.team && order.type === 'defend') {
    if (defense === 'press') {
      return { ...order, type:'defend', mode:'press',
        target: {
          x: clamp(ball.x + (ball.vx ?? 0) * .12, -22, 22),
          z: clamp(ball.z + (ball.vz ?? 0) * .12, -34, 34),
        },
        urgency:1 };
    }
    if (defense === 'hold') {
      // An individual's defensive instruction withdraws them into shape
      // rather than joining a coordinated double press.
      return { ...order, type:'defend', mode:'instruction-hold',
        target: {
          x: clamp(player.x * .65 + order.target.x * .35, -22, 22),
          z: clamp(order.target.z - direction * 5, -34, 34),
        },
        urgency:.3 };
    }
  }
  return order;
}
