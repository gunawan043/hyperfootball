import test from 'node:test';
import assert from 'node:assert/strict';
import { readKeyboardAxes, PLAYER_TWO_KEYS } from '../src/local-keyboard.js';

const keys = (...items) => new Set(items);

test('single player preserves WASD, arrow keys, and either Shift key', () => {
  const v = readKeyboardAxes(keys('ArrowUp', 'KeyD', 'ShiftRight', 'KeyE'));
  assert.deepEqual(v, {
    home: { x: 1, y: 1, sprint: true, closeControl: true },
    away: null,
  });
  assert.deepEqual(readKeyboardAxes(keys()).home, { x: 0, y: 0, sprint: false, closeControl: false });
});

test('two local players have isolated WASD and arrow movement', () => {
  const v = readKeyboardAxes(keys('KeyW', 'ArrowDown', 'ArrowRight', 'ShiftLeft', 'KeyL'), true);
  assert.deepEqual(v.home, { x: 0, y: 1, sprint: true, closeControl: false });
  assert.deepEqual(v.away, { x: 1, y: -1, sprint: false, closeControl: true });
  const p2Only = readKeyboardAxes(keys('ArrowUp', 'ShiftRight'), true);
  assert.deepEqual(p2Only.home, { x: 0, y: 0, sprint: false, closeControl: false });
  assert.deepEqual(p2Only.away, { x: 0, y: 1, sprint: true, closeControl: false });
});

test('player-two action mapping has no overlap with player-one action keys', () => {
  assert.deepEqual(Object.values(PLAYER_TWO_KEYS), ['KeyU', 'KeyI', 'KeyO', 'KeyP', 'KeyL', 'ShiftRight']);
  for (const code of Object.values(PLAYER_TWO_KEYS)) {
    assert.ok(!['KeyJ', 'KeyK', 'Space', 'KeyQ', 'KeyF', 'KeyE', 'ShiftLeft'].includes(code));
  }
});
