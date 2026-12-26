import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoCatalog, createDefaultLineup, createMatchSetup } from '../src/roster.js';
import { MatchSimulation } from '../src/match-simulation.js';

const catalog = createDemoCatalog();
const selection = () => ({
  homeClubId: catalog.clubs[0].id,
  awayClubId: catalog.clubs[1].id,
  homeLineup: createDefaultLineup(catalog.clubs[0]),
  awayLineup: createDefaultLineup(catalog.clubs[1]),
});

test('both clubs independently retain validated tactical posture and captain role', () => {
  const draft = selection();
  draft.homeStyle = 'attacking';
  draft.awayStyle = 'defensive';
  draft.homeCaptainId = draft.homeLineup.CB;
  draft.awayCaptainId = draft.awayLineup.GK;
  const setup = createMatchSetup(catalog, draft);
  assert.equal(setup.teams.home.style, 'attacking');
  assert.equal(setup.teams.away.style, 'defensive');
  assert.equal(setup.teams.home.captainPlayerId, draft.homeLineup.CB);
  assert.equal(setup.teams.away.captainPlayerId, draft.awayLineup.GK);
  const match = new MatchSimulation({ matchSetup: setup });
  assert.equal(match.state.teams.home.style, 'attacking');
  assert.equal(match.state.teams.away.style, 'defensive');
  assert.equal(match.state.teams.home.captainPlayerId, draft.homeLineup.CB);
  assert.equal(match.state.teams.away.captainPlayerId, draft.awayLineup.GK);
  assert.notEqual(match.state.teams.home.captainPlayerId, match.state.teams.away.captainPlayerId);
});

test('old lineups without tactics/roles remain backward compatible', () => {
  const setup = createMatchSetup(catalog, selection());
  assert.equal(Object.hasOwn(setup.teams.home, 'style'), false);
  assert.equal(Object.hasOwn(setup.teams.home, 'captainPlayerId'), false);
  const sim = new MatchSimulation({ matchSetup: setup });
  assert.equal(sim.state.players.length, 10);
});

test('rejects out-of-squad captains and invalid tactical values', () => {
  const badStyle = selection();
  badStyle.homeStyle = 'teleport';
  assert.throws(() => createMatchSetup(catalog, badStyle), /taktik/i);
  const badCaptain = selection();
  badCaptain.homeCaptainId = 'external:player';
  assert.throws(() => createMatchSetup(catalog, badCaptain), /Kapten/i);

  const correct = createMatchSetup(catalog, selection());
  const tampered = structuredClone(correct);
  tampered.teams.home.captainPlayerId = tampered.lineups.away[0].playerId;
  assert.throws(() => new MatchSimulation({ matchSetup: tampered }), /Kapten/i);
  tampered.teams.home.captainPlayerId = undefined;
  tampered.teams.home.style = '<script>';
  assert.throws(() => new MatchSimulation({ matchSetup: tampered }), /taktik/i);
});

test('attacking and defensive styles produce distinct deterministic supporting runs', () => {
  const standard = new MatchSimulation({ matchSetup: createMatchSetup(catalog, selection()) });
  const draft = selection();
  draft.homeStyle = 'attacking';
  draft.awayStyle = 'defensive';
  const customized = new MatchSimulation({ matchSetup: createMatchSetup(catalog, draft) });
  standard.start();
  customized.start();
  // Kickoff protects manual pass targets for two seconds. Style begins only
  // after that protection, so the test must go beyond the opening sequence.
  for (let i = 0; i < 235; i++) {
    standard.step(1 / 60);
    customized.step(1 / 60);
  }
  const standardMidfield = standard.state.players.filter(p => p.position === 'LM' || p.position === 'RM');
  const customMidfield = customized.state.players.filter(p => p.position === 'LM' || p.position === 'RM');
  const shift = standardMidfield.reduce((sum, player, i) => sum
    + Math.abs(player.x - customMidfield[i].x)
    + Math.abs(player.z - customMidfield[i].z), 0);
  assert.ok(shift > 0.005, 'Tactical choice must influence actual in-match movement');
  const replay = new MatchSimulation({ matchSetup: createMatchSetup(catalog, draft) });
  replay.start();
  for (let i = 0; i < 235; i++) replay.step(1 / 60);
  assert.deepEqual(
    replay.state.players.map(player => [player.x, player.z]),
    customized.state.players.map(player => [player.x, player.z]),
  );
});
