import test from 'node:test';
import assert from 'node:assert/strict';
import { LINEUP_SLOTS, createDemoCatalog, parseRosterImport, mergeCatalog, createDefaultLineup, validateLineup, createMatchSetup } from '../src/roster.js';
import { attachPlayerProfile, createPlayerProfile } from '../src/player-profiles.js';

const NOW = '2026-12-26T08:30:00.000Z';
const clone = value => structuredClone(value);
const rawClub = (teamId = 1, start = teamId * 100) => ({
  team: { id: teamId, name: `Klub ${teamId}`, logo: 'https://ignored.example/crest.png' },
  players: ['Goalkeeper', 'Defender', 'Midfielder', 'Midfielder', 'Attacker', 'Attacker'].map((position, index) => ({
    id: start + index + 1, name: `Pemain ${start + index + 1}`, number: index === 5 ? null : index + 1,
    position, photo: 'https://ignored.example/photo.png', age: 24,
  })),
});
const raw = (...clubs) => ({ get: 'players/squads', errors: [], results: clubs.length, paging: { current: 1, total: 1 }, response: clubs });
const imported = (...clubs) => parseRosterImport(raw(...clubs), { now: NOW });
const selection = catalog => ({
  homeClubId: catalog.clubs[0].id, awayClubId: catalog.clubs[1].id,
  homeLineup: createDefaultLineup(catalog.clubs[0]), awayLineup: createDefaultLineup(catalog.clubs[1]),
});
const historyEntry = (id, overrides = {}) => ({
  id, primaryPosition: 'ST', positionGroup: 'attacker',
  profile: createPlayerProfile({
    playerId: id, identityKind: 'real', primaryPosition: 'ST',
    attributes: { finishing: 81 }, source: 'independent-scouting', ...overrides,
  }),
});

test('demo squads contain original starters, original abilities and usable fictional reserves', () => {
  const catalog = createDemoCatalog();
  assert.deepEqual(catalog.clubs.map(club => club.id), ['demo:club:nusa', 'demo:club:samudra']);
  const originals = ['hg', 'h1', 'h2', 'h3', 'h4', 'vg', 'v1', 'v2', 'v3', 'v4'];
  const starters = catalog.clubs.flatMap(club => club.players.slice(0, 5));
  starters.forEach((player, i) => {
    assert.deepEqual(player.profile.attributes, attachPlayerProfile({ id: originals[i] }).profile.attributes);
    assert.equal(player.profile.playerId, player.id);
  });
  for (const club of catalog.clubs) {
    assert.equal(club.players.length, 9);
    assert.equal(club.identityKind, 'fictional');
    assert.equal(club.source.provider, 'prototype');
    assert.equal(club.source.retrievedAt, null);
    assert.equal(new Set(club.players.map(player => player.id)).size, 9);
    assert.equal(validateLineup(club, createDefaultLineup(club)).valid, true);
    for (const player of club.players) {
      assert.equal(player.profile.ratings.source, 'prototype-calibration');
      assert.ok(Number.isFinite(player.profile.overall));
      assert.ok(Object.isFrozen(player.profile.attributes));
    }
  }
  assert.ok(Object.isFrozen(catalog.clubs));
});

test('API-Football imports stable identities and broad positions without inventing ratings or loading photos', () => {
  const input = raw(rawClub());
  const catalog = parseRosterImport(JSON.stringify(input), { now: new Date(NOW) });
  const club = catalog.clubs[0];
  assert.equal(club.id, 'api-football:team:1');
  assert.equal(club.identityKind, 'real');
  assert.equal(club.source.retrievedAt, NOW);
  assert.equal(club.source.sourceUpdatedAt, null);
  assert.equal(club.players[0].positionGroup, 'goalkeeper');
  assert.equal(club.players[1].positionGroup, 'defender');
  for (const player of club.players) {
    assert.ok(player.id.startsWith('api-football:player:'));
    assert.equal(player.primaryPosition, null);
    assert.equal(player.profile.primaryPosition, null);
    assert.equal(player.profile.playerId, player.id);
    assert.equal(player.profile.identityKind, 'real');
    assert.equal(player.profile.overall, null);
    assert.equal(player.profile.ratings.sourceLabel, 'Belum dinilai');
    assert.ok(Object.values(player.profile.attributes).every(value => value === null));
    assert.equal(player.profile.appearance.modelAssetId, null);
  }
  assert.equal(club.players[5].number, null);
  assert.ok(!JSON.stringify(catalog).includes('https:'));
  assert.equal(input.response[0].players[0].position, 'Goalkeeper', 'parser does not mutate its input');
  assert.equal(validateLineup(club, createDefaultLineup(club)).valid, true);
});

