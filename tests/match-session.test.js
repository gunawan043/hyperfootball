import test from 'node:test';
import assert from 'node:assert/strict';
import { GameSession, TrainingSession } from '../src/session.js';
import { MatchSimulation, MATCH_FIELD } from '../src/match-simulation.js';
import { FootballSimulation } from '../src/simulation.js';

const DT = 1 / 60;
const advance = (session, seconds, input = {}) => {
  for (let frame = 0; frame < Math.round(seconds / DT); frame++) session.step(DT, input);
};

// Place a moving ball immediately before a goal-line crossing. The normal
// simulation step still decides whether it is a goal and updates all results.
function scoreGoal(session, team = 'home', { finalInstant = false } = {}) {
  session.simulation.start();
  assert.equal(session.simulation.state.phase, 'playing');
  advance(session, 0.2);
  const state = session.simulation.state;
  for (const player of state.players) {
    Object.assign(player, { x: player.team === 'home' ? 20 : -20, z: 0, vx: 0, vz: 0 });
  }
  const sign = team === 'home' ? -1 : 1;
  const goalZ = sign * MATCH_FIELD.length / 2;
  Object.assign(state.ball, {
    x: 0, y: 0.5, z: goalZ + sign * (finalInstant ? 0.05 : -0.25),
    vx: 0, vy: 0, vz: sign * 24, owner: null,
    lastTouched: team === 'home' ? 'h4' : 'v4',
  });
  if (finalInstant) {
    state.match.remaining = 1 / 240;
    state.elapsed = state.match.duration - state.match.remaining;
  }
  for (let frame = 0; frame < 15 && state.phase === 'playing'; frame++) session.step(DT);
  assert.equal(state.result?.kind, 'goal');
  assert.equal(state.result.team, team);
  assert.equal(session.pendingReplay, true);
  return state;
}

function finishTail(session) {
  for (let frame = 0; frame < 90 && session.pendingReplay; frame++) session.step(DT);
  assert.equal(session.pendingReplay, false);
  assert.ok(session.lastClip?.metadata.goal);
  return session.lastClip;
}

function captureGoal({ team = 'home', autoReplay = false, finalInstant = false } = {}) {
  const session = new TrainingSession({ mode: 'match', matchDuration: 180, autoReplay });
  scoreGoal(session, team, { finalInstant });
  finishTail(session);
  return session;
}

test('the shared session chooses match simulation explicitly and keeps training as its default', () => {
  assert.equal(GameSession, TrainingSession);
  assert.ok(new TrainingSession().simulation instanceof FootballSimulation);
  const session = new TrainingSession({ mode: 'match', difficulty: 'relaxed', matchDuration: 120 });
  assert.ok(session.simulation instanceof MatchSimulation);
  assert.equal(session.simulation.state.mode, 'match');
  assert.equal(session.simulation.state.difficulty, 'relaxed');
  assert.equal(session.simulation.state.match.duration, 120);
  assert.equal(session.simulation.state.phase, 'ready');
  const before = structuredClone(session.simulation.state);
  advance(session, 1, { moveZ: -1 });
  assert.deepEqual(session.simulation.state, before);
});

for (const team of ['home', 'away']) {
  test(`${team} goals replay automatically and resume the conceding kickoff without resetting match totals`, () => {
    const session = new TrainingSession({ mode: 'match' });
    const state = scoreGoal(session, team);
    const remaining = state.match.remaining;
    const elapsed = state.elapsed;
    const attempts = state.stats.attempts;
    const score = { home: Number(team === 'home'), away: Number(team === 'away') };
    advance(session, 0.5);
    assert.equal(session.playback, null, 'the post-goal tail is recorded before replay starts');
    assert.equal(state.match.remaining, remaining);
    const clip = finishTail(session);
    assert.ok(session.playback);
    assert.equal(state.phase, 'paused');
    assert.equal(clip.metadata.scoringTeam, team);
    assert.equal(clip.metadata.goalZ, team === 'home' ? -36 : 36);
    assert.equal(clip.metadata.scorerId, team === 'home' ? 'h4' : 'v4');
    assert.deepEqual(state.score, score);
    const frozen = structuredClone(state);
    const stats = structuredClone(state.stats);
    for (let frame = 0; frame < 60; frame++) {
      session.step(DT, { passPressed: true, tacklePressed: true, moveX: 1 });
      session.playback.advance(DT);
    }
    session.playback.seek(clip.duration);
    assert.deepEqual(state, frozen);
    assert.deepEqual(session.playback.sample().score, score);

    assert.equal(session.exitReplay(), true);
    assert.equal(state.phase, 'playing');
    assert.deepEqual(state.score, score);
    assert.equal(state.match.remaining, remaining);
    assert.equal(state.elapsed, elapsed);
    assert.equal(state.match.kickoffTeam, team === 'home' ? 'away' : 'home');
    assert.equal(state.stats.attempts, attempts + 1);
    assert.deepEqual({ ...state.stats, attempts }, stats);
    assert.equal(session.buffer.frameCount, 0);
    assert.equal(session.lastClip, clip);
    assert.equal(session.exitReplay(), false);
    assert.equal(state.stats.attempts, attempts + 1);
  });
}

