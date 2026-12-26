import test from 'node:test';
import assert from 'node:assert/strict';
import { GameSession } from '../src/session.js';

for (const mode of ['training', 'match']) {
  test(`${mode} goal replay seeks a recorded striking foot while live motion and contacts remain frozen`, () => {
    const session = new GameSession({ mode, scenario: 'finishing' });
    const sim = session.simulation;
    sim.start();
    if (mode === 'match') {
      // An isolated close finish exercises the real kick and goal detectors;
      // the score and replay metadata are not injected by this test.
      for (const player of sim.state.players) Object.assign(player, {
        x: player.team === 'home' ? -20 : 20, z: 0, vx: 0, vz: 0,
      });
      Object.assign(sim.controlled, { x: 0, z: -34.3, heading: Math.PI });
      Object.assign(sim.state.ball, {
        owner: sim.controlled.id, lastTouched: sim.controlled.id,
        x: 0, y: 0.11, z: -35, vx: 0, vy: 0, vz: 0,
      });
    }
    for (let i = 0; i < (mode === 'match' ? 6 : 27); i++) session.step(1 / 60, { shootHeld: true });
    session.step(1 / 60, { shootReleased: true });
    const scorerId = sim.controlled.id;
    const strikeId = sim.controlled.contact.id;
    for (let i = 0; i < 240 && !session.playback; i++) session.step(1 / 60);
    assert.ok(session.playback, 'a real goal opens automatic replay');
    const metadata = session.lastClip.metadata;
    assert.equal(metadata.contactPlayerId, scorerId);
    assert.equal(metadata.contactKind, 'shot');
    assert.ok(metadata.contactTime >= 0 && metadata.contactTime < metadata.goalTime);
    const frame = session.playback.seek(metadata.contactTime);
    const player = frame.players.find(item => item.id === scorerId);
    assert.equal(player.contact.id, strikeId);
    assert.equal(player.contact.kind, 'shot');
    assert.ok(player.motion.feet.left && player.motion.feet.right);
    const recorded = structuredClone(player);
    const frozenLive = structuredClone(sim.state);
    session.playback.seek(session.playback.duration);
    session.playback.resume();
    session.playback.advance(0.2);
    session.step(0.1, { moveX: 1, shootReleased: true, passPressed: true, tacklePressed: true });
    assert.deepEqual(sim.state, frozenLive);
    assert.deepEqual(session.playback.seek(metadata.contactTime).players.find(item => item.id === scorerId), recorded);
    session.exitReplay();
    assert.equal(sim.state.phase, 'playing');
    if (mode === 'match') {
      assert.equal(sim.state.score.home, 1);
      assert.equal(sim.state.match.remaining, frozenLive.match.remaining);
      assert.equal(sim.state.match.kickoffTeam, 'away');
    } else assert.equal(sim.state.stats.goals, 1);
    for (const item of sim.state.players) assert.equal(item.contact, null, 'restart begins without stale contact poses');
  });
}
