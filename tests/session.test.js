import test from 'node:test';
import assert from 'node:assert/strict';
import { TrainingSession } from '../src/session.js';

const advance = (session, seconds, input = {}) => {
  for (let frame = 0; frame < Math.round(seconds * 60); frame++) session.step(1 / 60, input);
};

function scoreGoal(session) {
  session.simulation.start();
  advance(session, 0.45, { shootHeld: true });
  session.step(1 / 60, { shootReleased: true });
  for (let frame = 0; frame < 180 && session.simulation.state.phase === 'playing'; frame++) session.step(1 / 60);
  assert.equal(session.simulation.state.result?.kind, 'goal');
  assert.equal(session.pendingReplay, true);
}

function captureGoal({ autoReplay = false } = {}) {
  const session = new TrainingSession({ scenario: 'finishing', autoReplay });
  scoreGoal(session);
  for (let frame = 0; frame < 90 && session.pendingReplay; frame++) session.step(1 / 60);
  assert.ok(session.lastClip?.metadata.goal);
  return session;
}

test('automatic goal replay freezes live state and exits into exactly one new attempt', () => {
  const session = new TrainingSession({ scenario: 'finishing' });
  scoreGoal(session);
  const attempts = session.simulation.state.stats.attempts;
  advance(session, 0.5);
  assert.equal(session.playback, null, 'the ball is recorded in the net before replay starts');
  assert.equal(session.pendingReplay, true);
  advance(session, 0.3);
  assert.ok(session.playback);
  assert.equal(session.pendingReplay, false);
  assert.equal(session.playback.speed, 0.5);
  assert.equal(session.simulation.state.phase, 'paused');
  assert.ok(session.lastClip.duration > 0 && session.lastClip.duration <= 6.5);
  const frozen = structuredClone(session.simulation.state);
  for (let frame = 0; frame < 180; frame++) {
    session.step(1 / 60, { moveX: 1, passPressed: true, shootReleased: true });
    session.playback.advance(1 / 60);
  }
  session.playback.seek(session.playback.duration / 2);
  assert.deepEqual(session.simulation.state, frozen);
  const clip = session.lastClip;
  assert.equal(session.exitReplay(), true);
  assert.equal(session.simulation.state.phase, 'playing');
  assert.equal(session.simulation.state.stats.attempts, attempts + 1);
  assert.equal(session.simulation.state.stats.goals, 1);
  assert.equal(session.simulation.state.stats.shots, 1);
  assert.equal(session.buffer.frameCount, 0);
  assert.equal(session.lastClip, clip);
  assert.equal(session.exitReplay(), false);
  assert.equal(session.simulation.state.stats.attempts, attempts + 1);
});

test('manual replay restores the same live position and does not reset or recount the goal', () => {
  const session = captureGoal();
  session.resetAttempt();
  advance(session, 0.25, { moveX: -1 });
  const before = structuredClone(session.simulation.state);
  const samples = session.buffer.frameCount;
  assert.equal(session.openReplay(), true);
  assert.equal(session.openReplay(), false);
  assert.equal(session.simulation.state.phase, 'paused');
  session.playback.advance(4);
  advance(session, 1, { moveZ: -1, sprint: true });
  assert.equal(session.buffer.frameCount, samples);
  assert.equal(session.exitReplay(), true);
  assert.deepEqual(session.simulation.state, before);
  session.step(1 / 60, { moveX: -1 });
  assert.ok(session.simulation.state.elapsed > before.elapsed);
  assert.equal(session.simulation.state.stats.goals, 1);
});

test('manual replay respects a pause that already belonged to the caller', () => {
  const session = captureGoal();
  session.resetAttempt();
  session.simulation.togglePause();
  const before = structuredClone(session.simulation.state);
  assert.equal(session.openReplay(), true);
  session.playback.advance(2);
  assert.equal(session.exitReplay(), true);
  assert.deepEqual(session.simulation.state, before);
  assert.equal(session.simulation.state.phase, 'paused');
});