test('successive goals retain the score but their recordings never bridge a kickoff teleport', () => {
  const session = captureGoal({ autoReplay: true });
  const firstClip = session.lastClip;
  const firstAttempt = firstClip.frames.at(-1).state.stats.attempts;
  session.exitReplay();
  scoreGoal(session, 'away');
  const secondClip = finishTail(session);
  assert.notEqual(secondClip, firstClip);
  assert.equal(secondClip.metadata.scoringTeam, 'away');
  assert.deepEqual(session.simulation.state.score, { home: 1, away: 1 });
  assert.ok(secondClip.frames.every(frame => frame.state.stats.attempts === firstAttempt + 1));
  assert.ok(firstClip.frames.every(frame => frame.state.stats.attempts === firstAttempt));
  assert.equal(secondClip.frames[0].state.result, null);
  assert.equal(firstClip.metadata.scoringTeam, 'home');
});

test('automatic replay disabled allows the ordinary kickoff and starts a fresh recording', () => {
  const session = captureGoal();
  const state = session.simulation.state;
  const lastClip = session.lastClip;
  const attempts = state.stats.attempts;
  assert.equal(session.playback, null);
  assert.equal(state.phase, 'result');
  advance(session, 3);
  assert.equal(state.phase, 'playing');
  assert.equal(state.stats.attempts, attempts + 1);
  assert.deepEqual(state.score, { home: 1, away: 0 });
  assert.equal(session.lastClip, lastClip);
  const nextClip = session.buffer.createClip();
  assert.ok(nextClip);
  assert.ok(nextClip.frames.every(frame => frame.state.stats.attempts === attempts + 1));
  assert.equal(nextClip.metadata.goal, false);
});

for (const phase of ['playing', 'paused', 'result', 'finished']) {
  test(`manual match replay restores the exact ${phase} state`, () => {
    const session = captureGoal();
    const state = session.simulation.state;
    if (phase === 'finished') {
      state.match.remaining = 0;
      state.elapsed = state.match.duration;
      session.simulation.continueAfterResult();
    } else if (phase !== 'result') {
      session.simulation.continueAfterResult();
      advance(session, 0.2, { moveX: -1 });
      if (phase === 'paused') session.simulation.togglePause();
    }
    assert.equal(state.phase, phase);
    const before = structuredClone(state);
    assert.equal(session.openReplay(), true);
    session.playback.seek(session.lastClip.duration);
    session.playback.resume();
    advance(session, 1, { shootReleased: true });
    assert.equal(session.exitReplay(), true);
    assert.deepEqual(state, before);
    if (phase === 'finished') {
      advance(session, 1);
      assert.deepEqual(state, before, 'a finished match cannot restart through replay');
    }
  });
}

test('a goal as time expires retains its replay tail and returns to fulltime', () => {
  const session = captureGoal({ team: 'away', autoReplay: true, finalInstant: true });
  const state = session.simulation.state;
  assert.equal(state.match.remaining, 0);
  assert.equal(state.phase, 'paused');
  assert.equal(session.lastClip.metadata.scoringTeam, 'away');
  const attempts = state.stats.attempts;
  session.exitReplay();
  assert.equal(state.phase, 'finished');
  assert.equal(state.match.finished, true);
  assert.equal(state.match.remaining, 0);
  assert.equal(state.elapsed, state.match.duration);
  assert.deepEqual(state.score, { home: 0, away: 1 });
  assert.equal(state.stats.goals, 1);
  assert.equal(state.stats.attempts, attempts);
  const before = structuredClone(state);
  assert.equal(session.openReplay(), true);
  session.playback.advance(30);
  session.exitReplay();
  assert.deepEqual(state, before);
});

test('resetting during match replay begins a new full match and abandons the old replay exit', () => {
  const session = captureGoal({ autoReplay: true });
  const clip = session.lastClip;
  const state = session.resetAttempt();
  assert.equal(session.playback, null);
  assert.equal(session.pendingReplay, false);
  assert.equal(session.buffer.frameCount, 0);
  assert.equal(state.phase, 'playing');
  assert.deepEqual(state.score, { home: 0, away: 0 });
  assert.equal(state.stats.goals, 0);
  assert.equal(state.stats.shots, 0);
  assert.equal(state.elapsed, 0);
  assert.equal(state.match.remaining, state.match.duration);
  assert.equal(session.lastClip, clip);
  const before = structuredClone(state);
  assert.equal(session.exitReplay(), false);
  assert.deepEqual(state, before);
});
