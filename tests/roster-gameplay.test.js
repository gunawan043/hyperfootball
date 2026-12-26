import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchSimulation, MATCH_FIELD } from '../src/match-simulation.js';
import { GameSession } from '../src/session.js';
import { createPlayerProfile } from '../src/player-profiles.js';
import { ReplayBuffer, ReplayPlayback } from '../src/replay.js';

const SLOTS = ['GK', 'CB', 'LM', 'RM', 'ST'];
const fixtureSetup = () => {
  const teams = {
    home: { id: 'fixture:club:10', name: 'TERANG UNITED', shortName: 'TERANG', source: { provider: 'fixture', label: 'Test-only squad', retrievedAt: '2026-01-01T00:00:00.000Z', sourceUpdatedAt: null } },
    away: { id: 'fixture:club:20', name: 'ANGIN CITY', shortName: 'ANGIN', source: { provider: 'fixture', label: 'Test-only squad', retrievedAt: '2026-01-01T00:00:00.000Z', sourceUpdatedAt: null } },
  };
  const lineups = Object.fromEntries(['home', 'away'].map((side, sideIndex) => [side, SLOTS.map((slot, index) => {
    const playerId = `fixture:player:${sideIndex * 10 + index + 1}`;
    return {
      slot, playerId, name: `${side === 'home' ? 'TERANG' : 'ANGIN'} ${slot}`, number: slot === 'ST' ? null : index + 1,
      profile: createPlayerProfile({
        playerId, identityKind: 'real', primaryPosition: slot === 'GK' ? 'GK' : null,
        appearance: { status: 'placeholder', modelAssetId: null, presetId: null },
      }),
    };
  })]));
  return structuredClone({ schemaVersion: 1, revision: 'fixture-setup-1', catalogRevision: 4, teams, lineups });
};
const identitySnapshot = state => state.players.map(player => ({
  id: player.id, role: player.role, team: player.team, position: player.position,
  name: player.name, number: player.number, rosterNumber: player.rosterNumber, profile: structuredClone(player.profile),
}));
const advance = (session, seconds) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) session.step(1 / 60);
};

test('a custom lineup keeps simulation slots while snapshotting club and provider identities through reset', () => {
  const setup = fixtureSetup();
  setup.lineups.home.reverse();
  setup.entireCatalog = { unselected: Array(100).fill('DO_NOT_RECORD') };
  setup.teams.home.extra = 'DO_NOT_RECORD';
  const session = new GameSession({ mode: 'match', matchSetup: setup });
  const state = session.simulation.state;
  const identities = identitySnapshot(state);
  assert.deepEqual(state.players.map(player => player.id), ['hg', 'h1', 'h2', 'h3', 'h4', 'vg', 'v1', 'v2', 'v3', 'v4']);
  assert.deepEqual(state.players.map(player => player.position), [...SLOTS, ...SLOTS]);
  assert.equal(state.players.find(player => player.id === 'h4').name, 'TERANG ST');
  assert.equal(state.players.find(player => player.id === 'h4').number, 10, 'unknown source jersey uses the runtime slot fallback');
  assert.equal(state.players.find(player => player.id === 'h4').rosterNumber, null, 'the missing source number remains explicit');
  assert.equal(state.players.find(player => player.id === 'h4').profile.playerId, 'fixture:player:5');
  assert.equal(state.setupRevision, 'fixture-setup-1');
  assert.equal(state.teams.home.name, 'TERANG UNITED');
  assert.equal(JSON.stringify(state).includes('DO_NOT_RECORD'), false, 'catalog and unexpected metadata stay outside snapshots');

  setup.teams.home.name = 'A LATER CLUB NAME';
  setup.lineups.home[0].name = 'A LATER PLAYER NAME';
  setup.lineups.home[0].profile.attributes.finishing = 99;
  setup.lineups.home.splice(1);
  session.simulation.start();
  assert.equal(state.lastEvent.text, 'Kickoff! TERANG UNITED menyerang ke gawang ANGIN CITY.');
  advance(session, 0.5);
  session.resetAttempt();
  assert.deepEqual(identitySnapshot(state), identities);
  assert.equal(state.teams.home.name, 'TERANG UNITED');
  assert.equal(state.phase, 'playing');
  assert.deepEqual(state.score, { home: 0, away: 0 });
  assert.equal(state.match.remaining, 180);
});

