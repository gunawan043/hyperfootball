import test from 'node:test';
import assert from 'node:assert/strict';
import { FullMatchSimulation } from '../src/full-match-simulation.js';
import { demoFullMatchSetup } from '../src/full-match-formations.js';
import { stateFingerprint } from '../src/full-match-sync.js';

const make = () => new FullMatchSimulation({
  setup: demoFullMatchSetup(), duration: 540, localMultiplayer: true,
});

test('11v11 fixture reset reproduces an entirely new state and event IDs', () => {
  const simulation = make();
  const original = make();
  assert.equal(simulation.start(), true);
  assert.equal(simulation.announceAddedTime(12), true);
  simulation.step(1 / 30, {
    home: { moveX: 0.3, passPressed: true },
    away: { moveX: -0.4, switchPressed: true },
  });
  simulation._stop('throw-in', 'away', { x: 33, z: 0 }, 'Test stoppage');
  simulation.continuePlay();
  simulation.step(1 / 30, {});
  assert.notEqual(stateFingerprint(simulation.snapshot()), stateFingerprint(original.snapshot()));
  assert.ok(simulation.state.events.some(e => e.id > 1));

  simulation.reset();
  assert.deepEqual(simulation.snapshot(), original.snapshot(),
    'new fixture must reset score, match clock, event ledger and IDs together');
  assert.equal(stateFingerprint(simulation.snapshot()), stateFingerprint(original.snapshot()));

  simulation.start();
  original.start();
  assert.deepEqual(simulation.snapshot(), original.snapshot(),
    'the first kickoff must have the same referee event identifier');
  assert.equal(simulation.state.lastEvent.id, 2);
});

test('replayed 11v11 input frames have identical fingerprints after reset', () => {
  const replay = make();
  const fresh = make();
  const inputs = Array.from({ length: 120 }, (_, frame) => ({
    home: { moveX: frame % 4 === 0 ? 0.5 : -0.2, moveZ: 0.1, sprint: frame % 10 < 5 },
    away: { moveX: -0.2, moveZ: frame % 6 === 0 ? 0.3 : 0 },
  }));

  replay.start();
  for (const input of inputs) replay.step(1 / 60, input);
  replay.reset();
  replay.start();
  fresh.start();
  assert.equal(stateFingerprint(replay.state), stateFingerprint(fresh.state));
  for (const input of inputs) {
    replay.step(1 / 60, input);
    fresh.step(1 / 60, input);
    assert.equal(stateFingerprint(replay.state), stateFingerprint(fresh.state),
      'reset and clean-run simulations must stay lockstep-identical');
  }
});
