import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoCatalog, createDefaultLineup, validateLineup } from '../src/roster.js';
import { eligibleForPosition, lineupChoices, editLineupPosition } from '../src/formation-lineup.js';

const club = createDemoCatalog().clubs[0];
const initial = () => createDefaultLineup(club);
const id = name => club.players.find(player => player.name === name).id;

test('bench selection offers genuine eligible reserves and on-pitch swaps', () => {
  const choices = lineupChoices(club, initial(), 'LM');
  assert.deepEqual(choices.bench.map(player => player.name), ['RENDI', 'YOGA', 'ILHAM']);
  assert.deepEqual(choices.swaps.map(player => player.name), ['WIRA', 'NABIL', 'ARDI']);
  assert.ok(choices.bench.every(player => player.overall !== undefined));
  assert.equal(choices.swaps.find(player => player.name === 'NABIL').fromSlot, 'RM');
  assert.equal(choices.bench.some(player => player.name === 'BAGAS'), false);
});

test('keeper bench only offers keepers and does not offer unsafe field swaps', () => {
  const choices = lineupChoices(club, initial(), 'GK');
  assert.deepEqual(choices.bench.map(player => player.name), ['SATYA']);
  assert.deepEqual(choices.swaps, []);
  assert.equal(eligibleForPosition(club.players.find(p => p.name === 'ARDI'), 'GK'), false);
  assert.equal(eligibleForPosition(club.players.find(p => p.name === 'SATYA'), 'ST'), false);
});

test('clicking a reserve substitutes exactly one player with valid XI', () => {
  const before = initial();
  const snapshot = structuredClone(before);
  const result = editLineupPosition(club, before, 'ST', id('ILHAM'));
  assert.equal(result.ok, true);
  assert.equal(result.action, 'substitution');
  assert.equal(result.lineup.ST, id('ILHAM'));
  assert.equal(result.displacedId, id('ARDI'));
  assert.equal(result.lineup.LM, before.LM);
  assert.deepEqual(before, snapshot);
  assert.deepEqual(validateLineup(club, result.lineup), { valid: true, errors: [] });
});

test('swapping two starters is atomic and keeps five distinct players', () => {
  const before = initial();
  const result = editLineupPosition(club, before, 'LM', before.RM);
  assert.equal(result.ok, true);
  assert.equal(result.action, 'swap');
  assert.equal(result.fromSlot, 'RM');
  assert.equal(result.lineup.LM, before.RM);
  assert.equal(result.lineup.RM, before.LM);
  assert.equal(new Set(Object.values(result.lineup)).size, 5);
  assert.equal(validateLineup(club, result.lineup).valid, true);
});

test('replacing the goalkeeper does not displace anyone outfield', () => {
  const before = initial();
  const next = editLineupPosition(club, before, 'GK', id('SATYA'));
  assert.equal(next.action, 'substitution');
  assert.equal(next.lineup.GK, id('SATYA'));
  assert.equal(next.lineup.CB, before.CB);
  assert.equal(validateLineup(club, next.lineup).valid, true);
});

test('invalid slots, foreign players, outfield keeper and keeper striker cannot change XI', () => {
  const before = initial();
  const snapshot = structuredClone(before);
  assert.equal(editLineupPosition(club, before, 'RW', id('NABIL')).reason, 'invalid-slot');
  assert.equal(editLineupPosition(club, before, 'ST', 'external:player').reason, 'unknown-player');
  assert.equal(editLineupPosition(club, before, 'GK', id('NABIL')).reason, 'ineligible-player');
  assert.equal(editLineupPosition(club, before, 'ST', id('SATYA')).reason, 'ineligible-player');
  assert.deepEqual(before, snapshot);
});

test('unknown OVR never becomes invented official game data', () => {
  const created = { players: [
    { id: 'g', name: 'GK', positionGroup: 'goalkeeper', number: null, profile: { overall: null } },
    { id: 'a', name: 'One', positionGroup: 'midfielder', number: 8, profile: { overall: null } },
    { id: 'b', name: 'Two', positionGroup: 'midfielder', number: 9, profile: { overall: 73 } },
  ] };
  const choices = lineupChoices(created, { GK: 'g', LM: 'b' }, 'LM');
  assert.equal(choices.bench[0].overall, '—');
  assert.equal(choices.bench[0].number, '8');
  assert.deepEqual(lineupChoices(created, {}, 'BAD'), { bench: [], swaps: [] });
});

test('previously selected player is not an actionable duplicate', () => {
  const before = initial();
  const choices = lineupChoices(club, before, 'ST');
  assert.equal([...choices.bench, ...choices.swaps].some(c => c.id === before.ST), false);
  const same = editLineupPosition(club, before, 'ST', before.ST);
  assert.equal(same.action, 'unchanged');
  assert.deepEqual(same.lineup, before);
});