test('canonical round trips preserve profile calibration, provenance, appearance and missing values', () => {
  const catalog = clone(imported(rawClub(1)));
  const player = catalog.clubs[0].players[4];
  player.primaryPosition = 'ST';
  player.profile = createPlayerProfile({
    playerId: player.id, identityKind: 'real', primaryPosition: 'ST', alternatePositions: ['CF'],
    preferredFoot: 'left', weakFoot: 4, skillMoves: 3,
    attributes: { finishing: 87, sprintSpeed: 79, shortPassing: '75' },
    source: 'independent-scouting', sourceLabel: 'Kalibrasi peneliti', revision: 3,
    confidence: 0.7, assessedAt: NOW, provenance: { finishing: 'scout-report-12' },
    attributeConfidence: { finishing: 0.8 },
    appearance: { status: 'custom', modelAssetId: 'local-athlete-17', presetId: 'athlete-17' },
  });
  const restored = parseRosterImport(JSON.stringify(catalog), { now: '2027-01-01T00:00:00.000Z' });
  assert.deepEqual(restored, catalog);
  assert.equal(restored.clubs[0].players[4].profile.attributes.shortPassing, null);
  assert.equal(restored.clubs[0].players[4].profile.overall, null);
  assert.equal(restored.clubs[0].source.retrievedAt, NOW);
  assert.deepEqual(parseRosterImport(createDemoCatalog(), { now: NOW }), createDemoCatalog());
});

test('imports reject error feeds, wrong endpoints, incomplete results and malformed identities', () => {
  const examples = [
    { ...raw(rawClub()), errors: { requests: 'quota reached' } },
    { ...raw(rawClub()), errors: ['failed'] },
    { ...raw(rawClub()), errors: undefined },
    { ...raw(rawClub()), get: 'players' },
    { ...raw(rawClub()), results: 2 },
    { ...raw(rawClub()), paging: { total: 2 } },
    raw(),
    raw({ ...rawClub(), team: { id: '1', name: 'Club' } }),
    raw({ ...rawClub(), players: [{ id: 1, name: 'Player', number: 0, position: 'Attacker' }] }),
    raw({ ...rawClub(), players: [{ id: 1, name: 'Player', number: 10, position: 'ST' }] }),
    { schemaVersion: 2, clubs: [] },
    null,
    '[]',
    '{broken',
  ];
  for (const value of examples) assert.throws(() => parseRosterImport(value, { now: NOW }), TypeError);
  const withObjectErrors = { ...raw(rawClub()), errors: {} };
  assert.equal(parseRosterImport(withObjectErrors, { now: NOW }).clubs.length, 1);
});

test('imports enforce byte, club, player, ID, number and text bounds', () => {
  assert.throws(() => parseRosterImport(' '.repeat(1024 * 1024 + 1)), /1 MiB/);
  assert.throws(() => parseRosterImport(raw(...Array.from({ length: 17 }, (_, i) => rawClub(i + 1))), { now: NOW }));
  const tooMany = rawClub();
  tooMany.players = Array.from({ length: 65 }, (_, i) => ({ id: i + 1, name: 'Player', number: null, position: 'Attacker' }));
  assert.throws(() => parseRosterImport(raw(tooMany), { now: NOW }));
  for (const change of [
    p => { p.id = 'plain-runtime-h4'; },
    p => { p.name = 'x'.repeat(81); },
    p => { p.name = '<img src=x onerror=alert(1)>'; },
    p => { p.name = 'Name\u0000'; },
    p => { p.number = 100; },
    p => { p.number = 1.5; },
    p => { p.positionGroup = 'attacker'; p.primaryPosition = 'GK'; },
    p => { p.profile.appearance.modelAssetId = 'https://example.com/model.glb'; },
    p => { p.profile.appearance.modelAssetId = 'data:payload'; },
    p => { p.profile.playerId = 'demo:player:someone-else'; },
  ]) {
    const data = clone(createDemoCatalog());
    change(data.clubs[0].players[0]);
    assert.throws(() => parseRosterImport(data, { now: NOW }));
  }
});

