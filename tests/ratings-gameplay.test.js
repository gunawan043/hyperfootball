import test from 'node:test';
import assert from 'node:assert/strict';
import { FootballSimulation, FIELD } from '../src/simulation.js';
import { MatchSimulation, MATCH_FIELD } from '../src/match-simulation.js';

const advance = (sim, seconds, input = {}) => {
  for (let frame = 0; frame < Math.round(seconds * 120); frame++) sim.step(1 / 120, input);
};
const speed = entity => Math.hypot(entity.vx, entity.vz);
const angle = entity => Math.atan2(entity.vx, entity.vz);
const angleGap = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const ability = (player, key, value) => {
  // Change only one detailed ability. Keep OVR and every other field identical
  // to verify that gameplay consumes the ability rather than the card summary.
  player.profile = { ...player.profile, attributes: { ...player.profile.attributes, [key]: value } };
};

function isolated(Simulation, field) {
  const sim = new Simulation();
  sim.start();
  for (const [index, player] of sim.state.players.entries()) {
    player.profile = { ...player.profile, attributes: Object.fromEntries(Object.keys(player.profile.attributes).map(key => [key, 75])) };
    Object.assign(player, { x: player.team === 'home' ? -20 : 20, z: field === FIELD ? -43 + index : 25 + index, vx: 0, vz: 0 });
  }
  Object.assign(sim.controlled, { x: 0, z: field === FIELD ? -20 : 0, vx: 0, vz: 0, heading: Math.PI, stamina: 1 });
  Object.assign(sim.state.ball, { x: sim.controlled.x, z: sim.controlled.z - 0.6, y: field.ballRadius, vx: 0, vy: 0, vz: 0, owner: sim.controlled.id, lastTouched: sim.controlled.id });
  return sim;
}

