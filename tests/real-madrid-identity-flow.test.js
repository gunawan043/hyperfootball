import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchSimulation } from '../src/match-simulation.js';
import { createPlayerProfile } from '../src/player-profiles.js';
import { resolveRealMadridAppearance } from '../src/real-madrid-appearance.js';

const slots = ['GK', 'CB', 'LM', 'RM', 'ST'];
function fixtureSetup() {
  return {
    schemaVersion: 1, revision: 'real-madrid-identity-fixture', catalogRevision: 1,
    teams: {
      home: { id: 'api-football:team:541', name: 'Real Madrid', shortName: 'RMA',
        source: { provider: 'api-football', label: 'Mock API roster', retrievedAt: '2026-12-28T00:00:00Z' } },
      away: { id: 'api-football:team:40', name: 'Opponent', shortName: 'OPP',
        source: { provider: 'api-football', label: 'Mock API roster', retrievedAt: '2026-12-28T00:00:00Z' } },
    },
    lineups: Object.fromEntries(['home', 'away'].map((side, sideIndex) => [
      side, slots.map((slot, index) => {
        const playerId = `api-football:player:${1000 + sideIndex * 10 + index}`;
        return { slot, playerId,
          name: slot === 'ST' ? 'Kylian Mbappé' : `${side} ${slot}`,
          number: index + 1,
          profile: createPlayerProfile({ playerId, identityKind: 'real',
            primaryPosition: slot === 'GK' ? 'GK' : null }),
        };
      }),
    ])),
  };
}

test('demo athletes never receive club appearance or manufactured provider IDs', () => {
  const game = new MatchSimulation();
  for (const p of game.state.players) {
    assert.equal(p.clubId, undefined);
    assert.equal(resolveRealMadridAppearance({ clubId: p.clubId, name: p.name }), null);
  }
});

test('5v5 roster slots preserve canonical API club and player identity through reset', () => {
  const sim = new MatchSimulation({ matchSetup: fixtureSetup() });
  const home = sim.state.players.find(p => p.id === 'h4');
  const away = sim.state.players.find(p => p.id === 'v4');
  assert.equal(home.clubId, 'api-football:team:541');
  assert.equal(home.apiPlayerId, 'api-football:player:1004');
  assert.equal(home.name, 'Kylian Mbappé');
  assert.equal(away.clubId, 'api-football:team:40');
  assert.ok(resolveRealMadridAppearance({ clubId: home.clubId, name: home.name }));
  assert.equal(resolveRealMadridAppearance({ clubId: away.clubId, name: away.name }), null);
  sim.reset();
  assert.equal(sim.state.players.find(p => p.id === 'h4').apiPlayerId, home.apiPlayerId);
});