test('duplicate club/player IDs and prototype calibration on real identities are rejected', () => {
  const duplicateClubs = raw(rawClub(1), rawClub(1));
  assert.throws(() => parseRosterImport(duplicateClubs, { now: NOW }), /ID klub duplikat/);
  const duplicatePlayers = rawClub();
  duplicatePlayers.players.push({ ...duplicatePlayers.players[0] });
  assert.throws(() => parseRosterImport(raw(duplicatePlayers), { now: NOW }), /ID pemain duplikat/);
  const mislabeled = clone(createDemoCatalog());
  mislabeled.clubs[0].identityKind = 'real';
  assert.throws(() => parseRosterImport(mislabeled, { now: NOW }), /Kalibrasi pemain demo/);
  const changedNamespace = clone(createDemoCatalog());
  changedNamespace.clubs[0].players[0].id = 'api-football:player:1';
  changedNamespace.clubs[0].players[0].profile.playerId = 'api-football:player:1';
  assert.throws(() => parseRosterImport(changedNamespace, { now: NOW }), /Kalibrasi pemain demo/);
});

test('lineup validation enforces all five slots, one real keeper and unique eligible players', () => {
  const club = createDemoCatalog().clubs[0], good = createDefaultLineup(club);
  assert.deepEqual(Object.keys(good), LINEUP_SLOTS);
  assert.equal(validateLineup(club, good).valid, true);
  const invalid = [
    null, {}, { ...good, GK: null }, { ...good, GK: good.CB }, { ...good, CB: good.GK },
    { ...good, RM: good.LM }, { ...good, ST: 'demo:player:missing' }, { ...good, EXTRA: good.ST },
  ];
  for (const lineup of invalid) {
    const result = validateLineup(club, lineup);
    assert.equal(result.valid, false);
    assert.ok(result.errors.length);
    assert.ok(result.errors.every(error => typeof error === 'string'));
  }
  const noKeeper = { ...club, players: club.players.filter(player => player.positionGroup !== 'goalkeeper') };
  assert.equal(createDefaultLineup(noKeeper).GK, null);
  assert.equal(validateLineup(noKeeper, createDefaultLineup(noKeeper)).valid, false);
});

test('default lineup reserves exact positions before assigning unmatched outfield slots', () => {
  const club = clone(createDemoCatalog().clubs[0]);
  club.players = club.players.filter(player => ['bagas', 'raka', 'nabil', 'ardi', 'yoga'].some(key => player.id.endsWith(`:${key}`)));
  const lineup = createDefaultLineup(club);
  assert.equal(lineup.LM, 'demo:player:raka');
  assert.equal(lineup.RM, 'demo:player:nabil');
  assert.equal(lineup.ST, 'demo:player:ardi');
  assert.equal(lineup.CB, 'demo:player:yoga');
  assert.equal(validateLineup(club, lineup).valid, true);
});

test('a refresh replaces only incoming club membership and preserves independent ratings and appearance', () => {
  const first = clone(imported(rawClub(1), rawClub(2)));
  const calibrated = first.clubs[0].players[4];
  calibrated.primaryPosition = 'ST';
  calibrated.profile = createPlayerProfile({
    playerId: calibrated.id, identityKind: 'real', primaryPosition: 'ST', preferredFoot: 'left', weakFoot: 4,
    attributes: { finishing: 88 }, source: 'independent-scouting', revision: 4,
    provenance: { finishing: 'assessment-9' }, confidence: 0.8, assessedAt: NOW,
    appearance: { status: 'custom', modelAssetId: 'athlete-local-101' },
  });
  const updatedClub = rawClub(1);
  updatedClub.players = updatedClub.players.filter(player => player.id !== 102);
  updatedClub.players.find(player => player.id === 105).number = 19;
  const incoming = imported(updatedClub);
  const merged = mergeCatalog(first, incoming);
  assert.equal(merged.revision, 2);
  assert.equal(merged.clubs.length, 2);
  assert.deepEqual(merged.clubs[1], first.clubs[1]);
  assert.equal(merged.clubs[0].players.some(player => player.id === 'api-football:player:102'), false);
  const carried = merged.clubs[0].players.find(player => player.id === calibrated.id);
  assert.equal(carried.number, 19);
  assert.deepEqual(carried.profile.attributes, calibrated.profile.attributes);
  assert.equal(carried.profile.ratings.revision, 4);
  assert.equal(carried.profile.ratings.provenance.finishing, 'assessment-9');
  assert.equal(carried.profile.preferredFoot, 'left');
  assert.equal(carried.profile.appearance.modelAssetId, 'athlete-local-101');
  assert.equal(carried.primaryPosition, 'ST');
  assert.equal(first.clubs[0].players.length, 6, 'merge leaves previous catalog untouched');
});