test('unrated and partly assessed imports never inherit prototype abilities from reused match slots', () => {
  const setup = fixtureSetup();
  const imported = setup.lineups.home.find(player => player.slot === 'ST');
  imported.profile = createPlayerProfile({
    playerId: imported.playerId, identityKind: 'real', primaryPosition: 'ST',
    attributes: { finishing: 81 }, source: 'independent-calibration', sourceLabel: 'Assessment fixture',
    revision: 7, assessedAt: '2026-01-02T00:00:00.000Z', provenance: { finishing: 'independent assessment' },
    attributeConfidence: { finishing: 0.7 }, appearance: { status: 'placeholder', presetId: 'retained-preset' },
  });
  const sim = new MatchSimulation({ matchSetup: setup });
  const striker = sim.state.players.find(player => player.id === 'h4');
  assert.equal(striker.profile.attributes.finishing, 81);
  assert.equal(striker.profile.attributes.sprintSpeed, null);
  assert.equal(striker.profile.attributes.shotPower, null);
  assert.equal(striker.profile.overall, null);
  assert.equal(striker.profile.ratings.status, 'partial');
  assert.equal(striker.profile.ratings.revision, 7);
  assert.equal(striker.profile.ratings.assessedAt, '2026-01-02T00:00:00.000Z');
  assert.equal(striker.profile.ratings.provenance.finishing, 'independent assessment');
  assert.equal(striker.profile.ratings.attributeConfidence.finishing, 0.7);
  assert.equal(striker.profile.appearance.presetId, 'retained-preset');
  for (const player of sim.state.players.filter(player => player !== striker)) {
    assert.ok(Object.values(player.profile.attributes).every(value => value === null));
    assert.equal(player.profile.overall, null);
    assert.equal(player.profile.ratings.status, 'unrated');
  }
  sim.start();
  for (let frame = 0; frame < 120; frame++) sim.step(1 / 120, { moveX: 1, sprint: true });
  assert.ok(sim.state.players.every(player => [player.x, player.z, player.vx, player.vz, player.heading, player.stamina].every(Number.isFinite)));
  assert.equal(striker.profile.attributes.sprintSpeed, null, 'runtime fallback does not turn into a claimed rating');
});

test('invalid custom setups fail before constructing a partial or silently substituted squad', () => {
  const invalid = [
    setup => { setup.schemaVersion = 2; },
    setup => { setup.lineups.home.pop(); },
    setup => { setup.lineups.home[1].slot = 'ST'; },
    setup => { setup.lineups.home[1].playerId = setup.lineups.home[2].playerId; },
    setup => { setup.lineups.away[0].playerId = setup.lineups.home[0].playerId; setup.lineups.away[0].profile.playerId = setup.lineups.home[0].playerId; },
    setup => { setup.lineups.home[0].profile.playerId = 'fixture:wrong-player'; },
    setup => { setup.lineups.home[0].number = 3.5; },
    setup => { setup.teams.away.id = setup.teams.home.id; },
    setup => { setup.lineups.home[1].profile.primaryPosition = 'GK'; },
    setup => { setup.lineups.home[0].profile.primaryPosition = 'ST'; },
  ];
  for (const alter of invalid) {
    const setup = fixtureSetup();
    alter(setup);
    assert.throws(() => new MatchSimulation({ matchSetup: setup }), TypeError);
  }
});

