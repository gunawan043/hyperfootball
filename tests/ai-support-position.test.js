import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseSupportPosition } from '../src/ai-support-position.js';

const player = { id: 'st', x: 0, z: 0 };
test('maintains the basic shape when the lane is open', () => {
  assert.deepEqual(chooseSupportPosition({ player, target: { x: 5, z: 10 }, opponents: [{ x: -15, z: 10 }] }), { x: 5, z: 10 });
});
test('moves away from a defender sitting on the target lane', () => {
  const result = chooseSupportPosition({ player, target: { x: 5, z: 10 }, opponents: [{ x: 5, z: 10 }] });
  assert.ok(Math.abs(result.x - 5) >= 4);
  assert.equal(result.z, 10);
});
test('avoids teammates clustering and does not mutate snapshots', () => {
  const original = { x: 0, z: 8 };
  const allies = [{ id: 'lm', x: 0, z: 8 }];
  const result = chooseSupportPosition({ player, target: original, teammates: allies });
  assert.notEqual(result.x, 0);
  assert.deepEqual(original, { x: 0, z: 8 });
  assert.deepEqual(allies, [{ id: 'lm', x: 0, z: 8 }]);
});
test('respects pitch bounds and deterministic tie breaking', () => {
  const input = { player, target: { x: 19.5, z: 40 }, opponents: [{ x: 19.5, z: 34 }] };
  const first = chooseSupportPosition(input);
  assert.deepEqual(first, chooseSupportPosition(input));
  assert.ok(first.x >= -20 && first.x <= 20);
  assert.equal(first.z, 34);
});
test('invalid input is safely rejected', () => {
  assert.equal(chooseSupportPosition({ player, target: { x: NaN, z: 3 } }), null);
});