test('stable player calibration follows a transfer to another club without matching names or numbers', () => {
  const before = clone(imported(rawClub(1), rawClub(2)));
  const player = before.clubs[0].players[4];
  player.profile = createPlayerProfile({ playerId: player.id, identityKind: 'real', attributes: { finishing: 91 }, source: 'scouting' });
  const oldClub = rawClub(1), newClub = rawClub(2);
  const transferred = oldClub.players.find(item => item.id === 105);
  oldClub.players = oldClub.players.filter(item => item.id !== 105);
  newClub.players.push({ ...transferred, name: 'New display name', number: 33 });
  const after = mergeCatalog(before, imported(oldClub, newClub));
  assert.equal(after.clubs[0].players.some(item => item.id === player.id), false);
  const moved = after.clubs[1].players.find(item => item.id === player.id);
  assert.equal(moved.profile.attributes.finishing, 91);
  assert.equal(moved.name, 'New display name');
  assert.equal(moved.number, 33);
  const demoAndReal = mergeCatalog(createDemoCatalog(), imported(rawClub(3, 300)));
  assert.ok(demoAndReal.clubs[2].players.every(item => item.profile.overall === null));
});

test('a transfer across separate refreshes retains its profile through export, import and browser reload', () => {
  const before = clone(imported(rawClub(1), rawClub(2)));
  const player = before.clubs[0].players[4];
  player.primaryPosition = 'ST';
  player.profile = createPlayerProfile({
    playerId: player.id, identityKind: 'real', primaryPosition: 'ST', alternatePositions: ['CF'],
    preferredFoot: 'left', weakFoot: 4, skillMoves: 3,
    attributes: { finishing: 91, shortPassing: 78 }, source: 'independent-scouting', revision: 7,
    assessedAt: NOW, confidence: 0.8, provenance: { finishing: 'assessment-17' },
    attributeConfidence: { finishing: 0.9 }, appearance: { status: 'custom', modelAssetId: 'athlete-105', presetId: 'hair-105' },
  });
  const beforeCopy = clone(before);
  const source = rawClub(1);
  const moved = source.players.find(item => item.id === 105);
  source.players = source.players.filter(item => item.id !== 105);
  const departed = mergeCatalog(before, imported(source));
  assert.ok(departed.clubs.every(club => club.players.every(item => item.id !== player.id)), 'departed players have no stale club membership');
  assert.equal(departed.playerHistory.length, 1);
  assert.deepEqual(departed.playerHistory[0].profile, player.profile);
  assert.ok(Object.isFrozen(departed.playerHistory[0].profile.attributes));
  assert.equal(Object.hasOwn(departed.playerHistory[0], 'number'), false, 'history does not claim a current shirt number');
  const importedFile = parseRosterImport(JSON.stringify(departed), { now: NOW });
  assert.deepEqual(importedFile, departed);
  // This is the catalog restoration path used by loadInitialSquad().
  const saved = JSON.parse(JSON.stringify({ catalog: importedFile }));
  const restored = mergeCatalog(createDemoCatalog(), saved.catalog);
  assert.deepEqual(restored.playerHistory, departed.playerHistory);
  const unchangedRefresh = mergeCatalog(restored, imported(source));
  assert.deepEqual(unchangedRefresh.playerHistory, departed.playerHistory);

  const destination = rawClub(2);
  destination.players.push({ ...moved, name: 'Transferred player', number: 33 });
  const arrived = mergeCatalog(unchangedRefresh, imported(destination));
  const actual = arrived.clubs.find(club => club.id === 'api-football:team:2').players.find(item => item.id === player.id);
  assert.deepEqual(actual.profile, player.profile);
  assert.equal(actual.primaryPosition, 'ST');
  assert.equal(actual.name, 'Transferred player');
  assert.equal(actual.number, 33);
  assert.ok(arrived.clubs.find(club => club.id === 'api-football:team:1').players.every(item => item.id !== player.id));
  assert.equal(arrived.playerHistory, undefined, 'a returned player is no longer an orphan profile');
  assert.deepEqual(before, beforeCopy, 'a sequence of merges does not modify its source catalog');
});

