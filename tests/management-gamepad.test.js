import test from 'node:test';
import assert from 'node:assert/strict';
import { gamepadEdges, nextManagementMenu, MANAGEMENT_PAD_BUTTONS } from '../src/management-gamepad.js';

const buttons = (...indices) => Array.from({ length: 16 }, (_, index) => ({ pressed: indices.includes(index) }));

test('standard PS5 buttons map to single-press actions, not repeated holds', () => {
  const first = gamepadEdges(buttons(0, 5, 13));
  assert.deepEqual(first.actions, ['select', 'nextMenu', 'down']);
  assert.equal(first.pressed.length, 16);
  const held = gamepadEdges(buttons(0, 5, 13), first.pressed);
  assert.deepEqual(held.actions, []);
  const released = gamepadEdges(buttons(), held.pressed);
  assert.deepEqual(released.actions, []);
  assert.deepEqual(gamepadEdges(buttons(1, 4, 12, 14, 15), released.pressed).actions,
    ['back', 'previousMenu', 'up', 'left', 'right']);
});

test('gamepad map exposes standard buttons and remains safely empty when unplugged', () => {
  assert.equal(MANAGEMENT_PAD_BUTTONS.select, 0);
  assert.equal(MANAGEMENT_PAD_BUTTONS.back, 1);
  assert.deepEqual(gamepadEdges().actions, []);
  assert.deepEqual(gamepadEdges([true, false, true]).actions, ['select']);
});

test('console shoulder navigation rotates through all seven menus', () => {
  const tabs = ['clubs', 'lineup', 'formation', 'tactics', 'roles', 'players', 'data'];
  assert.equal(nextManagementMenu('lineup', 1, tabs), 'formation');
  assert.equal(nextManagementMenu('clubs', -1, tabs), 'data');
  assert.equal(nextManagementMenu('data', 1, tabs), 'clubs');
  assert.equal(nextManagementMenu('invalid', 1, tabs), 'invalid');
  assert.equal(nextManagementMenu('clubs', 1, []), 'clubs');
});
