import test from 'node:test';
import assert from 'node:assert/strict';
import { fullMatchSetup, demoFullMatchSetup } from '../src/full-match-formations.js';
import { FullMatchSimulation } from '../src/full-match-simulation.js';

test('11v11 snapshots retain club ID and provider player ID on both starters and bench', () => {
  const squad = side => ({
    id: side === 'home' ? 'api-football:team:541' : 'api-football:team:40',
    name: side,
    players: [{ id: `api-football:player:${side === 'home' ? 101 : 201}`, name: 'Goalkeeper', primaryPosition: 'GK' },
      ...Array.from({ length: 12 }, (_, i) => ({
        id: `api-football:player:${side === 'home' ? 102 + i : 202 + i}`,
        name: `Outfield ${i}`, primaryPosition: 'ST',
      }))],
  });
  const setup = fullMatchSetup({ home: squad('home'), away: squad('away') });
  const sim = new FullMatchSimulation({ setup });
  assert.equal(sim.state.players.length, 26);
  for (const player of sim.state.players) {
    assert.equal(player.clubId, setup.teams[player.team].id);
    assert.equal(player.apiPlayerId, player.id);
  }
  const snap = sim.snapshot();
  assert.equal(snap.players[0].clubId, 'api-football:team:541');
  sim.reset();
  assert.deepEqual(sim.snapshot().players.map(p => [p.id, p.clubId, p.apiPlayerId]),
    snap.players.map(p => [p.id, p.clubId, p.apiPlayerId]));
});

test('fictional 11v11 does not invent API identities', () => {
  const sim = new FullMatchSimulation({ setup: demoFullMatchSetup() });
  assert.ok(sim.state.players.every(p => p.apiPlayerId === null));
});