test('appearance and role metadata survive a membership gap without inventing ratings for unrated players', () => {
  const before = clone(imported(rawClub(1), rawClub(2)));
  const player = before.clubs[0].players[4];
  player.primaryPosition = 'ST';
  player.profile = createPlayerProfile({
    playerId: player.id, identityKind: 'real', primaryPosition: 'ST', alternatePositions: ['CF'],
    preferredFoot: 'left', weakFoot: 4, skillMoves: 3, appearance: { presetId: 'chosen-hair' },
  });
  const source = rawClub(1), destination = rawClub(2);
  const departedPlayers = source.players.filter(item => item.id === 105 || item.id === 106);
  source.players = source.players.filter(item => !departedPlayers.includes(item));
  const departed = mergeCatalog(before, imported(source));
  assert.deepEqual(departed.playerHistory.map(item => item.id), [player.id], 'a wholly unknown profile needs no retained assessment');
  destination.players.push(...departedPlayers);
  const arrived = mergeCatalog(parseRosterImport(JSON.stringify(departed)), imported(destination));
  const players = arrived.clubs[1].players.filter(item => departedPlayers.some(rawPlayer => `api-football:player:${rawPlayer.id}` === item.id));
  assert.deepEqual(players.find(item => item.id === player.id).profile, player.profile);
  for (const item of players) {
    assert.ok(Object.values(item.profile.attributes).every(value => value === null));
    assert.equal(item.profile.overall, null);
    assert.equal(item.profile.ratings.source, 'unrated');
  }
});

test('an explicit assessment on a returning player replaces historical ratings and retains omitted appearance', () => {
  const before = clone(imported(rawClub(1), rawClub(2)));
  const player = before.clubs[0].players[4];
  player.profile = createPlayerProfile({
    playerId: player.id, identityKind: 'real', attributes: { finishing: 88, shortPassing: 79 },
    source: 'old-scouting', revision: 7, appearance: { modelAssetId: 'retained-athlete' },
  });
  const source = rawClub(1), destination = rawClub(2);
  destination.players.push(source.players.find(item => item.id === 105));
  source.players = source.players.filter(item => item.id !== 105);
  const departed = mergeCatalog(before, imported(source));
  const incoming = clone(imported(destination));
  incoming.clubs[0].players.at(-1).profile = createPlayerProfile({
    playerId: player.id, identityKind: 'real', attributes: { finishing: 94 }, source: 'new-scouting', revision: 1,
  });
  const arrived = mergeCatalog(departed, incoming).clubs[1].players.at(-1);
  assert.equal(arrived.profile.attributes.finishing, 94);
  assert.equal(arrived.profile.attributes.shortPassing, null, 'an explicit partial assessment is not filled from old ratings');
  assert.equal(arrived.profile.ratings.source, 'new-scouting');
  assert.equal(arrived.profile.ratings.revision, 1);
  assert.equal(arrived.profile.appearance.modelAssetId, 'retained-athlete');
});

