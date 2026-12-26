import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchSimulation } from '../src/match-simulation.js';

const arranged = allBlocked => {
  const sim = new MatchSimulation();
  sim.start();
  for (const player of sim.state.players) {
    Object.assign(player, { x: -20, z: 30, vx: 0, vz: 0, heading: 0 });
  }
  const byId = id => sim.state.players.find(player => player.id === id);
  const carrier = byId('v4');
  Object.assign(carrier, { x: 0, z: -10 });
  Object.assign(byId('v1'), { x: 0, z: 6 });
  Object.assign(byId('v2'), { x: 12, z: -10 });
  Object.assign(byId('vg'), { x: 0, z: -34.5 });
  Object.assign(byId('hg'), { x: 0, z: 34.5 });
  Object.assign(byId('h1'), { x: 0, z: -2 });
  if (allBlocked) Object.assign(byId('h2'), { x: 6, z: -10 });
  Object.assign(sim.state.ball, {
    owner: carrier.id, lastTouched: carrier.id,
    x: 0, z: -9.4, y: 0.11, vx: 0, vz: 0, vy: 0,
  });
  sim._ownerAge = 4.5;
  sim._previousOwner = carrier.id;
  sim._kickLock = 0;
  sim._restartProtection = 0;
  return { sim, carrier };
};

test('proposal: unsafe lanes remain rejected after 4.2 seconds and carrying continues', () => {
  const { sim, carrier } = arranged(true);
  assert.equal(sim._chooseAiPass(carrier), null);
  const passes = sim.state.stats.teams.away.passes;
  const beforeZ = carrier.z;
  sim._aiPossession(carrier, 1 / 120);
  assert.equal(sim.state.stats.teams.away.passes, passes);
  assert.equal(sim.state.ball.owner, carrier.id);
  assert.ok(carrier.z > beforeZ);
  assert.ok(carrier.vz > 0);
});

test('proposal: a blocked forward lane and safe side lane produce a physical side pass', () => {
  const { sim, carrier } = arranged(false);
  assert.equal(sim._chooseAiPass(carrier)?.id, 'v2');
  const passes = sim.state.stats.teams.away.passes;
  sim._aiPossession(carrier, 1 / 120);
  assert.equal(sim.state.stats.teams.away.passes, passes + 1);
  assert.equal(sim.state.ball.owner, null);
  assert.equal(sim._kickInfo.type, 'pass');
  assert.equal(sim._kickInfo.to, 'v2');
  assert.ok(sim.state.ball.vx > 0);
  assert.equal(carrier.contact.kind, 'pass');
});
