import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ATTRIBUTE_KEYS, OUTFIELD_ATTRIBUTE_KEYS, GOALKEEPER_SUMMARY_KEYS, POSITION_WEIGHTS,
  calculateOverall, calculateSummaries, attribute, getGameplayRatings,
} from '../src/player-ratings.js';
import { DEMO_PLAYER_IDS, createPlayerProfile, attachPlayerProfile } from '../src/player-profiles.js';
import { FootballSimulation } from '../src/simulation.js';
import { MatchSimulation } from '../src/match-simulation.js';

const uniform = value => Object.fromEntries(ATTRIBUTE_KEYS.map(key => [key, value]));

test('rating ranges and position normalization preserve extreme and uniform ability', () => {
  for (const position of Object.keys(POSITION_WEIGHTS)) {
    for (const value of [1, 50, 99]) assert.equal(calculateOverall(uniform(value), position), value);
    assert.equal(calculateOverall(uniform(73), ` ${position.toLowerCase()} `), 73);
  }
  assert.equal(calculateOverall(uniform(80), 'unknown'), null);
});

test('missing and malformed values remain unknown instead of zero or inferred ratings', () => {
  for (const missing of [null, undefined, NaN, Infinity, '82', 0, 100]) {
    const attributes = { ...uniform(80), finishing: missing };
    assert.equal(calculateSummaries(attributes, 'ST').SHO, null);
    assert.equal(calculateOverall(attributes, 'ST'), null);
    const profile = createPlayerProfile({ primaryPosition: 'ST', attributes });
    assert.equal(profile.attributes.finishing, null);
    assert.equal(profile.ratings.status, 'partial');
    assert.ok(profile.ratings.coverage < 1);
  }
  const unknown = createPlayerProfile({ primaryPosition: 'ST' });
  assert.equal(unknown.overall, null);
  assert.equal(unknown.ratings.sourceLabel, 'Belum dinilai');
  assert.equal(unknown.ratings.confidence, null);
});

test('position weights favor the abilities relevant to that role', () => {
  const base = uniform(50);
  const finisher = { ...base, finishing: 90, attackPositioning: 90, shotPower: 90 };
  const defender = { ...base, defensiveAwareness: 90, interceptions: 90, tackling: 90 };
  assert.equal(calculateOverall(finisher, 'ST'), 66);
  assert.equal(calculateOverall(finisher, 'CB'), 51);
  assert.equal(calculateOverall(defender, 'CB'), 72);
  assert.equal(calculateOverall(defender, 'ST'), 50);
  // A zero-weight category may be unknown; it must not lower a striker's OVR.
  const unscoutedDefense = { ...base, tackling: null, defensiveAwareness: null, interceptions: null };
  assert.equal(calculateOverall(unscoutedDefense, 'ST'), 50);
  assert.equal(calculateOverall(unscoutedDefense, 'CB'), null);
});

test('raising an attribute cannot reduce any position rating', () => {
  const base = uniform(50);
  for (const key of ATTRIBUTE_KEYS) {
    const improved = { ...base, [key]: 90 };
    for (const position of Object.keys(POSITION_WEIGHTS)) {
      assert.ok(calculateOverall(improved, position) >= calculateOverall(base, position), `${key}/${position}`);
    }
  }
});

test('keeper evaluation uses keeper abilities and does not require shooting ability', () => {
  const attributes = { ...uniform(70), gkReflexes: 90, finishing: null, tackling: null };
  const summaries = calculateSummaries(attributes, 'GK');
  assert.deepEqual(Object.keys(summaries), GOALKEEPER_SUMMARY_KEYS);
  assert.equal(summaries.REF, 90);
  assert.equal(calculateOverall(attributes, 'GK'), 75);
  assert.equal(calculateOverall({ ...attributes, gkReflexes: null }, 'GK'), null);
  assert.equal(calculateSummaries(attributes, 'ST').SHO, null);
});

test('runtime fallback never writes a pretend rating into an unknown player', () => {
  const player = attachPlayerProfile({ id: 'future-provider-player', role: 'attacker', name: 'Unassessed' });
  assert.equal(player.profile.overall, null);
  assert.equal(player.profile.identityKind, 'unresolved');
  assert.equal(attribute(player, 'finishing'), 70);
  assert.equal(attribute(player, 'finishing', 60), 60);
  assert.equal(player.profile.attributes.finishing, null);
  assert.equal(player.profile.ratings.sourceLabel, 'Belum dinilai');
  for (const value of Object.values(getGameplayRatings(player))) assert.ok(value >= 0 && value <= 1);
  assert.equal(attribute({ attributes: { finishing: 99 } }, 'finishing'), 99);
});

test('every actual match and training ID maps to an explicit fictional prototype', () => {
  const players = [...new MatchSimulation().state.players, ...new FootballSimulation().state.players];
  assert.deepEqual(new Set(DEMO_PLAYER_IDS), new Set(players.map(player => player.id)));
  for (const player of players) {
    const original = { id: player.id, name: player.name, role: player.role, team: player.team };
    assert.equal(attachPlayerProfile(player), player);
    assert.deepEqual({ id: player.id, name: player.name, role: player.role, team: player.team }, original);
    assert.equal(player.profile.playerId, player.id);
    assert.equal(player.profile.identityKind, 'fictional');
    assert.equal(player.profile.ratings.sourceLabel, 'Kalibrasi prototipe');
    assert.equal(player.profile.ratings.coverage, 1);
    assert.equal(player.profile.ratings.confidence, null, 'authored values are not a measured real-world confidence');
    assert.ok(player.profile.overall >= 1 && player.profile.overall <= 99);
    if (player.role === 'keeper') assert.equal(player.profile.primaryPosition, 'GK');
    else for (const key of OUTFIELD_ATTRIBUTE_KEYS) assert.equal(typeof player.profile.attributes[key], 'number');
  }
});

test('prototype players have distinct specialities and aliases keep the same ability', () => {
  const ardi = attachPlayerProfile({ id: 'h4' });
  const raka = attachPlayerProfile({ id: 'h2' });
  const wira = attachPlayerProfile({ id: 'h1' });
  assert.ok(ardi.profile.attributes.finishing > raka.profile.attributes.finishing);
  assert.ok(raka.profile.attributes.sprintSpeed > ardi.profile.attributes.sprintSpeed);
  assert.ok(wira.profile.attributes.tackling > ardi.profile.attributes.tackling);
  assert.deepEqual(attachPlayerProfile({ id: 'a1' }).profile.attributes, ardi.profile.attributes);
  assert.deepEqual(attachPlayerProfile({ id: 'a2' }).profile.attributes, raka.profile.attributes);
});

test('profiles are plain immutable data, isolate snapshots, and permit explicit recalibration', () => {
  const player = attachPlayerProfile({ id: 'h4' });
  const initial = player.profile;
  assert.ok(Object.isFrozen(initial));
  assert.ok(Object.isFrozen(initial.attributes));
  assert.throws(() => { initial.attributes.finishing = 99; }, TypeError);
  const snapshot = structuredClone(initial);
  snapshot.attributes.finishing = 10;
  assert.equal(player.profile.attributes.finishing, 84);
  attachPlayerProfile(player, { attributes: { finishing: 95 }, confidence: 0.7 });
  assert.equal(player.profile.attributes.finishing, 95);
  assert.equal(player.profile.attributes.sprintSpeed, initial.attributes.sprintSpeed);
  assert.equal(player.profile.ratings.confidence, 0.7);
  assert.equal(initial.attributes.finishing, 84);
  assert.deepEqual(JSON.parse(JSON.stringify(player.profile)), structuredClone(player.profile));
});
