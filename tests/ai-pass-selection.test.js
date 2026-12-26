import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_PASS_KICK, chooseAiPass, evaluateAiPasses, projectAiPass } from '../src/ai-pass-selection.js';
import { MatchSimulation } from '../src/match-simulation.js';

const player = (id, x, z, overrides = {}) => ({ id, x, z, vx: 0, vz: 0, ...overrides });
const scene = overrides => ({
  ball: { x: 0, z: 0 },
  passer: player('passer', 0, 0),
  candidates: [player('forward', 0, 16), player('side', 12, 0)],
  opponents: [],
  attackDirection: 1,
  ...overrides,
});
const freezeTree = value => {
  if (value && typeof value === 'object') {
    for (const nested of Object.values(value)) freezeTree(nested);
    Object.freeze(value);
  }
  return value;
};
const reflect = snapshot => {
  const entity = value => ({ ...value, z: -value.z, ...(value.vz == null ? {} : { vz: -value.vz }) });
  return {
    ...snapshot,
    ball: entity(snapshot.ball),
    passer: entity(snapshot.passer),
    candidates: snapshot.candidates.map(entity),
    opponents: snapshot.opponents.map(entity),
    attackDirection: -snapshot.attackDirection,
  };
};

test('AI selects an open side pass when the forward lane is blocked', () => {
  const snapshot = scene({ opponents: [player('defender', 0, 8)] });
  assert.equal(chooseAiPass(snapshot), 'side');
  const assessments = evaluateAiPasses(snapshot);
  assert.equal(assessments.find(pass => pass.receiverId === 'forward').safe, false);
  assert.equal(assessments.find(pass => pass.receiverId === 'side').safe, true);
});

test('AI returns null when every pass is unsafe so the caller can keep dribbling', () => {
  const snapshot = scene({ opponents: [player('front-blocker', 0, 8), player('side-blocker', 6, 0)] });
  assert.equal(chooseAiPass(snapshot), null);
  const assessments = evaluateAiPasses(snapshot);
  assert.equal(assessments.length, 2);
  assert.ok(assessments.every(pass => !pass.safe));
});

test('a defender moving into the lane has less interception margin than one moving away', () => {
  const snapshot = scene({ candidates: [player('receiver', 0, 18)] });
  const incoming = evaluateAiPasses({ ...snapshot, opponents: [player('defender', 3, 9, { vx: -4 })] })[0];
  const outgoing = evaluateAiPasses({ ...snapshot, opponents: [player('defender', 3, 9, { vx: 4 })] })[0];
  assert.ok(incoming.interceptionMargin < outgoing.interceptionMargin - 0.5,
    'the assessment must account for defender momentum, not only current lane distance');
});

test('a receiver running toward a marked target makes a previously open lane unsafe', () => {
  const snapshot = scene({
    candidates: [player('receiver', 0, 16)],
    opponents: [player('marker', 1.74, 16, { maxSpeed: 0, controlRadius: 0.5 })],
  });
  assert.equal(chooseAiPass(snapshot), 'receiver');
  assert.equal(chooseAiPass({ ...snapshot, candidates: [player('receiver', 0, 16, { vx: 6 })] }), null);
});

test('receiver movement can open a route away from a defender on the old target', () => {
  const snapshot = scene({
    candidates: [player('receiver', 0, 16)],
    opponents: [player('marker', 0, 16, { maxSpeed: 0, controlRadius: 0.5 })],
  });
  assert.equal(chooseAiPass(snapshot), null);
  assert.equal(chooseAiPass({ ...snapshot, candidates: [player('receiver', 0, 16, { vx: 6 })] }), 'receiver');
});

test('interception includes the receiving endpoint, even with a stationary defender', () => {
  const snapshot = scene({
    candidates: [player('receiver', 0, 16)],
    opponents: [player('marker', 0, 16, { maxSpeed: 0 })],
  });
  assert.equal(chooseAiPass(snapshot), null);
  assert.ok(evaluateAiPasses(snapshot)[0].interceptionMargin < 0);
});

test('the interception lane starts at the ball rather than the passer', () => {
  const snapshot = scene({
    ball: { x: 1, z: 0 },
    candidates: [player('receiver', 10, 0)],
    opponents: [player('behind-release', 0, 0, { maxSpeed: 0, controlRadius: 0.2 })],
    safetyMargin: 0.1,
  });
  assert.equal(chooseAiPass(snapshot), 'receiver');
  assert.equal(chooseAiPass({ ...snapshot, ball: { x: 0, z: 0 } }), null);
});

test('equal choices use a stable receiver ID independently of input order', () => {
  const snapshot = scene({ candidates: [player('b', 10, 8), player('a', -10, 8)] });
  const reversed = { ...snapshot, candidates: [...snapshot.candidates].reverse() };
  assert.equal(chooseAiPass(snapshot), 'a');
  assert.equal(chooseAiPass(reversed), 'a');
  assert.deepEqual(evaluateAiPasses(snapshot).map(pass => pass.receiverId), ['a', 'b']);
  assert.deepEqual(evaluateAiPasses(snapshot), evaluateAiPasses(reversed));
});