test('invalid or contradictory history is rejected without mutating either catalog', () => {
  const before = imported(rawClub(1));
  const valid = { ...imported(rawClub(2)), playerHistory: [historyEntry('api-football:player:905')] };
  const changes = [
    data => { data.playerHistory = null; },
    data => { data.playerHistory = {}; },
    data => { data.playerHistory.push(clone(data.playerHistory[0])); },
    data => { data.playerHistory[0].profile.playerId = 'api-football:player:906'; },
    data => { data.playerHistory[0].id = data.playerHistory[0].profile.playerId = 'api-football:player:201'; },
    data => { data.playerHistory[0].profile.attributes.finishing = '91'; },
    data => { data.playerHistory[0].profile.attributes.finishing = 100; },
    data => { data.playerHistory[0].profile.attributes.unknownAbility = 90; },
    data => { data.playerHistory[0].profile.preferredFoot = 'both'; },
    data => { data.playerHistory[0].profile.weakFoot = 6; },
    data => { data.playerHistory[0].profile.skillMoves = 0; },
    data => { data.playerHistory[0].profile.ratings.confidence = 2; },
    data => { data.playerHistory[0].profile.ratings.attributeConfidence.finishing = 'high'; },
    data => { data.playerHistory[0].profile.appearance.modelAssetId = 'https://example.com/athlete.glb'; },
    data => { data.playerHistory[0].positionGroup = 'goalkeeper'; },
    data => { data.playerHistory[0].profile.primaryPosition = 'CB'; },
    data => { data.playerHistory[0].profile.roles.primary = 'CF'; },
    data => { data.playerHistory[0].profile.roles = 'ST'; },
  ];
  for (const change of changes) {
    const invalid = clone(valid);
    change(invalid);
    const beforeText = JSON.stringify(before), invalidText = JSON.stringify(invalid);
    assert.throws(() => parseRosterImport(invalid), TypeError);
    assert.throws(() => mergeCatalog(before, invalid), TypeError);
    assert.equal(JSON.stringify(before), beforeText);
    assert.equal(JSON.stringify(invalid), invalidText);
  }
  const conflict = { ...imported(rawClub(2)), playerHistory: [historyEntry('api-football:player:105')] };
  assert.doesNotThrow(() => parseRosterImport(conflict));
  assert.throws(() => mergeCatalog(before, conflict), /Riwayat impor bertentangan/, 'imported assessment cannot silently disappear into an untouched active record');
  assert.equal(before.clubs[0].players[4].profile.attributes.finishing, null);
});

test('history cannot attach prototype calibration or metadata to a real identity', () => {
  const base = imported(rawClub(1));
  for (const entry of [
    historyEntry('api-football:player:905', { identityKind: 'fictional', source: 'prototype-calibration' }),
    historyEntry('custom:player:905', { identityKind: 'real', source: 'prototype-calibration' }),
  ]) assert.throws(() => parseRosterImport({ ...base, playerHistory: [entry] }), /Kalibrasi pemain demo/);
  const historical = historyEntry('custom:player:905', {
    identityKind: 'fictional', source: 'prototype-calibration', weakFoot: 5, appearance: { presetId: 'fictional-hair' },
  });
  const before = parseRosterImport({ ...base, playerHistory: [historical] });
  const incoming = clone(imported(rawClub(2)));
  const player = incoming.clubs[0].players[4];
  player.id = historical.id;
  // The destination club is real even if a malformed import labels its profile fictional.
  player.profile = createPlayerProfile({ playerId: player.id, identityKind: 'fictional' });
  const beforeText = JSON.stringify(before);
  assert.throws(() => mergeCatalog(before, incoming), /Kalibrasi pemain demo/);
  assert.equal(JSON.stringify(before), beforeText);
  assert.equal(player.profile.weakFoot, null);
});

test('history bounds reject oversized imports and newly orphaned profile overflow atomically', () => {
  const base = clone(imported(rawClub(1)));
  const player = base.clubs[0].players[4];
  player.profile = createPlayerProfile({ playerId: player.id, identityKind: 'real', attributes: { finishing: 91 }, source: 'scouting' });
  const history = Array.from({ length: 128 }, (_, index) => historyEntry(`archive:player:${index + 1}`));
  const full = parseRosterImport({ ...base, playerHistory: history });
  assert.equal(full.playerHistory.length, 128);
  assert.deepEqual(parseRosterImport(JSON.stringify(full)), full);
  assert.throws(() => parseRosterImport({ ...base, playerHistory: [...history, historyEntry('archive:player:129')] }), /128/);
  const source = rawClub(1);
  source.players = source.players.filter(item => item.id !== 105);
  const incoming = imported(source);
  const fullText = JSON.stringify(full), incomingText = JSON.stringify(incoming);
  assert.throws(() => mergeCatalog(full, incoming), /Riwayat profil gabungan.*128/);
  assert.equal(JSON.stringify(full), fullText, 'capacity failure preserves all existing calibration and membership');
  assert.equal(JSON.stringify(incoming), incomingText);
});

