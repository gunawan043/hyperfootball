import test from 'node:test';
import assert from 'node:assert/strict';
import { ReplayBuffer, ReplayPlayback } from '../src/replay.js';
import { FootballSimulation } from '../src/simulation.js';

const stateAt = (x = 0) => ({
  phase: 'playing', elapsed: x, attemptTime: x, controlledId: 'a1', charge: 0,
  players: [
    { id: 'a1', name: 'ARDI', x, y: 0, z: -25, vx: 2, vy: 0, vz: -1, heading: 0, action: 'run', actionTimer: 0, stamina: 1, animationPhase: x * 4 },
    { id: 'a2', name: 'RAKA', x: 10 + x, z: -30, vx: 0, vz: 0, heading: 0, action: 'idle', actionTimer: 0 },
  ],
  ball: { x: x + 0.5, y: 0.11, z: -25.5, vx: 2, vy: 0, vz: -1, owner: 'a1', lastTouched: 'a1' },
  stats: { goals: 0, shots: 0, completedPasses: 0 },
  lastEvent: { id: 1, type: 'start', text: 'Mulai.' },
  lastTouch: null, result: null, scenario: 'combination',
});
const twoFrames = (first = stateAt(0), second = stateAt(1)) => ({
  frames: [{ time: 0, state: first }, { time: 1, state: second }], duration: 1, metadata: {},
});
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} is not close to ${expected}`);

test('buffer snapshots, returned clips, and playback samples never alias live state', () => {
  const buffer = new ReplayBuffer();
  const live = stateAt(0);
  buffer.capture(live, 1 / 30);
  live.players[0].x = 2;
  live.stats.goals = 1;
  live.lastTouch = { quality: 'clean', playerId: 'a1' };
  buffer.capture(live, 1 / 30);
  const clip = buffer.createClip();
  assert.equal(clip.frames[0].state.players[0].x, 0);
  assert.equal(clip.frames[0].state.stats.goals, 0);
  clip.frames[0].state.players[0].x = 1000;
  assert.equal(buffer.createClip().frames[0].state.players[0].x, 0);
  const playback = new ReplayPlayback(buffer.createClip());
  const sample = playback.sample();
  sample.players[0].x = 999;
  sample.stats.goals = 999;
  assert.equal(playback.sample().players[0].x, 0);
  assert.equal(live.players[0].x, 2);
  assert.equal(live.stats.goals, 1);
  buffer.clear();
  assert.equal(clip.frames[1].state.lastTouch.quality, 'clean');
});

test('rolling recording stays bounded and clips exactly the requested interval', () => {
  const buffer = new ReplayBuffer({ seconds: 7, sampleRate: 30 });
  for (let frame = 0; frame < 60 * 120; frame++) buffer.capture(stateAt(frame / 60), 1 / 60);
  assert.ok(buffer.frameCount <= 212);
  assert.ok(buffer.duration <= 7);
  const clip = buffer.createClip({ seconds: 6.5 });
  near(clip.duration, 6.5);
  assert.equal(clip.frames[0].time, 0);
  near(clip.frames.at(-1).time, 6.5);
  near(clip.frames.at(-1).state.players[0].x, 7199 / 60);
  near(clip.frames[0].state.players[0].x, 7199 / 60 - 6.5);
  for (let i = 1; i < clip.frames.length; i++) assert.ok(clip.frames[i].time > clip.frames[i - 1].time);
});

test('a fresh tail preserves a goal recorded between scheduled samples', () => {
  const buffer = new ReplayBuffer({ sampleRate: 10 });
  buffer.capture(stateAt(0), 1 / 60);
  const finalState = stateAt(0.1);
  finalState.phase = 'result';
  finalState.result = { kind: 'goal', title: 'GOL!' };
  finalState.stats.goals = 1;
  buffer.capture(finalState, 1 / 60);
  assert.equal(buffer.frameCount, 1);
  const clip = buffer.createClip();
  assert.equal(clip.frames.length, 2);
  assert.equal(clip.frames.at(-1).state.result.kind, 'goal');
  assert.equal(clip.metadata.goal, true);
  assert.equal(clip.metadata.scorer, 'ARDI');
  assert.equal(clip.metadata.scorerId, 'a1');
});

test('positions and velocities interpolate while IDs, events, and statistics stay discrete', () => {
  const from = stateAt(0), to = stateAt(2);
  to.players.reverse();
  to.ball.vx = 10;
  to.ball.owner = 'a2';
  to.controlledId = 'a2';
  to.stats.goals = 1;
  to.lastEvent = { id: 2, type: 'goal', text: 'GOL!' };
  const playback = new ReplayPlayback(twoFrames(from, to));
  const sample = playback.seek(0.25);
  near(sample.players.find(p => p.id === 'a1').x, 0.5);
  near(sample.ball.x, 1);
  near(sample.ball.vx, 4);
  near(sample.elapsed, 0.5);
  assert.equal(sample.controlledId, 'a1');
  assert.equal(sample.ball.owner, 'a1');
  assert.equal(sample.stats.goals, 0);
  assert.equal(sample.lastEvent.type, 'start');
  assert.equal(sample.phase, 'replay');
  assert.equal(playback.seek(1).stats.goals, 1);
  assert.equal(playback.sample().controlledId, 'a2');
});

test('match clocks interpolate while score, team statistics, and goal events stay discrete', () => {
  const from = stateAt(0), to = stateAt(2);
  Object.assign(from, {
    mode: 'match', score: { home: 0, away: 0 },
    match: { duration: 180, remaining: 180, kickoffTeam: 'home', finished: false },
  });
  Object.assign(to, {
    mode: 'match', score: { home: 0, away: 1 },
    match: { duration: 180, remaining: 178, kickoffTeam: 'home', finished: false },
    result: { kind: 'goal', team: 'away', goalZ: 36, scorerId: 'a2' },
  });
  from.stats.teams = { home: { shots: 1 }, away: { shots: 0 } };
  to.stats.teams = { home: { shots: 1 }, away: { shots: 1 } };
  to.stats.goals = 1;
  const playback = new ReplayPlayback(twoFrames(from, to));
  const beforeGoal = playback.seek(0.5);
  near(beforeGoal.match.remaining, 179);
  assert.deepEqual(beforeGoal.score, { home: 0, away: 0 });
  assert.equal(beforeGoal.stats.teams.away.shots, 0);
  assert.equal(beforeGoal.result, null);
  const atGoal = playback.seek(1);
  assert.deepEqual(atGoal.score, { home: 0, away: 1 });
  assert.equal(atGoal.stats.teams.away.shots, 1);
  assert.equal(atGoal.result.team, 'away');
});

test('goal metadata keeps each goal end and scoring team independently of the last touch', () => {
  const cases = [
    { team: 'home', goalZ: -36, scorerId: 'a1', lastTouched: 'a2', scorer: 'ARDI' },
    { team: 'away', goalZ: 36, scorerId: 'a2', lastTouched: 'a1', scorer: 'RAKA' },
    { team: 'home', goalZ: -36, scorerId: 'a2', lastTouched: 'a1', scorer: 'RAKA' },
  ];
  for (const goal of cases) {
    const buffer = new ReplayBuffer();
    const before = stateAt(0);
    before.players[0].team = 'home';
    before.players[1].team = 'away';
    before.ball.owner = null;
    before.ball.vx = 10;
    before.ball.vz = goal.goalZ < 0 ? -20 : 20;
    before.lastEvent = { id: 2, type: 'shot', team: goal.team };
    buffer.capture(before, 0.1);
    const after = structuredClone(before);
    after.result = { kind: 'goal', ...goal };
    after.ball.lastTouched = goal.lastTouched;
    after.lastEvent = { id: 3, type: 'goal' };
    after.stats.goals = 1;
    buffer.capture(after, 0.2);
    const { metadata } = buffer.createClip();
    assert.equal(metadata.scoringTeam, goal.team);
    assert.equal(metadata.goalZ, goal.goalZ);
    assert.equal(metadata.scorerId, goal.scorerId);
    assert.equal(metadata.scorer, goal.scorer);
    near(metadata.goalTime, 0.2);
    assert.equal(metadata.shotSpeedKmh, 80.5);
  }
});

test('heading crosses the short arc at pi while recorded gait fields interpolate linearly', () => {
  const from = stateAt(0), to = stateAt(1);
  from.players[0].heading = 179 * Math.PI / 180;
  to.players[0].heading = -179 * Math.PI / 180;
  from.players[0].animationPhase = 19 * Math.PI;
  to.players[0].animationPhase = 21 * Math.PI;
  from.players[0].animationSpeed = 2;
  to.players[0].animationSpeed = 6;
  const sample = new ReplayPlayback(twoFrames(from, to)).seek(0.5);
  near(Math.abs(sample.players[0].heading), Math.PI);
  near(sample.players[0].animationPhase, 20 * Math.PI);
  near(sample.players[0].animationSpeed, 4);
});

test('receive and kick action timers never blend across different action meanings', () => {
  const from = stateAt(0), to = stateAt(1);
  Object.assign(from.players[0], { action: 'receive', actionTimer: 0.3 });
  Object.assign(to.players[0], { action: 'kick', actionTimer: 0.38 });
  const playback = new ReplayPlayback(twoFrames(from, to));
  assert.equal(playback.seek(0.9).players[0].action, 'receive');
  assert.equal(playback.sample().players[0].actionTimer, 0.3);
  assert.equal(playback.seek(1).players[0].action, 'kick');
  to.players[0].action = 'receive';
  to.players[0].actionTimer = 0.1;
  near(new ReplayPlayback(twoFrames(from, to)).seek(0.5).players[0].actionTimer, 0.2);
});

const recordedMotion = (x = 0, epoch = 1) => ({
  epoch, state: x ? 'brake' : 'run', leanForward: 0.1 + x * 0.1, leanSide: -0.2 + x * 0.1,
  turnRate: x, brake: x / 4, drive: 1 - x / 4, speed: 2 + x, recovery: x / 10,
  previousX: x, intentX: x,
  feet: {
    left: { x, y: 0, z: -25, plant: 1 - x / 4, plantId: x ? 8 : 7, stance: !x, heading: (x ? -179 : 179) * Math.PI / 180, anchorX: x },
    right: { x: x + 0.2, y: x / 10, z: -24.8, plant: x / 4, plantId: 3, stance: false, heading: 0, anchorX: x + 0.2 },
  },
});
const recordedContact = (overrides = {}) => ({
  id: 3, kind: 'shot', foot: 1, age: 0.02, duration: 0.38,
  x: 0.2, y: 0.11, z: -25.6, heading: 179 * Math.PI / 180, power: 0.7,
  supportX: -0.2, supportZ: -25, supportHeading: Math.PI,
  ...overrides,
});

test('recorded lean, foot placement and an existing contact interpolate without sharing nested state', () => {
  const from = stateAt(0), to = stateAt(2);
  Object.assign(from.players[0], { motion: recordedMotion(0), contact: recordedContact(), action: 'kick', actionTimer: 0.36 });
  Object.assign(to.players[0], { motion: recordedMotion(2), contact: recordedContact({ age: 0.22, heading: -179 * Math.PI / 180 }), action: 'kick', actionTimer: 0.16 });
  const playback = new ReplayPlayback(twoFrames(from, to));
  const sample = playback.seek(0.5).players[0];
  near(sample.motion.leanForward, 0.2);
  near(sample.motion.leanSide, -0.1);
  near(sample.motion.feet.left.x, 1);
  near(sample.motion.feet.left.plant, 0.75);
  near(Math.abs(sample.motion.feet.left.heading), Math.PI);
  near(sample.motion.feet.right.y, 0.1);
  assert.equal(sample.motion.state, 'run');
  assert.equal(sample.motion.feet.left.plantId, 7);
  assert.equal(sample.motion.feet.left.stance, true);
  assert.equal(sample.motion.feet.left.anchorX, 0);
  near(sample.contact.age, 0.12);
  near(Math.abs(sample.contact.heading), Math.PI);
  near(sample.actionTimer, 0.26);
  assert.equal(sample.contact.supportX, -0.2);
  const recorded = structuredClone(sample);
  sample.motion.feet.left.x = 999;
  sample.contact.supportX = 999;
  playback.seek(1);
  assert.deepEqual(playback.seek(0.5).players[0], recorded, 'rewind restores detached nested state exactly');
  assert.equal(from.players[0].motion.feet.left.x, 0);
  assert.equal(to.players[0].contact.supportX, -0.2);
});

test('a future strike, different contact foot, or expired event never blends into the earlier impact', () => {
  for (const change of [{ id: 4 }, { kind: 'pass' }, { foot: -1 }]) {
    const from = stateAt(0), to = stateAt(1);
    Object.assign(from.players[0], { contact: recordedContact(), action: 'kick', actionTimer: 0.08 });
    Object.assign(to.players[0], { contact: recordedContact({ ...change, age: 0.01, x: 12 }), action: 'kick', actionTimer: 0.37 });
    const playback = new ReplayPlayback(twoFrames(from, to));
    assert.deepEqual(playback.seek(0.9).players[0].contact, from.players[0].contact);
    assert.equal(playback.sample().players[0].actionTimer, 0.08);
    assert.deepEqual(playback.seek(1).players[0].contact, to.players[0].contact);
  }
  const from = stateAt(0), to = stateAt(1);
  from.players[0].contact = null;
  to.players[0].contact = recordedContact();
  assert.equal(new ReplayPlayback(twoFrames(from, to)).seek(0.9).players[0].contact, null);
  from.players[0].contact = recordedContact({ age: 0.37 });
  to.players[0].contact = null;
  assert.equal(new ReplayPlayback(twoFrames(from, to)).seek(0.9).players[0].contact.age, 0.37);
});

test('motion epochs and attempt restarts never interpolate a player or ball through a reset teleport', () => {
  const from = stateAt(0), to = stateAt(20);
  from.players[0].motion = recordedMotion(0, 4);
  to.players[0].motion = recordedMotion(20, 5);
  const playback = new ReplayPlayback(twoFrames(from, to));
  assert.equal(playback.seek(0.5).players[0].x, 0);
  assert.deepEqual(playback.sample().players[0].motion, from.players[0].motion);
  assert.equal(playback.seek(1).players[0].x, 20);
  from.stats.attempts = 2;
  to.stats.attempts = 3;
  to.attemptTime = 0;
  const beforeReset = new ReplayPlayback(twoFrames(from, to)).seek(0.9);
  assert.equal(beforeReset.ball.x, from.ball.x);
  assert.equal(beforeReset.players[1].x, from.players[1].x);
  assert.equal(beforeReset.stats.attempts, 2);
});

test('the replay contact shortcut selects the latest scorer shot at a frame that already contains its pose', () => {
  const buffer = new ReplayBuffer({ sampleRate: 10 });
  for (let i = 0; i <= 9; i++) {
    const state = stateAt(i / 10);
    state.players[0].contact = i === 1 ? recordedContact({ id: 1, age: 0.02 })
      : i >= 3 && i <= 5 ? recordedContact({ id: 2, age: 0.02 + (i - 3) / 10 })
      : i >= 6 && i <= 7 ? recordedContact({ id: 3, kind: 'pass', age: 0.02 + (i - 6) / 10 }) : null;
    state.players[1].contact = recordedContact({ id: 99, age: 0.02 });
    if (i >= 8) { state.stats.goals = 1; state.result = { kind: 'goal', scorerId: 'a1' }; }
    buffer.capture(state, 0.1);
  }
  const clip = buffer.createClip();
  near(clip.metadata.contactTime, 0.3);
  assert.equal(clip.metadata.contactPlayerId, 'a1');
  assert.equal(clip.metadata.contactKind, 'shot');
  const playback = new ReplayPlayback(clip);
  assert.equal(playback.seek(clip.metadata.contactTime).players[0].contact.id, 2);
  assert.notEqual(playback.seek(clip.metadata.contactTime - 0.001).players[0].contact?.id, 2);
});

test('contact shortcuts support a recorded pass but do not invent a clipped impact or another scorer contact', () => {
  for (const mode of ['pass', 'clipped', 'different-scorer', 'no-goal']) {
    const buffer = new ReplayBuffer({ sampleRate: 10 });
    for (let i = 0; i <= 5; i++) {
      const state = stateAt(i / 10);
      state.players[0].contact = mode === 'clipped'
        ? recordedContact({ age: 0.6 + i / 10 })
        : i >= 2 ? recordedContact({ kind: mode === 'pass' ? 'pass' : 'shot', age: 0.01 + (i - 2) / 10 }) : null;
      if (i === 5 && mode !== 'no-goal') state.result = { kind: 'goal', scorerId: mode === 'different-scorer' ? 'a2' : 'a1' };
      buffer.capture(state, 0.1);
    }
    const metadata = buffer.createClip().metadata;
    if (mode === 'pass') { near(metadata.contactTime, 0.2); assert.equal(metadata.contactKind, 'pass'); }
    else { assert.equal(metadata.contactTime, null, mode); assert.equal(metadata.contactPlayerId, null, mode); }
  }
});

test('speed, pause, seek boundaries, and replaying after the end use recorded time', () => {
  const playback = new ReplayPlayback(twoFrames());
  playback.advance(0.4);
  near(playback.time, 0.2);
  playback.pause();
  playback.advance(1);
  near(playback.time, 0.2);
  assert.equal(playback.setSpeed(0.25), true);
  assert.equal(playback.setSpeed(0.7), false);
  playback.resume();
  playback.advance(0.4);
  near(playback.time, 0.3);
  playback.setSpeed(1);
  playback.advance(2);
  assert.equal(playback.time, 1);
  assert.equal(playback.ended, true);
  assert.equal(playback.paused, true);
  playback.seek(-10);
  assert.equal(playback.time, 0);
  assert.equal(playback.ended, false);
  assert.equal(playback.paused, true);
  playback.seek(100);
  assert.equal(playback.time, 1);
  playback.resume();
  assert.equal(playback.time, 0);
  assert.equal(playback.ended, false);
  assert.equal(playback.paused, false);
});

test('missing clips, duplicate timestamps, and invalid timing remain safe', () => {
  const buffer = new ReplayBuffer();
  assert.equal(buffer.createClip(), null);
  assert.equal(buffer.capture(stateAt(), NaN), false);
  assert.equal(buffer.capture(stateAt(), -1), false);
  assert.equal(buffer.capture(null, 0.1), false);
  buffer.capture(stateAt(), 0.1);
  assert.equal(buffer.createClip(), null);
  buffer.clear();
  assert.equal(buffer.frameCount, 0);
  const empty = new ReplayPlayback(null);
  assert.equal(empty.sample(), null);
  assert.equal(empty.advance(2), null);
  assert.equal(empty.duration, 0);
  assert.equal(empty.ended, true);
  const point = new ReplayPlayback({ frames: [{ time: 3, state: stateAt(1) }, { time: 3, state: stateAt(2) }] });
  assert.equal(point.duration, 0);
  assert.equal(point.sample().players[0].x, 2);
  point.resume(); point.advance(Infinity); point.seek(NaN);
  assert.equal(point.time, 0);
});

test('a recorded goal can be scrubbed and replayed without changing live statistics', () => {
  const sim = new FootballSimulation({ scenario: 'finishing' });
  const buffer = new ReplayBuffer();
  sim.start();
  for (let frame = 0; frame < 27; frame++) { sim.step(1 / 60, { shootHeld: true }); buffer.capture(sim.state, 1 / 60); }
  sim.step(1 / 60, { shootReleased: true });
  buffer.capture(sim.state, 1 / 60);
  for (let frame = 0; frame < 180 && sim.state.phase === 'playing'; frame++) { sim.step(1 / 60, {}); buffer.capture(sim.state, 1 / 60); }
  assert.equal(sim.state.result?.kind, 'goal');
  for (let frame = 0; frame < 39; frame++) { sim.step(1 / 60, {}); buffer.capture(sim.state, 1 / 60); }
  const frozenLive = structuredClone(sim.state);
  const clip = buffer.createClip();
  assert.equal(clip.metadata.goal, true);
  assert.equal(clip.metadata.scorer, 'ARDI');
  assert.ok(clip.metadata.shotSpeedKmh > 50 && clip.metadata.shotSpeedKmh < 180);
  const playback = new ReplayPlayback(clip);
  for (let frame = 0; frame < 120; frame++) playback.advance(1 / 60);
  playback.seek(clip.duration);
  playback.resume();
  playback.seek(clip.duration / 2);
  playback.setSpeed(1);
  playback.advance(clip.duration);
  assert.deepEqual(sim.state, frozenLive);
  assert.equal(sim.state.stats.goals, 1);
});


test('two-human playback interpolates Player 2 charge without mutating selected players', () => {
  const first = { ...stateAt(0), mode:'match', playerMode:'local',
    controlledId:'h4', awayControlledId:'v4', charge:0.3, awayCharge:0.2 };
  const second = { ...stateAt(1), mode:'match', playerMode:'local',
    controlledId:'h2', awayControlledId:'v2', charge:0.7, awayCharge:0.8 };
  const playback = new ReplayPlayback(twoFrames(first, second));
  const mid = playback.seek(0.5);
  near(mid.charge, 0.5);
  near(mid.awayCharge, 0.5);
  assert.equal(mid.controlledId, 'h4', 'P1 selection changes only on recorded frame');
  assert.equal(mid.awayControlledId, 'v4', 'P2 selection changes only on recorded frame');
  const end = playback.seek(1);
  assert.equal(end.controlledId, 'h2');
  assert.equal(end.awayControlledId, 'v2');
  assert.equal(first.awayCharge, 0.2, 'Replay samples cannot mutate their source');

  const solo = new ReplayPlayback(twoFrames(stateAt(0), stateAt(1)));
  assert.equal(solo.seek(0.5).awayCharge, undefined, 'Legacy solo clips remain compatible');
});
