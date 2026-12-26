import test from 'node:test';
import assert from 'node:assert/strict';
import { formationBoard, FIVE_A_SIDE_POSITIONS } from '../src/formation-board.js';

const squad = {
  players: [
    { id: 'g', name: 'Kiper', number: 1, profile: { overall: null } },
    { id: 'c', name: 'Bek', number: 4, profile: { overall: 73 } },
    { id: 'l', name: 'Kiri', number: 7, profile: { overall: 78 } },
    { id: 'r', name: 'Kanan', number: 8, profile: { overall: 81 } },
    { id: 's', name: 'Depan', number: 10, profile: { overall: 88 } },
  ],
};
const xi = { GK: 'g', CB: 'c', LM: 'l', RM: 'r', ST: 's' };

test('field board uses exactly five current simulation positions', () => {
  const board = formationBoard(squad, xi);
  assert.deepEqual(board.map(p => p.slot), ['ST', 'LM', 'RM', 'CB', 'GK']);
  assert.deepEqual(new Set(board.map(p => p.slot)), new Set(Object.keys(xi)));
  assert.ok(board.every(p => p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100));
  assert.ok(board[0].y < board[4].y);
  assert.deepEqual(FIVE_A_SIDE_POSITIONS.map(p => p.slot), board.map(p => p.slot));
});

test('pitch preview reflects an actual player swap without mutating club or lineup', () => {
  const snapshot = structuredClone(squad);
  const original = structuredClone(xi);
  const result = formationBoard(squad, { ...xi, RM: 'l', LM: 'r' });
  assert.equal(result.find(x => x.slot === 'RM').name, 'Kiri');
  assert.equal(result.find(x => x.slot === 'LM').name, 'Kanan');
  assert.deepEqual(squad, snapshot);
  assert.deepEqual(xi, original);
});

test('unknown source ratings stay visibly unrated; no fabricated FIFA/PES OVR', () => {
  const view = formationBoard(squad, xi);
  assert.equal(view.find(x => x.slot === 'GK').overall, '—');
  assert.equal(view.find(x => x.slot === 'CB').overall, '73');
  assert.equal(view.find(x => x.slot === 'ST').number, '10');
});

test('missing or stale player IDs degrade to an explicit empty slot', () => {
  const view = formationBoard(null, { ST: 'stale-id' });
  const striker = view[0];
  assert.equal(striker.playerId, null);
  assert.equal(striker.name, 'Belum dipilih');
  assert.equal(striker.overall, '—');
});