test('manual replay preserves a live shot charge before returning to play', () => {
  const session = captureGoal();
  session.resetAttempt();
  advance(session, 0.2, { shootHeld: true });
  const before = structuredClone(session.simulation.state);
  assert.ok(before.charge > 0);
  assert.equal(session.openReplay(), true);
  session.playback.advance(1);
  assert.equal(session.exitReplay(), true);
  assert.deepEqual(session.simulation.state, before);
});

test('disabling automatic replay still saves a goal clip and enabling it applies to the next goal', () => {
  const session = captureGoal({ autoReplay: false });
  assert.equal(session.playback, null);
  assert.equal(session.pendingReplay, false);
  assert.equal(session.simulation.state.phase, 'result');
  const firstClip = session.lastClip;
  session.setAutoReplay(true);
  assert.equal(session.playback, null, 'changing the setting does not interrupt live play with an older clip');
  session.resetAttempt();
  scoreGoal(session);
  advance(session, 0.8);
  assert.ok(session.playback);
  assert.notEqual(session.lastClip, firstClip);
  assert.equal(session.simulation.state.stats.goals, 2);
  session.exitReplay();
  assert.equal(session.simulation.state.stats.goals, 2);
});

test('recordings cannot join positions across explicit, external, or automatic resets', () => {
  const session = captureGoal({ autoReplay: false });
  const saved = session.lastClip;
  session.resetAttempt();
  assert.equal(session.buffer.frameCount, 0);
  assert.equal(session.lastClip, saved);
  advance(session, 0.2, { moveX: -1 });
  const oldAttempt = session.simulation.state.stats.attempts;
  session.simulation.reset({ scenario: 'dribbling' });
  advance(session, 0.1);
  const clip = session.buffer.createClip();
  assert.ok(clip);
  assert.ok(clip.frames.every(frame => frame.state.stats.attempts === oldAttempt + 1));
  assert.ok(clip.frames.every(frame => frame.state.scenario === 'dribbling'));

  session.resetAttempt({ scenario: 'finishing' });
  scoreGoal(session);
  assert.equal(session.pendingReplay, true);
  session.resetAttempt();
  assert.equal(session.pendingReplay, false);
  advance(session, 1);
  assert.equal(session.playback, null, 'an abandoned goal tail cannot start a later replay');
  assert.equal(session.lastClip, saved);

  // A completed result advances automatically inside FootballSimulation.
  session.resetAttempt({ scenario: 'finishing' });
  scoreGoal(session);
  const resultAttempt = session.simulation.state.stats.attempts;
  advance(session, 3.1);
  assert.equal(session.simulation.state.stats.attempts, resultAttempt + 1);
  const nextAttemptClip = session.buffer.createClip();
  assert.ok(nextAttemptClip.frames.every(frame => frame.state.stats.attempts === resultAttempt + 1));
  assert.equal(nextAttemptClip.metadata.goal, false);
});

test('resetting during a replay discards it without a second reset on exit', () => {
  const session = captureGoal({ autoReplay: true });
  const attempts = session.simulation.state.stats.attempts;
  const lastClip = session.lastClip;
  session.resetAttempt({ scenario: 'combination' });
  assert.equal(session.playback, null);
  assert.equal(session.simulation.state.stats.attempts, attempts + 1);
  assert.equal(session.simulation.state.scenario, 'combination');
  assert.equal(session.simulation.state.phase, 'playing');
  assert.equal(session.lastClip, lastClip);
  assert.equal(session.exitReplay(), false);
  assert.equal(session.simulation.state.stats.attempts, attempts + 1);
});

test('missing or invalid clips and invalid time leave the session untouched', () => {
  const session = new TrainingSession();
  const before = structuredClone(session.simulation.state);
  assert.equal(session.openReplay(), false);
  assert.equal(session.exitReplay(), false);
  for (const dt of [NaN, Infinity, -1, 0, 1 / 60]) session.step(dt, { moveX: 1 });
  assert.deepEqual(session.simulation.state, before);
  assert.equal(session.buffer.frameCount, 0);
  session.lastClip = { frames: [], duration: 1 };
  assert.equal(session.openReplay({ automatic: true }), false);
  session.lastClip = { frames: [{ time: 0, state: before }, { time: 0, state: before }], duration: 1 };
  assert.equal(session.openReplay(), false);
  assert.deepEqual(session.simulation.state, before);
  assert.equal(session.playback, null);
});