test('a real simulated goal records provider identity and club names independently of later live/catalog edits', () => {
  const setup = fixtureSetup();
  const session = new GameSession({ mode: 'match', matchSetup: setup, autoReplay: false });
  session.simulation.start();
  advance(session, 0.2);
  const state = session.simulation.state;
  for (const player of state.players) Object.assign(player, { x: player.team === 'home' ? 20 : -20, z: 0, vx: 0, vz: 0 });
  Object.assign(state.ball, { x: 0, y: 0.5, z: MATCH_FIELD.goalZ + 0.25, vx: 0, vy: 0, vz: -24, owner: null, lastTouched: 'h4' });
  for (let frame = 0; frame < 15 && state.phase === 'playing'; frame++) session.step(1 / 60);
  assert.equal(state.result.kind, 'goal');
  assert.match(state.result.subtitle, /TERANG UNITED · TERANG ST/u);
  for (let frame = 0; frame < 90 && session.pendingReplay; frame++) session.step(1 / 60);
  const clip = session.lastClip;
  assert.ok(clip?.metadata.goal);
  assert.equal(clip.metadata.scorerId, 'h4');
  assert.equal(clip.metadata.scorerPlayerId, 'fixture:player:5');
  assert.equal(clip.metadata.scoringTeamName, 'TERANG UNITED');
  assert.equal(clip.metadata.teams.away.name, 'ANGIN CITY');
  assert.equal(clip.metadata.setupRevision, 'fixture-setup-1');

  setup.teams.home.name = 'NEW CATALOG CLUB';
  state.teams.home.name = 'NEW LIVE CLUB';
  state.players.find(player => player.id === 'h4').name = 'NEW LIVE PLAYER';
  const playback = new ReplayPlayback(clip);
  const replay = playback.seek(clip.metadata.goalTime);
  assert.equal(replay.teams.home.name, 'TERANG UNITED');
  assert.equal(replay.players.find(player => player.id === 'h4').name, 'TERANG ST');
  assert.equal(replay.players.find(player => player.id === 'h4').profile.playerId, 'fixture:player:5');
  assert.equal(clip.metadata.teams.home.name, 'TERANG UNITED');
  replay.teams.away.name = 'MUTATED SAMPLE';
  assert.equal(playback.sample().teams.away.name, 'ANGIN CITY');
  session.resetAttempt();
  assert.equal(state.teams.home.name, 'TERANG UNITED');
  assert.equal(state.players.find(player => player.id === 'h4').name, 'TERANG ST');
});

test('replay never interpolates between different squad revisions that reuse the same simulation slots', () => {
  const state = new MatchSimulation({ matchSetup: fixtureSetup() }).state;
  const first = structuredClone(state), second = structuredClone(state);
  first.players[4].x = -10;
  second.players[4].x = 10;
  second.setupRevision = 'fixture-setup-2';
  second.players[4].name = 'REPLACEMENT STRIKER';
  second.players[4].profile.playerId = 'fixture:player:replacement';
  const buffer = new ReplayBuffer();
  buffer.capture(first, 0.1);
  buffer.capture(second, 0.1);
  const clip = buffer.createClip();
  const playback = new ReplayPlayback(clip);
  const between = playback.seek(clip.duration / 2);
  assert.equal(between.players[4].x, -10);
  assert.equal(between.players[4].name, 'TERANG ST');
  const end = playback.seek(clip.duration);
  assert.equal(end.players[4].name, 'REPLACEMENT STRIKER');
  assert.equal(end.players[4].x, 10);
});

test('full-time presentation uses the selected clubs and training ignores match-only setup data', () => {
  const setup = fixtureSetup();
  const match = new MatchSimulation({ matchSetup: setup, duration: 0.05 });
  match.start();
  for (let frame = 0; frame < 12; frame++) match.step(1 / 120);
  assert.equal(match.state.phase, 'finished');
  assert.equal(match.state.result.subtitle, 'TERANG UNITED 0 – 0 ANGIN CITY');
  const training = new GameSession({ mode: 'training', matchSetup: setup });
  assert.equal(training.simulation.state.mode, undefined);
  assert.equal(training.simulation.state.players.length, 4);
  assert.equal(training.simulation.state.players.find(player => player.id === 'a1').name, 'ARDI');
});