test('opponent ordering and repeated evaluations do not change a decision', () => {
  const snapshot = scene({ opponents: [player('near', 0, 8, { vx: 1.1 }), player('far', -14, 11, { vz: -1.5 })] });
  const expected = evaluateAiPasses(snapshot);
  const reversed = { ...snapshot, opponents: [...snapshot.opponents].reverse() };
  assert.deepEqual(evaluateAiPasses(reversed), expected);
  assert.deepEqual(evaluateAiPasses(snapshot), expected);
  assert.equal(chooseAiPass(snapshot), chooseAiPass(reversed));
});

test('both attack directions yield symmetric choices and interception margins', () => {
  const snapshot = scene({
    ball: { x: 0.4, z: 0.2 },
    candidates: [player('forward', 0, 16, { vx: 1.8, vz: 0.6 }), player('side', 12, 1, { vz: -1 })],
    opponents: [player('near', 0.5, 8, { vx: -1, vz: 1.4 }), player('far', -15, 11, { vx: 0.8, vz: -1.2 })],
  });
  const mirrored = reflect(snapshot);
  assert.equal(chooseAiPass(snapshot), 'side');
  assert.equal(chooseAiPass(mirrored), chooseAiPass(snapshot));
  const originalAssessments = evaluateAiPasses(snapshot), mirroredAssessments = evaluateAiPasses(mirrored);
  for (let index = 0; index < originalAssessments.length; index++) {
    const original = originalAssessments[index], mirror = mirroredAssessments[index];
    assert.equal(mirror.receiverId, original.receiverId);
    assert.equal(mirror.safe, original.safe);
    assert.ok(Math.abs(mirror.interceptionMargin - original.interceptionMargin) < 1e-12);
    assert.ok(Math.abs(mirror.score - original.score) < 1e-12);
    assert.equal(mirror.target.x, original.target.x);
    assert.equal(mirror.target.z, -original.target.z);
  }
});

test('selection, assessment and projection accept deeply frozen snapshots without mutation', () => {
  const snapshot = freezeTree(scene({
    candidates: [player('side', 12, 0), player('forward', 0, 16)],
    opponents: [player('defender', 0, 8, { vx: 0.5 })],
    kick: { leadScale: 0.38 },
  }));
  const original = structuredClone(snapshot);
  assert.equal(chooseAiPass(snapshot), 'side');
  assert.equal(evaluateAiPasses(snapshot).length, 2);
  assert.ok(projectAiPass(snapshot, snapshot.candidates[0]));
  assert.deepEqual(snapshot, original);
  assert.ok(Object.isFrozen(AI_PASS_KICK));
});

test('missing velocities mean stationary participants', () => {
  const snapshot = scene({ candidates: [{ id: 'receiver', x: 12, z: 0 }], opponents: [{ x: 0, z: 9 }] });
  const explicit = {
    ...snapshot,
    candidates: snapshot.candidates.map(value => ({ ...value, vx: 0, vz: 0 })),
    opponents: snapshot.opponents.map(value => ({ ...value, vx: 0, vz: 0 })),
  };
  assert.deepEqual(evaluateAiPasses(snapshot), evaluateAiPasses(explicit));
});

test('self, keepers, invalid and out-of-range receivers are excluded', () => {
  const invalid = [
    player('passer', 10, 0),
    player('keeper', 0, 10, { role: 'keeper' }),
    player('too-near', 2.2, 0),
    player('too-far', 0, 35),
    player('nonfinite-position', NaN, 10),
    player('nonfinite-velocity', 10, 0, { vx: Infinity }),
    { x: 10, z: 0 },
  ];
  assert.deepEqual(evaluateAiPasses(scene({ candidates: invalid })), []);
  assert.equal(chooseAiPass(scene({ candidates: invalid })), null);
  assert.equal(chooseAiPass(scene({ candidates: [...invalid, player('valid', 12, 0)] })), 'valid');
  assert.equal(chooseAiPass(scene({ candidates: [] })), null);
});

test('malformed scenes and opponent data fail closed', () => {
  const cases = [
    undefined, null, {},
    scene({ ball: null }),
    scene({ ball: { x: Infinity, z: 0 } }),
    scene({ passer: null }),
    scene({ attackDirection: 0 }),
    scene({ attackDirection: NaN }),
    scene({ candidates: null }),
    scene({ opponents: null }),
    scene({ opponents: [{ x: NaN, z: 4 }] }),
    scene({ opponents: [player('defender', 0, 8, { vz: Infinity })] }),
    scene({ opponents: [player('defender', 0, 8, { maxSpeed: -1 })] }),
  ];
  for (const snapshot of cases) {
    assert.equal(chooseAiPass(snapshot), null);
    assert.deepEqual(evaluateAiPasses(snapshot), []);
  }
});