test('an explicit incoming assessment replaces the old rating while retaining an omitted appearance', () => {
  const before = clone(imported(rawClub(1)));
  const player = before.clubs[0].players[4];
  player.profile = createPlayerProfile({ playerId: player.id, identityKind: 'real', attributes: { finishing: 80 }, source: 'scouting-a', appearance: { modelAssetId: 'local-model' } });
  const incoming = clone(imported(rawClub(1)));
  incoming.clubs[0].players[4].profile = createPlayerProfile({ playerId: player.id, identityKind: 'real', attributes: { finishing: 92 }, source: 'scouting-b', revision: 2 });
  const merged = mergeCatalog(before, incoming).clubs[0].players[4];
  assert.equal(merged.profile.attributes.finishing, 92);
  assert.equal(merged.profile.ratings.source, 'scouting-b');
  assert.equal(merged.profile.appearance.modelAssetId, 'local-model');
});

test('known foot and role metadata survive a roster refresh even before numeric scouting exists', () => {
  const before = clone(imported(rawClub(1)));
  const player = before.clubs[0].players[4];
  player.primaryPosition = 'ST';
  player.profile = createPlayerProfile({ playerId: player.id, identityKind: 'real', primaryPosition: 'ST', alternatePositions: ['CF'], preferredFoot: 'left', weakFoot: 4 });
  const merged = mergeCatalog(before, imported(rawClub(1))).clubs[0].players[4];
  assert.equal(merged.primaryPosition, 'ST');
  assert.equal(merged.profile.preferredFoot, 'left');
  assert.equal(merged.profile.weakFoot, 4);
  assert.deepEqual(merged.profile.alternatePositions, ['CF']);
  assert.equal(merged.profile.overall, null);
  assert.equal(merged.profile.ratings.source, 'unrated');
});

test('match setup is compact, frozen, independent and deterministically revisioned', () => {
  const catalog = clone(createDemoCatalog()), chosen = selection(catalog);
  const setup = createMatchSetup(catalog, chosen);
  assert.equal(setup.schemaVersion, 1);
  assert.equal(setup.catalogRevision, catalog.revision);
  assert.equal(setup.revision, createMatchSetup(catalog, chosen).revision);
  assert.ok(setup.revision.length < 64);
  assert.deepEqual(setup.lineups.home.map(player => player.slot), LINEUP_SLOTS);
  assert.equal(setup.lineups.home.length + setup.lineups.away.length, 10);
  assert.equal(setup.teams.home.name, 'NUSA FC');
  assert.ok(!Object.hasOwn(setup.teams.home, 'players'));
  assert.ok(Object.isFrozen(setup.lineups.home[0].profile.attributes));
  for (const side of ['home', 'away']) for (const player of setup.lineups[side]) assert.equal(player.profile.playerId, player.playerId);
  catalog.clubs[0].name = 'Changed later';
  catalog.clubs[0].players[4].profile.attributes.finishing = 1;
  chosen.homeLineup.ST = 'demo:player:ilham';
  assert.equal(setup.teams.home.name, 'NUSA FC');
  assert.equal(setup.lineups.home[4].profile.attributes.finishing, 84);
  assert.notEqual(createMatchSetup(catalog, chosen).revision, setup.revision);
  assert.throws(() => { setup.lineups.home[0].name = 'Changed'; }, TypeError);
});

test('match setup rejects identical clubs and a duplicated footballer across both teams', () => {
  const demo = createDemoCatalog();
  assert.throws(() => createMatchSetup(demo, { ...selection(demo), awayClubId: demo.clubs[0].id }), /dua klub/);
  const catalog = clone(imported(rawClub(1), rawClub(2)));
  const duplicate = clone(catalog.clubs[0].players[4]);
  catalog.clubs[1].players[4] = duplicate;
  assert.throws(() => createMatchSetup(catalog, selection(catalog)), /kedua tim/);
});
