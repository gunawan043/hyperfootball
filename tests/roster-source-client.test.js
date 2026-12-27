import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoCatalog, parseRosterImport, createDefaultLineup, validateLineup } from '../src/roster.js';
import { MAX_SOURCE_BYTES, applyRosterSource, fetchRosterSource } from '../src/roster-source-client.js';

const RAW = {
  get: 'players/squads', errors: [], results: 1, paging: { current: 1, total: 1 },
  response: [{
    team: { id: 4040, name: 'Fixture API United' },
    players: ['Goalkeeper', 'Defender', 'Midfielder', 'Midfielder', 'Attacker', 'Attacker']
      .map((position, index) => ({
        id: 404000 + index, name: 'API Player ' + index,
        number: index + 1, position, age: 24,
      })),
  }],
};
const incoming = parseRosterImport(RAW, { now: '2026-12-26T15:00:00.000Z' });
const payload = (status='ready') => ({
  status, catalog: incoming, refreshIntervalDays: 7,
  message: 'Skuad tersedia dari API-Football',
});
const response = (body, status=200, headers={}) => new Response(JSON.stringify(body),
  { status, headers: { 'Content-Type': 'application/json', ...headers } });

test('ready API catalog adds real clubs without losing fictional offline squads or fabricating OVR', async () => {
  const original = createDemoCatalog();
  const calls = [];
  const result = await fetchRosterSource(original, { fetcher: async (url, options) => {
    calls.push({ url, options });
    return response(payload());
  } });
  assert.equal(result.status, 'ready');
  assert.equal(result.importedClubs, 1);
  assert.deepEqual(calls.map(x => x.url), ['/api/squads']);
  assert.equal(calls[0].options.cache, 'no-store');
  assert.equal(calls[0].options.headers.Accept, 'application/json');
  assert.equal(result.catalog.clubs.length, 3);
  assert.deepEqual(result.catalog.clubs.slice(0,2).map(club => club.id),
    original.clubs.map(club => club.id));
  const realClub = result.catalog.clubs.find(club => club.id === 'api-football:team:4040');
  assert.ok(realClub);
  assert.equal(realClub.identityKind, 'real');
  assert.equal(realClub.source.provider, 'api-football');
  assert.equal(realClub.players[0].age, 24, 'real provider age persists without a synthetic OVR');
  assert.equal(realClub.players[0].profile.overall, null);
  assert.equal(validateLineup(realClub, createDefaultLineup(realClub)).valid, true);
  assert.equal(original.clubs.length, 2, 'must not mutate the persisted draft or original demo catalog');
});

test('not connected, provider unavailable, and partial stale data are explicit and non-destructive', async () => {
  const original = createDemoCatalog();
  const off = applyRosterSource(original, { status: 'unconfigured', catalog: null });
  assert.equal(off.catalog, original);
  assert.match(off.message, /belum dihubungkan/);
  assert.equal(off.importedClubs, 0);
  const unavailable = await fetchRosterSource(original, {
    fetcher: async () => response({ status:'unavailable', catalog:null, message:'Cache belum ada' }, 503),
  });
  assert.equal(unavailable.status, 'unavailable');
  assert.equal(unavailable.catalog, original);
  const partial = applyRosterSource(original, payload('partial'));
  assert.equal(partial.status, 'partial');
  assert.equal(partial.catalog.clubs.length, 3);
  assert.equal(partial.retrievedAt, incoming.source.retrievedAt);
});

test('invalid data never replaces catalog and errors preserve the original snapshot', async () => {
  const original = createDemoCatalog();
  const cases = [
    null, [], { status:'ready', catalog:null },
    { status:'ready', catalog: { clubs:[] } }, { status:'surprise', catalog:incoming },
    { status:'ready', catalog: { ...incoming, clubs: [incoming.clubs[0], incoming.clubs[0]] } },
  ];
  for (const value of cases) {
    assert.throws(() => applyRosterSource(original, value), TypeError);
    assert.equal(original.clubs.length, 2);
  }
  await assert.rejects(fetchRosterSource(original, { fetcher: async () =>
    new Response('<html>Vite fallback</html>', { status:200 }) }), TypeError);
  assert.equal(original.clubs.length, 2);
});

test('strict 2 MiB response limit rejects both advertised and unadvertised huge payloads', async () => {
  const original = createDemoCatalog();
  await assert.rejects(fetchRosterSource(original, { fetcher: async () =>
    response(payload(), 200, {'Content-Length': String(MAX_SOURCE_BYTES + 1)}) }), RangeError);
  await assert.rejects(fetchRosterSource(original, { fetcher: async () =>
    new Response('x'.repeat(MAX_SOURCE_BYTES + 1), {status:200}) }), RangeError);
  assert.equal(original.clubs.length, 2);
});

test('source request passes cancellation and never sends API credentials to the browser', async () => {
  const controller = new AbortController();
  let options;
  const promise = fetchRosterSource(createDemoCatalog(), { signal: controller.signal,
    fetcher: async (url, opts) => {
      options = opts;
      controller.abort();
      throw new DOMException('The operation was aborted.', 'AbortError');
    },
  });
  await assert.rejects(promise, {name:'AbortError'});
  assert.equal(options.signal, controller.signal);
  assert.equal(Object.keys(options.headers).join(','), 'Accept');
  assert.equal(options.method, 'GET');
});

test('provider age is optional and must be a credible integer; no arbitrary external photos are loaded', () => {
  const withAge = structuredClone(RAW);
  withAge.response[0].players[0].age = 19;
  const imported = parseRosterImport(withAge, { now: '2026-12-27T00:00:00Z' });
  assert.equal(imported.clubs[0].players[0].age, 19);
  assert.equal(imported.clubs[0].players[0].profile.overall, null);
  const withoutAge = structuredClone(RAW);
  delete withoutAge.response[0].players[0].age;
  assert.equal(Object.hasOwn(parseRosterImport(withoutAge).clubs[0].players[0], 'age'), false);
  for (const invalid of [0,-3,76,24.5,'24',Infinity]) {
    const bad = structuredClone(withAge);
    bad.response[0].players[0].age = invalid;
    assert.throws(()=>parseRosterImport(bad), TypeError);
  }
});