test('duplicate receiver IDs fail closed instead of producing an ambiguous target', () => {
  const snapshot = scene({ candidates: [player('duplicate', 12, 0), player('duplicate', 0, 16)] });
  assert.deepEqual(evaluateAiPasses(snapshot), []);
  assert.equal(chooseAiPass(snapshot), null);
  assert.equal(chooseAiPass({ ...snapshot, candidates: [...snapshot.candidates].reverse() }), null);
});

test('invalid kick settings and safety overrides cannot make a pass appear safe', () => {
  const overrides = [
    { kick: null },
    { kick: { leadDivisor: 0 } },
    { kick: { leadMin: 1, leadMax: 0.5 } },
    { kick: { minSpeed: 20, maxSpeed: 10 } },
    { kick: { groundDrag: -1 } },
    { kick: { rollingDeceleration: NaN } },
    { safetyMargin: -1 },
    { safetyMargin: Infinity },
  ];
  for (const override of overrides) {
    const snapshot = scene(override);
    assert.deepEqual(evaluateAiPasses(snapshot), []);
    assert.equal(chooseAiPass(snapshot), null);
  }
});

test('a degenerate release target is rejected', () => {
  const snapshot = scene({ ball: { x: 10, z: 0 }, candidates: [player('receiver', 10, 0)] });
  assert.equal(projectAiPass(snapshot, snapshot.candidates[0]), null);
  assert.equal(chooseAiPass(snapshot), null);
});

test('slower passes give opponents more interception opportunity', () => {
  const snapshot = scene({
    candidates: [player('receiver', 0, 12)],
    opponents: [player('defender', 4, 6)],
  });
  const slow = { ...snapshot, kick: { speedBase: 8, speedScale: 0, minSpeed: 8, maxSpeed: 8 } };
  const fast = { ...snapshot, kick: { speedBase: 24, speedScale: 0, minSpeed: 24, maxSpeed: 24 } };
  const slowAssessment = evaluateAiPasses(slow)[0], fastAssessment = evaluateAiPasses(fast)[0];
  assert.ok(slowAssessment.travelTime > fastAssessment.travelTime);
  assert.ok(slowAssessment.interceptionMargin < fastAssessment.interceptionMargin);
  assert.equal(chooseAiPass(slow), null);
  assert.equal(chooseAiPass(fast), 'receiver');
});

test('a kick that stops before reaching the receiver is not offered as a safe pass', () => {
  const snapshot = scene({
    candidates: [player('receiver', 0, 12)],
    kick: { speedBase: 1, speedScale: 0, minSpeed: 1, maxSpeed: 1 },
  });
  assert.equal(chooseAiPass(snapshot), null);
});

test('overflow in a finite kick configuration cannot turn a stopped pass into a safe one', () => {
  const snapshot = scene({
    candidates: [player('receiver', 0, 12)],
    kick: { rollingDeceleration: 1e308 },
  });
  assert.equal(chooseAiPass(snapshot), null);
  assert.equal(evaluateAiPasses(snapshot)[0].safe, false);
});

test('projection and speed agree with the actual error-free match pass release', () => {
  const cases = [
    { from: { x: 0, z: 0 }, ball: { x: 0.6, z: 0.2 }, to: { x: 10, z: 12, vx: 3, vz: -2 } },
    { from: { x: 0, z: 12 }, ball: { x: 0.4, z: 12.3 }, to: { x: 22.8, z: 34.3, vx: 6, vz: 4 }, clamp: { x: 23, z: 34.5 } },
    { from: { x: 0, z: -12 }, ball: { x: -0.4, z: -12.3 }, to: { x: -22.8, z: -34.3, vx: -6, vz: -4 }, clamp: { x: -23, z: -34.5 } },
  ];
  for (const example of cases) {
    const simulation = new MatchSimulation();
    simulation.start();
    const from = simulation.controlled;
    const to = simulation.state.players.find(value => value.team === from.team && value.id !== from.id && value.role !== 'keeper');
    Object.assign(from, example.from, { vx: 0, vz: 0 });
    Object.assign(to, example.to);
    from.profile = { ...from.profile, attributes: { ...from.profile.attributes, shortPassing: 99, longPassing: 99 } };
    Object.assign(simulation.state.ball, example.ball, { owner: from.id, y: 0.11, vx: 0, vy: 0, vz: 0 });
    simulation._kickLock = 0;
    const snapshot = { ball: { ...example.ball }, passer: from };
    const projected = projectAiPass(snapshot, to);
    assert.ok(projected);
    if (example.clamp) assert.deepEqual(projected.target, example.clamp);
    assert.equal(simulation._pass(from, to), true);
    const ball = simulation.state.ball, speed = Math.hypot(ball.vx, ball.vz);
    assert.ok(Math.abs(speed - projected.speed) < 1e-12);
    assert.ok(Math.abs(ball.vx / speed - (projected.target.x - example.ball.x) / projected.distance) < 1e-12);
    assert.ok(Math.abs(ball.vz / speed - (projected.target.z - example.ball.z) / projected.distance) < 1e-12);
  }
});
