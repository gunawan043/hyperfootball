import test from 'node:test';
import assert from 'node:assert/strict';
import { fullMatchVisualRoster, fullMatchMarkingVertices } from '../src/full-match-3d-renderer.js';
import { FullMatchSimulation } from '../src/full-match-simulation.js';
import { demoFullMatchSetup, fullMatchSetup, FULL_FIELD } from '../src/full-match-formations.js';
import { resolveRealMadridAppearance } from '../src/real-madrid-appearance.js';

test('3D pitch marking geometry is finite, within full-size pitch coordinates', () => {
  const values = fullMatchMarkingVertices();
  assert.equal(values.length % 6, 0);
  assert.ok(values.length > 800);
  assert.ok(values.every(Number.isFinite));
  for (let i = 0; i < values.length; i += 3) {
    assert.ok(Math.abs(values[i]) <= FULL_FIELD.width / 2 + 0.001);
    assert.ok(Math.abs(values[i + 2]) <= FULL_FIELD.length / 2 + 0.001);
    assert.ok(values[i + 1] >= 0 && values[i + 1] <= 0.04);
  }
});

test('3D visual adapter uses only the 22 authoritative active athletes', () => {
  const sim = new FullMatchSimulation({ setup: demoFullMatchSetup() });
  const original = sim.snapshot();
  const shown = fullMatchVisualRoster(sim.state);
  assert.equal(shown.length, 22);
  assert.equal(new Set(shown.map(player => player.id)).size, 22);
  assert.equal(shown.filter(player => player.team === 'home').length, 11);
  assert.equal(shown.filter(player => player.team === 'away').length, 11);
  assert.ok(shown.every(player => player.apiPlayerId === null));
  assert.deepEqual(sim.snapshot(), original, 'render adapter never mutates gameplay');
  const inactive = sim.state.players.find(player => player.bench);
  assert.ok(inactive);
  assert.ok(!shown.find(player => player.id === inactive.id));
  sim.state.players.find(player => player.active && player.team === 'home').discipline.red = true;
  assert.equal(fullMatchVisualRoster(sim.state).length, 21);
});

test('3D visual adapter preserves real-club identity and Mbappé preset when API roster is selected', () => {
  const club = (id, name) => ({
    id, name,
    players: [
      { id: 'api-football:player:' + (id.includes('541') ? 1001 : 2001), name: 'Keeper', primaryPosition: 'GK' },
      ...Array.from({ length: 13 }, (_, i) => ({
        id: 'api-football:player:' + ((id.includes('541') ? 1100 : 2100) + i),
        name: id.includes('541') && i === 0 ? 'Kylian Mbappé' : name + ' Player ' + i,
        primaryPosition: 'ST',
      })),
    ],
  });
  const setup = fullMatchSetup({
    home: club('api-football:team:541', 'Real Madrid'),
    away: club('api-football:team:40', 'Other Club'),
  });
  const sim = new FullMatchSimulation({ setup });
  const players = fullMatchVisualRoster(sim.state);
  assert.equal(players.length, 22);
  assert.equal(players.filter(p => p.clubId === 'api-football:team:541').length, 11);
  const player = players.find(p => p.name === 'Kylian Mbappé');
  assert.ok(player);
  assert.equal(player.clubId, 'api-football:team:541');
  assert.ok(player.apiPlayerId.startsWith('api-football:player:'));
  assert.ok(resolveRealMadridAppearance(player));
  assert.equal(resolveRealMadridAppearance({ ...player, clubId: 'api-football:team:40' }), null);
});