for (const [label, Simulation, field] of [['training', FootballSimulation, FIELD], ['match', MatchSimulation, MATCH_FIELD]]) {
  test(`${label}: sprint speed and acceleration produce distinct running outcomes`, () => {
    const slow = isolated(Simulation, field), fast = isolated(Simulation, field);
    ability(slow.controlled, 'sprintSpeed', 35); ability(fast.controlled, 'sprintSpeed', 95);
    advance(slow, 1.2, { moveX: 1, sprint: true }); advance(fast, 1.2, { moveX: 1, sprint: true });
    assert.ok(speed(fast.controlled) > speed(slow.controlled) + 0.9);
    assert.ok(fast.controlled.x > slow.controlled.x + 0.7);

    const gradual = isolated(Simulation, field), explosive = isolated(Simulation, field);
    ability(gradual.controlled, 'acceleration', 35); ability(explosive.controlled, 'acceleration', 95);
    advance(gradual, 0.25, { moveX: 1, sprint: true }); advance(explosive, 0.25, { moveX: 1, sprint: true });
    assert.ok(speed(explosive.controlled) > speed(gradual.controlled) + 0.5);
    assert.ok(explosive.controlled.x > gradual.controlled.x + 0.05);
  });

  test(`${label}: agility changes turning and stamina changes sprint endurance`, () => {
    const stiff = isolated(Simulation, field), agile = isolated(Simulation, field);
    ability(stiff.controlled, 'agility', 35); ability(agile.controlled, 'agility', 95);
    advance(stiff, 0.2, { moveX: 1 }); advance(agile, 0.2, { moveX: 1 });
    assert.ok(angleGap(agile.controlled.heading, Math.PI / 2) < angleGap(stiff.controlled.heading, Math.PI / 2) - 0.1);

    const tired = isolated(Simulation, field), enduring = isolated(Simulation, field);
    ability(tired.controlled, 'stamina', 35); ability(enduring.controlled, 'stamina', 95);
    advance(tired, 1, { moveX: 1, sprint: true }); advance(enduring, 1, { moveX: 1, sprint: true });
    assert.ok(enduring.controlled.stamina > tired.controlled.stamina + 0.03);
    assert.ok(Math.abs(enduring.controlled.x - tired.controlled.x) < 1e-9, 'endurance does not silently change fresh running speed');
  });

  const pass = (rating, long = false) => {
    const sim = isolated(Simulation, field);
    const receiver = sim.state.players.find(player => player.team === 'home' && player.role !== 'keeper' && player.id !== sim.controlled.id);
    Object.assign(receiver, { x: long ? 22 : 12, z: sim.controlled.z, vx: 0, vz: 0 });
    Object.assign(sim.controlled, { heading: Math.PI / 2 });
    Object.assign(sim.state.ball, { x: 0.6, z: sim.controlled.z });
    ability(sim.controlled, long ? 'longPassing' : 'shortPassing', rating);
    sim.step(1 / 120, { passPressed: true });
    assert.equal(sim.state.stats.passes, 1);
    assert.equal(sim.state.ball.owner, null);
    return sim;
  };

  test(`${label}: short and long passing accuracy reduce release dispersion`, () => {
    for (const long of [false, true]) {
      const exact = pass(99, long), accurate = pass(95, long), inaccurate = pass(35, long);
      assert.ok(angleGap(angle(accurate.state.ball), angle(exact.state.ball)) < angleGap(angle(inaccurate.state.ball), angle(exact.state.ball)) * 0.1);
      assert.ok(Math.abs(speed(accurate.state.ball) - speed(inaccurate.state.ball)) < 1e-9, 'accuracy changes direction, not pass strength');
    }
  });

  const shot = (key, value) => {
    const sim = isolated(Simulation, field), player = sim.controlled;
    Object.assign(player, { x: 0, z: field.goalZ + 24, vx: 0, vz: 0 });
    Object.assign(sim.state.ball, { x: 0, z: player.z - 0.6 });
    const keeper = sim.state.players.find(p => p.team === 'away' && p.role === 'keeper');
    Object.assign(keeper, { x: 0, z: field.goalZ + (field === FIELD ? 1.15 : 1.45), vx: 0, vz: 0 });
    ability(key.startsWith('gk') ? keeper : player, key, value);
    sim.state.charge = 0.4;
    sim.step(1 / 120, { shootReleased: true, aimX: 0.8 });
    assert.equal(sim.state.stats.shots, 1);
    return sim;
  };

  test(`${label}: finishing affects placement while shot power affects ball speed`, () => {
    const exact = shot('finishing', 99), accurate = shot('finishing', 95), inaccurate = shot('finishing', 35);
    assert.ok(angleGap(angle(accurate.state.ball), angle(exact.state.ball)) < angleGap(angle(inaccurate.state.ball), angle(exact.state.ball)));
    const weak = shot('shotPower', 35), strong = shot('shotPower', 95);
    assert.ok(speed(strong.state.ball) > speed(weak.state.ball) + 3);
    assert.ok(angleGap(angle(strong.state.ball), angle(weak.state.ball)) < 1e-9, 'power does not change aim');
  });

  test(`${label}: ball control cushions the same incoming pass without teleporting it`, () => {
    const receive = value => {
      const sim = isolated(Simulation, field);
      ability(sim.controlled, 'ballControl', value);
      Object.assign(sim.state.ball, { owner: null, x: 0, z: sim.controlled.z - 0.65, vz: 18 });
      sim.step(1 / 120);
      assert.equal(sim.state.lastTouch?.playerId, sim.controlled.id);
      return sim;
    };
    const heavy = receive(35), clean = receive(95);
    assert.ok(clean.state.lastTouch.outgoingSpeed < heavy.state.lastTouch.outgoingSpeed - 1);
    assert.deepEqual([clean.state.ball.x, clean.state.ball.y, clean.state.ball.z], [heavy.state.ball.x, heavy.state.ball.y, heavy.state.ball.z]);
    assert.equal(clean.state.ball.owner, clean.controlled.id);
  });

  test(`${label}: better dribbling keeps a controlled carrying touch closer`, () => {
    const loose = isolated(Simulation, field), close = isolated(Simulation, field);
    ability(loose.controlled, 'dribbling', 35); ability(close.controlled, 'dribbling', 95);
    // Both start already moving so the test compares a carrying touch rather
    // than differences in acceleration or a first reception.
    for (const sim of [loose, close]) {
      Object.assign(sim.controlled, { vx: 0, vz: -4, heading: Math.PI });
      Object.assign(sim.state.ball, { x: 0, z: sim.controlled.z - 0.4, vx: 0, vz: -4 });
      sim.step(1 / 120, { moveZ: -1 });
    }
    assert.ok(speed(close.state.ball) < speed(loose.state.ball) - 0.4);
    assert.ok(Math.abs(speed(close.controlled) - speed(loose.controlled)) < 1e-9, 'touch quality does not change athlete speed');
  });

  test(`${label}: goalkeeper reflexes change reaction to the same shot`, () => {
    const slow = shot('gkReflexes', 35), quick = shot('gkReflexes', 95);
    advance(slow, 0.31); advance(quick, 0.31);
    const keeper = sim => sim.state.players.find(player => player.team === 'away' && player.role === 'keeper');
    assert.ok(keeper(quick).x > keeper(slow).x + 0.04);
    assert.ok(keeper(quick).vx > keeper(slow).vx + 0.3);
    assert.equal(quick.state.stats.saves, 0, 'comparison happens before the shot reaches the keeper');
  });

  test(`${label}: goalkeeper diving ability changes whether a marginal shot is reached`, () => {
    const attempt = value => {
      const sim = isolated(Simulation, field);
      const keeper = sim.state.players.find(player => player.team === 'away' && player.role === 'keeper');
      Object.assign(keeper, { x: 0, z: field.goalZ + (field === FIELD ? 1.15 : 1.45), vx: 0, vz: 0, action: 'dive', actionTimer: 0.3, diveDirection: 1 });
      ability(keeper, 'gkDiving', value);
      Object.assign(sim.state.ball, { owner: null, lastTouched: sim.controlled.id, x: 1, z: keeper.z + 0.1, vx: 0, vz: -24, y: 0.7 });
      sim.step(1 / 120);
      return sim;
    };
    const missed = attempt(35), reached = attempt(95);
    const keeperId = field === FIELD ? 'k1' : 'vg';
    assert.notEqual(missed.state.ball.lastTouched, keeperId);
    assert.equal(reached.state.ball.lastTouched, keeperId);
  });
}

test('tackling ability changes the outcome at the edge of a standing tackle', () => {
  const attempt = value => {
    const sim = isolated(MatchSimulation, MATCH_FIELD);
    advance(sim, 0.6);
    const player = sim.controlled, opponent = sim.state.players.find(p => p.id === 'v4');
    Object.assign(player, { x: 0, z: 0, vx: 0, vz: 0, heading: Math.PI });
    Object.assign(opponent, { x: 0, z: -1.8, vx: 0, vz: 0, heading: 0 });
    Object.assign(sim.state.ball, { owner: opponent.id, lastTouched: opponent.id, x: 0, z: -1.32, vx: 0, vy: 0, vz: 0, y: 0.11 });
    ability(player, 'tackling', value);
    sim.step(1 / 120, { tacklePressed: true });
    return sim;
  };
  const weak = attempt(35), strong = attempt(95);
  assert.equal(weak.state.stats.teams.home.tackles, 0);
  assert.equal(strong.state.stats.teams.home.tackles, 1);
  assert.equal(strong.state.ball.owner, strong.controlled.id);
});
