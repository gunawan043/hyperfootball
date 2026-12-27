import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { configuredTeamIds, rosterResponse, rosterStatusResponse, playerStatsResponse, ROSTER_TTL_MS } from '../worker/roster-service.js';
import { createWorker } from '../worker/app.js';
import {parsePlayerSeasonPage} from '../src/api-player-season.js';

const T0 = Date.UTC(2026, 0, 1);
const TEST_KEY = 'fixture-only-provider-key';
const RAW_ERROR = 'PRIVATE_UPSTREAM_DIAGNOSTIC';
const migration = readFileSync(new URL('../drizzle/0000_roster_cache.sql', import.meta.url), 'utf8');
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
});

// This wrapper adapts actual SQLite statements to the small D1 surface used
// by the service. SQL parsing, conditions, updates and locks run in SQLite.
function database(t) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(migration);
  t.after(() => sqlite.close());
  const DB = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async first() { return statement.get(...args) ?? null; },
        async run() {
          const result = statement.run(...args);
          return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
        },
      };
    },
  };
  return { DB, sqlite };
}

function squad(teamId = 40, name = 'Fixture United') {
  return {
    get: 'players/squads', parameters: { team: String(teamId) }, errors: [], results: 1,
    paging: { current: 1, total: 1 },
    response: [{
      team: { id: teamId, name },
      players: ['Goalkeeper', 'Defender', 'Midfielder', 'Midfielder', 'Attacker'].map((position, index) => ({
        id: teamId * 100 + index + 1, name: `Fixture player ${index + 1}`,
        number: index === 4 ? null : index + 1, position,
      })),
    }],
  };
}

function provider(handler) {
  const calls = [];
  const fetcher = async (url, options) => {
    assert.equal(new URL(url).origin, 'https://v3.football.api-sports.io');
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error', 'credentials must not follow upstream redirects');
    assert.equal(options.headers['x-apisports-key'], TEST_KEY);
    assert.ok(options.signal instanceof AbortSignal);
    calls.push(String(url));
    return handler(new URL(url), calls.length);
  };
  return { calls, fetcher };
}

test('an unconfigured provider or missing database does not make upstream calls', async () => {
  const neverFetch = async () => assert.fail('No provider call should be attempted');
  for (const key of [undefined, null, '', '   ']) {
    const response = await rosterResponse({ API_FOOTBALL_KEY: key }, { fetcher: neverFetch, now: T0 });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = await response.json();
    assert.equal(body.status, 'unconfigured');
    assert.equal(body.catalog, null);
  }
  const unavailable = await rosterResponse({ API_FOOTBALL_KEY: TEST_KEY }, { fetcher: neverFetch, now: T0 });
  assert.equal(unavailable.status, 503);
  assert.equal((await unavailable.json()).status, 'unavailable');
});


test('corrupted unexpired D1 squad cache refreshes immediately without losing stable identities', async t => {
  const { DB, sqlite } = database(t);
  const env = { DB, API_FOOTBALL_KEY: TEST_KEY, FOOTBALL_TEAM_IDS: '40' };
  let calls = 0;
  const mock = provider(() => json(squad(40, ++calls === 1 ? 'Original Club' : 'Recovered Club')));
  const first = await (await rosterResponse(env, { fetcher: mock.fetcher, now: T0 })).json();
  assert.equal(first.status, 'ready');
  const id = first.catalog.clubs[0].players[0].id;
  sqlite.prepare('UPDATE roster_cache SET payload = ? WHERE cache_key = ?')
    .run('{malformed-json', 'squad:40');
  const now = T0 + 1000;
  const recovered = await (await rosterResponse(env, { fetcher: mock.fetcher, now })).json();
  assert.equal(recovered.status, 'ready');
  assert.equal(recovered.catalog.clubs[0].name, 'Recovered Club');
  assert.equal(recovered.catalog.clubs[0].players[0].id, id);
  assert.equal(mock.calls.length, 2, 'refresh should not wait for the week-long TTL');
  const row = sqlite.prepare('SELECT payload, fetched_at, expires_at FROM roster_cache WHERE cache_key = ?').get('squad:40');
  assert.equal(JSON.parse(row.payload).name, 'Recovered Club');
  assert.equal(row.fetched_at, now);
  assert.equal(row.expires_at, now + ROSTER_TTL_MS);
});

test('missing worker env preserves the unconfigured response contract', async () => {
  const response = await rosterResponse(undefined, { fetcher: () => assert.fail('provider must not be called') });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'unconfigured');
});

test('server club IDs are bounded positive integers and invalid configuration never reaches the provider', async t => {
  assert.equal(configuredTeamIds(undefined), null);
  assert.equal(configuredTeamIds('  '), null);
  assert.deepEqual(configuredTeamIds('40, 42,40'), [40, 42]);
  for (const ids of ['0', '-1', '1.5', '1e2', '1,,2', '1000000000', '1,2,3,4,5,6,7,8,9', '40&secret=anything']) {
    assert.throws(() => configuredTeamIds(ids));
  }
  const { DB } = database(t);
  const response = await rosterResponse({ DB, API_FOOTBALL_KEY: TEST_KEY, FOOTBALL_TEAM_IDS: '40,invalid' }, {
    fetcher: async () => assert.fail('Invalid config must not call the provider'), now: T0,
  });
  assert.equal(response.status, 503);
  const text = await response.text();
  assert.equal(JSON.parse(text).status, 'unavailable');
  assert.equal(text.includes(TEST_KEY), false);
  assert.equal(text.includes('40,invalid'), false);
});

test('successful provider data is normalized, cached for a week and refreshed after expiry', async t => {
  const { DB, sqlite } = database(t);
  const env = { DB, API_FOOTBALL_KEY: TEST_KEY, FOOTBALL_TEAM_IDS: '40' };
  const mock = provider((url, call) => {
    assert.equal(url.pathname, '/players/squads');
    assert.equal(url.searchParams.get('team'), '40');
    return json(squad(40, call === 1 ? 'Fixture United' : 'Fixture United Updated'));
  });
  const first = await (await rosterResponse(env, { fetcher: mock.fetcher, now: T0 })).json();
  assert.equal(first.status, 'ready');
  assert.equal(first.refreshIntervalDays, 7);
  const club = first.catalog.clubs[0];
  assert.equal(club.id, 'api-football:team:40');
  assert.equal(club.players[4].id, 'api-football:player:4005');
  assert.equal(club.players[4].number, null);
  assert.equal(club.players[4].profile.playerId, club.players[4].id);
  assert.equal(club.players[4].profile.overall, null);
  assert.ok(Object.values(club.players[4].profile.attributes).every(value => value === null));
  assert.equal(club.source.retrievedAt, new Date(T0).toISOString());
  assert.equal(club.source.sourceUpdatedAt, null);
  assert.equal(club.source.stale, false);
  const row = sqlite.prepare('SELECT fetched_at, expires_at, lock_until FROM roster_cache WHERE cache_key = ?').get('squad:40');
  assert.equal(row.fetched_at, T0);
  assert.equal(row.expires_at, T0 + ROSTER_TTL_MS);
  assert.equal(row.lock_until, 0);

  const hit = await (await rosterResponse(env, { fetcher: mock.fetcher, now: T0 + ROSTER_TTL_MS - 1 })).json();
  assert.equal(mock.calls.length, 1);
  assert.equal(hit.catalog.clubs[0].name, 'Fixture United');
  assert.equal(hit.catalog.clubs[0].source.retrievedAt, new Date(T0).toISOString());
  const refreshedAt = T0 + ROSTER_TTL_MS + 1;
  const refreshed = await (await rosterResponse(env, { fetcher: mock.fetcher, now: refreshedAt })).json();
  assert.equal(mock.calls.length, 2);
  assert.equal(refreshed.status, 'ready');
  assert.equal(refreshed.catalog.clubs[0].name, 'Fixture United Updated');
  assert.equal(refreshed.catalog.clubs[0].players[4].id, club.players[4].id);
  assert.equal(refreshed.catalog.clubs[0].source.retrievedAt, new Date(refreshedAt).toISOString());
});

test('quota, authentication and malformed feed failures retain last-good squads and back off retries', async t => {
  const cases = [
    ['quota', () => json({ error: `${RAW_ERROR}:${TEST_KEY}` }, 429)],
    ['authentication', () => json({ error: `${RAW_ERROR}:${TEST_KEY}` }, 401)],
    ['provider', () => json({ ...squad(), errors: { access: `${RAW_ERROR}:${TEST_KEY}` } })],
    ['invalid-data', () => new Response(`${RAW_ERROR}:${TEST_KEY}`, { status: 200 })],
  ];
  for (const [code, failingResponse] of cases) await t.test(code, async sub => {
    const { DB, sqlite } = database(sub);
    const env = { DB, API_FOOTBALL_KEY: TEST_KEY, FOOTBALL_TEAM_IDS: '40' };
    let failing = false;
    const mock = provider(() => failing ? failingResponse() : json(squad()));
    await rosterResponse(env, { fetcher: mock.fetcher, now: T0 });
    failing = true;
    const failedAt = T0 + ROSTER_TTL_MS + 10;
    const response = await rosterResponse(env, { fetcher: mock.fetcher, now: failedAt });
    assert.equal(response.status, 200, 'a valid cached squad remains usable');
    const text = await response.text(), body = JSON.parse(text);
    assert.equal(body.status, 'partial');
    assert.equal(body.catalog.clubs[0].name, 'Fixture United');
    assert.equal(body.catalog.clubs[0].source.stale, true);
    assert.equal(body.catalog.clubs[0].source.retrievedAt, new Date(T0).toISOString());
    assert.equal(text.includes(TEST_KEY), false);
    assert.equal(text.includes(RAW_ERROR), false);
    const row = sqlite.prepare('SELECT error_code, retry_after, payload, lock_until FROM roster_cache WHERE cache_key = ?').get('squad:40');
    assert.equal(row.error_code, code);
    assert.ok(row.retry_after > failedAt);
    assert.equal(row.lock_until, 0);
    assert.equal(JSON.parse(row.payload).name, 'Fixture United');

    const backedOff = await (await rosterResponse(env, { fetcher: mock.fetcher, now: failedAt + 5 * 60 * 1000 })).json();
    assert.equal(backedOff.status, 'partial');
    assert.equal(mock.calls.length, 2, 'backoff prevents repeated upstream failures from consuming quota');
    failing = false;
    const recovered = await (await rosterResponse(env, { fetcher: mock.fetcher, now: row.retry_after + 1 })).json();
    assert.equal(recovered.status, 'ready');
    assert.equal(mock.calls.length, 3);
  });
});

test('simultaneous cache misses share one refresh lease instead of duplicating provider requests', { timeout: 3000 }, async t => {
  const { DB } = database(t);
  const env = { DB, API_FOOTBALL_KEY: TEST_KEY, FOOTBALL_TEAM_IDS: '40' };
  let enter, release;
  const entered = new Promise(resolve => { enter = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const mock = provider(async () => { enter(); await gate; return json(squad()); });
  const first = rosterResponse(env, { fetcher: mock.fetcher, now: T0 });
  await entered;
  const second = await rosterResponse(env, { fetcher: mock.fetcher, now: T0 });
  assert.equal(mock.calls.length, 1);
  assert.equal(second.status, 503, 'a cold pending refresh does not invent a squad');
  assert.equal((await second.json()).catalog, null);
  release();
  assert.equal((await (await first).json()).status, 'ready');
  const cached = await (await rosterResponse(env, { fetcher: mock.fetcher, now: T0 + 1 })).json();
  assert.equal(cached.status, 'ready');
  assert.equal(mock.calls.length, 1);
});

test('default Al Nassr lookup uses the unique Saudi result and caches the discovered identity', async t => {
  const { DB } = database(t);
  const env = { DB, API_FOOTBALL_KEY: TEST_KEY };
  const discoveredId = 8675309;
  const mock = provider(url => {
    if (url.pathname === '/teams') {
      assert.equal(url.searchParams.get('search'), 'Al Nassr');
      return json({ errors: [], response: [
        { team: { id: 123, name: 'Al Nassr', country: 'United Arab Emirates' } },
        { team: { id: discoveredId, name: 'Al-Nassr FC', country: 'Saudi Arabia' } },
      ] });
    }
    assert.equal(url.pathname, '/players/squads');
    assert.equal(url.searchParams.get('team'), String(discoveredId), 'team identity must come from the lookup response');
    return json(squad(discoveredId, 'Al-Nassr FC'));
  });
  const body = await (await rosterResponse(env, { fetcher: mock.fetcher, now: T0 })).json();
  assert.equal(body.status, 'ready');
  assert.equal(body.catalog.clubs[0].id, `api-football:team:${discoveredId}`);
  await rosterResponse(env, { fetcher: mock.fetcher, now: T0 + ROSTER_TTL_MS + 1 });
  assert.equal(mock.calls.filter(url => new URL(url).pathname === '/teams').length, 1);
  assert.equal(mock.calls.filter(url => new URL(url).pathname === '/players/squads').length, 2);
});

test('ambiguous, non-Saudi or malformed lookup identities do not select an arbitrary club', async t => {
  const cases = [
    ['wrong-country', [{ team: { id: 500, name: 'Al Nassr', country: 'United Arab Emirates' } }]],
    ['ambiguous', [
      { team: { id: 500, name: 'Al Nassr', country: 'Saudi Arabia' } },
      { team: { id: 501, name: 'Al Nassr FC', country: 'Saudi Arabia' } },
    ]],
    ['unsafe-discovered-id', [{ team: { id: 1e21, name: 'Al Nassr', country: 'Saudi Arabia' } }]],
  ];
  for (const [label, response] of cases) await t.test(label, async sub => {
    const { DB, sqlite } = database(sub);
    const mock = provider(url => {
      assert.equal(url.pathname, '/teams');
      return json({ errors: [], response });
    });
    const result = await rosterResponse({ DB, API_FOOTBALL_KEY: TEST_KEY }, { fetcher: mock.fetcher, now: T0 });
    assert.equal(result.status, 503);
    assert.equal((await result.json()).catalog, null);
    assert.equal(mock.calls.length, 1);
    assert.equal(sqlite.prepare('SELECT payload FROM roster_cache WHERE cache_key = ?').get('lookup:saudiarabia:alnassr').payload, null,
      'a rejected identity must not be retained in the long-lived lookup cache');
  });
});

test('redirects, excessive response bodies and mismatched club data cannot enter the cache', async t => {
  const limit = 1024 * 1024;
  const cases = [
    ['redirect', () => Response.redirect('https://untrusted.example/redirect-target', 302)],
    ['announced-size', () => json(squad(), 200, { 'Content-Length': String(limit + 1) })],
    ['streamed-size', () => new Response('x'.repeat(limit + 1), { headers: { 'Content-Type': 'application/json' } })],
    ['wrong-team', () => json(squad(41, 'Wrong Club'))],
  ];
  for (const [label, response] of cases) await t.test(label, async sub => {
    const { DB, sqlite } = database(sub);
    const mock = provider(response);
    const result = await rosterResponse({ DB, API_FOOTBALL_KEY: TEST_KEY, FOOTBALL_TEAM_IDS: '40' }, { fetcher: mock.fetcher, now: T0 });
    assert.equal(result.status, 503);
    const text = await result.text();
    assert.equal(JSON.parse(text).catalog, null);
    assert.equal(text.includes(TEST_KEY), false);
    assert.equal(text.includes('untrusted.example'), false);
    assert.equal(sqlite.prepare('SELECT payload FROM roster_cache WHERE cache_key = ?').get('squad:40').payload, null);
    assert.equal(mock.calls.length, 1);
  });
});

test('one unavailable club returns the successful configured club with an explicit partial status', async t => {
  const { DB } = database(t);
  const mock = provider(url => url.searchParams.get('team') === '40' ? json(squad()) : json({ error: RAW_ERROR }, 500));
  const result = await rosterResponse({ DB, API_FOOTBALL_KEY: TEST_KEY, FOOTBALL_TEAM_IDS: '40,42' }, { fetcher: mock.fetcher, now: T0 });
  const body = await result.json();
  assert.equal(result.status, 200);
  assert.equal(body.status, 'partial');
  assert.equal(body.catalog.clubs.length, 1);
  assert.equal(body.catalog.clubs[0].id, 'api-football:team:40');
});

test('the Worker routes static assets, HEAD, API reads and unsupported methods explicitly', async () => {
  const app = createWorker({
    '/index.html': { type: 'text/html; charset=utf-8', body: '<main>Fixture game</main>' },
    '/assets/game-123.js': { type: 'text/javascript; charset=utf-8', body: 'export const fixture = true;' },
    '/api/squads': { type: 'text/plain', body: 'must not override API route' },
  });
  const request = (path, method = 'GET') => app.fetch(new Request(`https://hyperfootball.example${path}`, { method }), {});
  const home = await request('/');
  assert.equal(home.status, 200);
  assert.equal(await home.text(), '<main>Fixture game</main>');
  assert.match(home.headers.get('content-type'), /text\/html/u);
  assert.equal(home.headers.get('cache-control'), 'no-cache');
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  const version = await request('/api/version');
  assert.equal(version.status, 200);
  assert.deepEqual(await version.json(), { revision: 'unknown' });
  assert.equal(version.headers.get('cache-control'), 'no-store');
  assert.equal((await request('/api/version', 'HEAD')).status, 200);
  assert.equal(await (await request('/api/version', 'HEAD')).text(), '');
    const asset = await request('/assets/game-123.js');
  assert.match(asset.headers.get('cache-control'), /immutable/u);
  const head = await request('/', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(head.headers.get('content-type'), home.headers.get('content-type'));
  assert.equal((await request('/missing')).status, 404);
  assert.equal((await request('/api/missing')).status, 404);
  const api = await request('/api/squads?team=999');
  assert.equal((await api.json()).status, 'unconfigured');
  const post = await request('/', 'POST');
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
  const apiHead = await request('/api/squads', 'HEAD');
  assert.equal(apiHead.status, 405);
  assert.equal(apiHead.headers.get('allow'), 'GET');
  assert.equal(await apiHead.text(), '');
});

for (const outcome of ['success', 'failure']) {
  test(`expired refresh lease cannot overwrite a newer squad on late ${outcome}`, { timeout: 3000 }, async t => {
    const { DB, sqlite } = database(t);
    const env = { DB, API_FOOTBALL_KEY: TEST_KEY, FOOTBALL_TEAM_IDS: '40' };
    const started = Promise.withResolvers();
    const delayed = Promise.withResolvers();
    const first = rosterResponse(env, { now: T0, fetcher: () => {
      started.resolve();
      return delayed.promise;
    } });
    await started.promise;
    const second = await rosterResponse(env, { now: T0 + 21000, fetcher: () => json(squad(40, 'New club')) });
    assert.equal((await second.json()).status, 'ready');
    delayed.resolve(outcome === 'success' ? json(squad(40, 'Old club')) : json({}, 429));
    const body = await (await first).json();
    assert.equal(body.catalog.clubs[0].name, 'New club');
    const row = sqlite.prepare('SELECT * FROM roster_cache').get();
    assert.equal(row.fetched_at, T0 + 21000);
    assert.equal(row.retry_after, 0);
    assert.equal(row.error_code, null);
    assert.equal(JSON.parse(row.payload).name, 'New club');
  });
}

test('a transfer conflict between cached squads blocks publication until the feed agrees', async t => {
  const { DB } = database(t);
  const env = { DB, API_FOOTBALL_KEY: TEST_KEY, FOOTBALL_TEAM_IDS: '40,41' };
  const fetcher = url => {
    const data = squad(Number(new URL(url).searchParams.get('team')));
    data.response[0].players[0].id = 4001;
    return json(data);
  };
  const response = await rosterResponse(env, { now: T0, fetcher });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).catalog, null);
  const recovered = await rosterResponse(env, { now: T0 + ROSTER_TTL_MS + 1,
    fetcher: url => json(squad(Number(new URL(url).searchParams.get('team')))) });
  assert.equal((await recovered.json()).status, 'ready');
});

test('a failed Al Nassr lookup refresh is disclosed even with a fresh squad', async t => {
  const { DB } = database(t);
  const env = { DB, API_FOOTBALL_KEY: TEST_KEY };
  const fetcher = url => new URL(url).pathname === '/teams'
    ? json({ errors: [], response: [{ team: { id: 40, name: 'Al Nassr', country: 'Saudi Arabia' } }] })
    : json(squad(40, 'Al Nassr'));
  await rosterResponse(env, { now: T0, fetcher });
  const now = T0 + 31 * 86400000;
  const response = await rosterResponse(env, { now,
    fetcher: url => new URL(url).pathname === '/teams' ? json({}, 429) : fetcher(url) });
  const body = await response.json();
  assert.equal(body.status, 'partial');
  assert.match(body.message, /pencarian lama/);
  assert.equal(body.catalog.clubs[0].source.stale, false);
  assert.equal(body.catalog.clubs[0].source.retrievedAt, new Date(now).toISOString());
});

test('deployment revision is traceable and invalid revision strings are not reflected', async () => {
  const assets = { '/index.html': { type: 'text/html', body: '<main>Game</main>' } };
  for (const [input, expected] of [
    ['A'.repeat(40), 'a'.repeat(40)],
    ['7ac8f21', '7ac8f21'],
    ['fake\r\nX-Injected: true', 'unknown'],
    ['', 'unknown'],
  ]) {
    const worker = createWorker(assets, { revision: input });
    const page = await worker.fetch(new Request('https://test.invalid/'), {});
    assert.equal(page.headers.get('x-hyperfootball-revision'), expected);
    const version = await worker.fetch(new Request('https://test.invalid/api/version'), {});
    assert.deepEqual(await version.json(), { revision: expected });
    assert.equal(version.headers.get('cache-control'), 'no-store');
  }
});


test('readiness endpoint checks secret and D1 schema without consuming provider quota', async t => {
  const { DB } = database(t);
  const worker = createWorker({ '/index.html': { type:'text/html', body:'Game' } });
  const request = (env, method='GET') => worker.fetch(
    new Request('https://hyperfootball.test/api/roster-status', { method }), env);
  const missing = await request({});
  assert.equal(missing.status, 200);
  assert.equal((await missing.json()).status, 'unconfigured');
  const configured = await request({
    DB, API_FOOTBALL_KEY: TEST_KEY, FOOTBALL_TEAM_IDS:'40,42,40',
    FOOTBALL_ENRICH_TEAM_METADATA:'1',
  });
  const body = await configured.json();
  assert.equal(body.status, 'configured');
  assert.equal(body.liveVerified, false);
  assert.equal(body.metadataEnabled, true);
  assert.equal(body.clubsConfigured, 2);
  assert.equal(body.selectionMode, 'allowlisted-ids');
  assert.equal(configured.headers.get('cache-control'), 'no-store');
  assert.equal(configured.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(!JSON.stringify(body).includes(TEST_KEY));
  assert.ok(!JSON.stringify(body).includes('40,42,40'));
  assert.equal((await request({ DB, API_FOOTBALL_KEY:TEST_KEY })).json instanceof Function, true);
  assert.equal((await (await request({ DB, API_FOOTBALL_KEY:TEST_KEY })).json()).selectionMode,
    'verified-default-search');
  assert.equal((await request({ API_FOOTBALL_KEY:TEST_KEY })).status, 503);
  const invalid = await request({ DB, API_FOOTBALL_KEY:TEST_KEY, FOOTBALL_TEAM_IDS:'40,bad' });
  assert.equal((await invalid.json()).status, 'invalid-configuration');
  const schemaMissing = await request({
    DB:{ prepare(){throw new Error('SQLite no such table: roster_cache');} },
    API_FOOTBALL_KEY:TEST_KEY,
  });
  assert.equal((await schemaMissing.json()).status, 'storage-unavailable');
  assert.equal((await request({}, 'HEAD')).status, 405);
});

test('opt-in real team country metadata is allowlisted, cached 30 days, and does not fake league/OVR', async t => {
  const { DB } = database(t);
  const env = {
    DB, API_FOOTBALL_KEY: TEST_KEY, FOOTBALL_TEAM_IDS:'40,42',
    FOOTBALL_ENRICH_TEAM_METADATA:'1',
  };
  const mock = provider(url => {
    const id=Number(url.searchParams.get(url.pathname === '/teams'?'id':'team'));
    if(url.pathname === '/teams')return json({
      get:'teams',errors:[],results:1,
      response:[{team:{id,name:'Fixture '+id,
        country:id===40?'England':'Indonesia'}}],
    });
    if(url.pathname === '/players/squads'){
      const data=squad(id);
      data.response[0].players[0].age=26;
      return json(data);
    }
    assert.fail('Only the two documented allowlisted upstream paths are permitted');
  });
  const first = await (await rosterResponse(env, {fetcher:mock.fetcher,now:T0})).json();
  assert.equal(first.status, 'ready');
  assert.deepEqual(first.catalog.clubs.map(x=>x.country), ['England','Indonesia']);
  assert.equal(first.catalog.clubs[0].league, undefined, 'never invent a competition');
  assert.equal(first.catalog.clubs[0].players[0].age, 26);
  assert.equal(first.catalog.clubs[0].players[0].profile.overall, null);
  assert.equal(mock.calls.filter(x=>x.includes('/teams?')).length,2);
  const cached = await (await rosterResponse(env, {
    fetcher:mock.fetcher,now:T0+ROSTER_TTL_MS-1,
  })).json();
  assert.equal(cached.status,'ready');
  assert.equal(mock.calls.length,4,'both weekly squads and monthly team metadata use cache');
  const afterWeek = await (await rosterResponse(env, {
    fetcher:mock.fetcher,now:T0+ROSTER_TTL_MS+1,
  })).json();
  assert.equal(afterWeek.status,'ready');
  assert.equal(mock.calls.length,6,'only the two squads refresh after seven days');
  const afterMonth=await (await rosterResponse(env, {
    fetcher:mock.fetcher,now:T0+31*86400000,
  })).json();
  assert.equal(afterMonth.status,'ready');
  assert.equal(mock.calls.length,10,'both monthly metadata and squads refresh');
  assert.ok(mock.calls.every(url=>/\/teams\?id=(?:40|42)$|\/players\/squads\?team=(?:40|42)$/.test(url)));
});

test('country metadata failure leaves valid squads usable and respects retry backoff', async t => {
  const { DB } = database(t);
  const env={ DB, API_FOOTBALL_KEY:TEST_KEY, FOOTBALL_TEAM_IDS:'40',
    FOOTBALL_ENRICH_TEAM_METADATA:'1' };
  let metadataRequests=0;
  const mock=provider(url=>{
    if(url.pathname === '/teams'){
      metadataRequests++;
      return json({error:'SECRET_UPSTREAM_DETAILS'},429);
    }
    return json(squad(40));
  });
  const first=await (await rosterResponse(env,{fetcher:mock.fetcher,now:T0})).json();
  assert.equal(first.status,'partial');
  assert.equal(first.catalog.clubs[0].players.length,5);
  assert.equal(first.catalog.clubs[0].country,undefined);
  assert.ok(!JSON.stringify(first).includes('SECRET_UPSTREAM_DETAILS'));
  assert.equal(metadataRequests,1);
  const cached=await (await rosterResponse(env,{fetcher:mock.fetcher,now:T0+60000})).json();
  assert.equal(cached.status,'partial');
  assert.equal(metadataRequests,1,'failed metadata refresh backs off');
});

test('read-only readiness lists validated D1 cache counts without exposing club IDs or secrets', async t => {
  const { DB, sqlite } = database(t);
  const env={DB,API_FOOTBALL_KEY:TEST_KEY,FOOTBALL_TEAM_IDS:'40,42'};
  const initial=await (await rosterStatusResponse(env,{now:T0})).json();
  assert.equal(initial.status,'configured');
  assert.deepEqual(initial.cache,{
    cachedClubs:0,freshClubs:0,staleClubs:0,retryingClubs:0,lastFetchedAt:null,
  });
  let providerCalls=0;
  const source=provider(url=>{
    providerCalls++;
    return json(squad(Number(url.searchParams.get('team'))));
  });
  const synced=await (await rosterResponse(env,{
    fetcher:source.fetcher,now:T0,
  })).json();
  assert.equal(synced.status,'ready');
  assert.equal(providerCalls,2);
  const response=await rosterStatusResponse(env,{now:T0+60000});
  const status=await response.json();
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(status.liveVerified,false,'cached provider imports do not prove current authentication');
  assert.equal(status.clubsConfigured,2);
  assert.equal(status.cache.cachedClubs,2);
  assert.equal(status.cache.freshClubs,2);
  assert.equal(status.cache.staleClubs,0);
  assert.equal(status.cache.lastFetchedAt,new Date(T0).toISOString());
  assert.equal(providerCalls,2,'status must not call the provider');
  assert.ok(!JSON.stringify(status).includes(TEST_KEY));
  assert.ok(!JSON.stringify(status).includes('api-football:team:40'));
  assert.ok(!JSON.stringify(status).includes('api-football:team:42'));

  sqlite.prepare('UPDATE roster_cache SET expires_at = ?, retry_after = ? WHERE cache_key = ?')
    .run(T0-1,T0+90000,'squad:40');
  const stale=await (await rosterStatusResponse(env,{now:T0+60000})).json();
  assert.equal(stale.cache.freshClubs,1);
  assert.equal(stale.cache.staleClubs,1);
  assert.equal(stale.cache.retryingClubs,1);
  sqlite.prepare('UPDATE roster_cache SET payload = ? WHERE cache_key = ?')
    .run('corrupted-json','squad:42');
  const corrupted=await (await rosterStatusResponse(env,{now:T0+60000})).json();
  assert.equal(corrupted.cache.cachedClubs,1);
  assert.equal(corrupted.cache.staleClubs,1);
  assert.equal(corrupted.cache.freshClubs,0);
});

test('default searched club has zero verified cache until lookup and squad refresh succeed', async t=>{
  const {DB}=database(t);
  const env={DB,API_FOOTBALL_KEY:TEST_KEY};
  const before=await (await rosterStatusResponse(env,{now:T0})).json();
  assert.equal(before.status,'configured');
  assert.equal(before.cache.cachedClubs,0);
  assert.equal(before.clubsConfigured,1);
  const mock=provider(url=> url.pathname==='/teams'
    ?json({get:'teams',errors:[],results:1,
      response:[{team:{id:40,name:'Al Nassr',country:'Saudi Arabia'}}]})
    :json(squad(40,'Al Nassr')));
  const roster=await (await rosterResponse(env,{now:T0,fetcher:mock.fetcher})).json();
  assert.equal(roster.status,'ready');
  const after=await (await rosterStatusResponse(env,{now:T0+2000})).json();
  assert.equal(after.selectionMode,'verified-default-search');
  assert.equal(after.cache.cachedClubs,1);
  assert.equal(after.cache.freshClubs,1);
  assert.equal(after.cache.lastFetchedAt,new Date(T0).toISOString());
  assert.equal(mock.calls.length,2,'status performs no lookup/refetch');
});

test('shared D1 quota status counts only upstream calls, not repeated roster page views', async t=>{
  const {DB}=database(t);
  const env={DB,API_FOOTBALL_KEY:TEST_KEY,FOOTBALL_TEAM_IDS:'40,42'};
  const mock=provider(url=>{
    assert.equal(url.pathname,'/players/squads');
    return json(squad(Number(url.searchParams.get('team'))));
  });
  const initial=await (await rosterStatusResponse(env,{now:T0})).json();
  assert.equal(initial.quota.workerRequestsToday,0);
  const first=await (await rosterResponse(env,{fetcher:mock.fetcher,now:T0})).json();
  assert.equal(first.status,'ready');
  assert.equal(first.catalog.clubs.length,2);
  assert.equal(mock.calls.length,2);
  for(let i=0;i<15;i++)
    assert.equal((await (await rosterResponse(env,{
      fetcher:mock.fetcher,now:T0+1000+i,
    })).json()).status,'ready');
  assert.equal(mock.calls.length,2);
  const status=await (await rosterStatusResponse(env,{now:T0+10000})).json();
  assert.equal(status.quota.workerRequestsToday,2);
  assert.equal(status.quota.workerRemainingToday,78);
  assert.equal(status.quota.workerRequestsThisMinute,2);
  assert.equal(status.quota.source,'worker-local-reservations');
  assert.equal(JSON.stringify(status).includes(TEST_KEY),false);
});

test('optional team metadata costs one call per club per 30 days, never per page view', async t=>{
  const {DB}=database(t);
  const env={DB,API_FOOTBALL_KEY:TEST_KEY,FOOTBALL_TEAM_IDS:'40,42'};
  const mock=provider(url=>{
    const id=Number(url.searchParams.get(url.pathname==='/teams'?'id':'team'));
    return url.pathname==='/teams'
      ? json({get:'teams',errors:[],results:1,response:[{
        team:{id,name:'Fixture '+id,country:'Indonesia'},
      }]})
      :json(squad(id));
  });
  await rosterResponse(env,{fetcher:mock.fetcher,now:T0});
  assert.equal(mock.calls.length,2);
  env.FOOTBALL_ENRICH_TEAM_METADATA='1';
  const enriched=await (await rosterResponse(env,{
    fetcher:mock.fetcher,now:T0+60_000,
  })).json();
  assert.equal(enriched.status,'ready');
  assert.equal(enriched.catalog.clubs[0].country,'Indonesia');
  assert.equal(enriched.catalog.clubs[1].country,'Indonesia');
  assert.equal(mock.calls.length,4);
  await rosterResponse(env,{fetcher:mock.fetcher,now:T0+120_000});
  assert.equal(mock.calls.length,4);
  const status=await (await rosterStatusResponse(env,{now:T0+120_000})).json();
  assert.equal(status.quota.workerRequestsToday,4);
});

test('remaining provider quota header stops later requests before consuming last 20 calls',async t=>{
  const {DB,sqlite}=database(t);
  const env={DB,API_FOOTBALL_KEY:TEST_KEY,FOOTBALL_TEAM_IDS:'40'};
  const first=provider(()=>json(squad(40),200,{
    'x-ratelimit-requests-remaining':'19',
  }));
  const ready=await (await rosterResponse(env,{fetcher:first.fetcher,now:T0})).json();
  assert.equal(ready.status,'ready');
  const status=await (await rosterStatusResponse(env,{now:T0+60_000})).json();
  assert.equal(status.quota.providerNearLimit,true);
  sqlite.prepare('UPDATE roster_cache SET expires_at=0 WHERE cache_key=?')
    .run('squad:40');
  const noFetch=async()=>assert.fail('Safety reserve must prevent calling provider');
  const stale=await (await rosterResponse(env,{
    fetcher:noFetch,now:T0+60_000,
  })).json();
  assert.equal(stale.status,'partial','valid cached data survives budget exhaustion');
  assert.equal(first.calls.length,1);
});

test('monthly metadata enriches founded and venue at no extra provider cost',async t=>{
  const {DB,sqlite}=database(t);
  const env={DB,API_FOOTBALL_KEY:TEST_KEY,FOOTBALL_TEAM_IDS:'40,42',
    FOOTBALL_ENRICH_TEAM_METADATA:'1'};
  const mock=provider(url=>{
    const id=Number(url.searchParams.get(url.pathname==='/teams'?'id':'team'));
    if(url.pathname==='/teams')return json({
      get:'teams',errors:[],results:1,response:[{
        team:{id,name:'Team '+id,country:'England',founded:1878,
          logo:'https://external.example/logo-must-not-be-loaded'},
        venue:{id:7,name:id===40?'Old Trafford':'Etihad Stadium',
          city:'Manchester',capacity:74310,surface:'grass',
          image:'https://external.example/venue-must-not-be-loaded'},
      }],
    });
    return json(squad(id));
  });
  const first=await (await rosterResponse(env,{fetcher:mock.fetcher,now:T0})).json();
  assert.equal(first.status,'ready');
  assert.equal(first.catalog.clubs.length,2);
  assert.equal(first.catalog.clubs[0].teamDetails.founded,1878);
  assert.equal(first.catalog.clubs[0].teamDetails.venue.name,'Old Trafford');
  assert.equal(first.catalog.clubs[0].teamDetails.venue.city,'Manchester');
  assert.equal(first.catalog.clubs[0].teamDetails.venue.capacity,74310);
  assert.equal(first.catalog.clubs[0].teamDetails.retrievedAt,new Date(T0).toISOString());
  assert.equal(first.catalog.clubs[0].teamDetails.stale,false);
  assert.equal(first.catalog.clubs[0].league,undefined);
  assert.equal(first.catalog.clubs[0].players[0].profile.overall,null);
  assert.ok(!JSON.stringify(first).includes('external.example'));
  assert.equal(mock.calls.length,4,'2 squads plus 2 metadata calls only');

  const cached=await (await rosterResponse(env,{
    fetcher:mock.fetcher,now:T0+60_000,
  })).json();
  assert.equal(cached.catalog.clubs[0].teamDetails.venue.name,'Old Trafford');
  assert.equal(mock.calls.length,4,'viewing another match must not spend quota');
  const quota=await (await rosterStatusResponse(env,{now:T0+60_000})).json();
  assert.equal(quota.quota.workerRequestsToday,4);
  const teamRow=sqlite.prepare(
    'SELECT payload FROM roster_cache WHERE cache_key = ?',
  ).get('team-meta:40');
  assert.deepEqual(JSON.parse(teamRow.payload),{
    country:'England',founded:1878,
    venue:{name:'Old Trafford',city:'Manchester',capacity:74310,surface:'grass'},
  });
  const nextMonth=await (await rosterResponse(env,{
    fetcher:mock.fetcher,now:T0+31*86400000,
  })).json();
  assert.equal(nextMonth.status,'ready');
  assert.equal(mock.calls.length,8,'2 monthly metadata and 2 weekly roster renewals');
});

test('failed later metadata request retains verified last-good stadium with a stale warning',async t=>{
  const {DB}=database(t);
  const env={DB,API_FOOTBALL_KEY:TEST_KEY,FOOTBALL_TEAM_IDS:'40',
    FOOTBALL_ENRICH_TEAM_METADATA:'1'};
  let failMetadata=false;
  const mock=provider(url=>{
    if(url.pathname==='/teams'){
      if(failMetadata)return json({error:'CONFIDENTIAL_PROVIDER_RESPONSE'},429);
      return json({
        get:'teams',errors:[],results:1,
        response:[{team:{id:40,country:'England',founded:1878},
          venue:{name:'Old Trafford',city:'Manchester'}}],
      });
    }
    return json(squad(40));
  });
  const first=await (await rosterResponse(env,{fetcher:mock.fetcher,now:T0})).json();
  assert.equal(first.status,'ready');
  failMetadata=true;
  const stale=await (await rosterResponse(env,{
    fetcher:mock.fetcher,now:T0+31*86400000,
  })).json();
  assert.equal(stale.status,'partial');
  assert.equal(stale.catalog.clubs[0].teamDetails.venue.name,'Old Trafford');
  assert.equal(stale.catalog.clubs[0].teamDetails.stale,true);
  assert.ok(!JSON.stringify(stale).includes('CONFIDENTIAL_PROVIDER_RESPONSE'));
  const count=mock.calls.length;
  await rosterResponse(env,{fetcher:mock.fetcher,now:T0+31*86400000+60000});
  assert.equal(mock.calls.length,count,'backoff must not burn more of the 100 daily calls');
});

const statsFixture=(teamId=40,season=2024,page=1,total=2)=>({
  get:'players',parameters:{team:String(teamId),season:String(season),page:String(page)},
  errors:[],results:1,paging:{current:page,total},response:[{
    player:{id:teamId*1000+page,name:'Season Player '+page,
      photo:'https://untrusted.example/must-not-be-loaded.png'},
    statistics:[{
      team:{id:teamId},league:{id:39,name:'League',season},
      games:{appearences:21,minutes:1850,rating:'8.1'},
      goals:{total:4,assists:2},cards:{yellow:1,red:0},
    }],
  }],
});

test('optional player statistics are disabled by default and do not spend quota',async t=>{
  const {DB}=database(t);
  const noFetch=()=>assert.fail('No provider calls are allowed');
  const env={DB,API_FOOTBALL_KEY:TEST_KEY,FOOTBALL_TEAM_IDS:'40,42'};
  const off=await (await playerStatsResponse(env,{
    url:'https://site.test/api/player-stats?team=40',fetcher:noFetch,now:T0,
  })).json();
  assert.equal(off.status,'disabled');
  env.FOOTBALL_ENRICH_PLAYER_STATS='1';
  const unconfigured=await (await playerStatsResponse(env,{
    url:'https://site.test/api/player-stats?team=40',fetcher:noFetch,now:T0,
  })).json();
  assert.equal(unconfigured.status,'unconfigured');
  const quota=await (await rosterStatusResponse(env,{now:T0})).json();
  assert.equal(quota.quota.workerRequestsToday,0);
});

test('season statistics are only fetched for configured clubs, bounded Free pages and season',async t=>{
  assert.doesNotThrow(()=>parsePlayerSeasonPage(statsFixture(40,2024,1,4),
    {teamId:40,season:2024,page:1}),'the exact mock provider payload must pass source validation');
  const {DB,sqlite}=database(t);
  const env={DB,API_FOOTBALL_KEY:TEST_KEY,FOOTBALL_TEAM_IDS:'40,42',
    FOOTBALL_ENRICH_PLAYER_STATS:'1',FOOTBALL_STATS_SEASON:'2024'};
  const mock=provider(url=>{
    assert.equal(url.pathname,'/players');
    assert.equal(url.searchParams.get('team'),'40');
    assert.equal(url.searchParams.get('season'),'2024');
    return json(statsFixture(40,2024,Number(url.searchParams.get('page')),4));
  });
  for(const query of ['team=43','team=40&page=4','team=40&page=-1',
    'team=40&page=1&season=2025','team=40&team=42','page=1',
    'team=40&page=0','team=40&page=abc']){
    const result=await playerStatsResponse(env,{
      url:'https://site.test/api/player-stats?'+query,
      fetcher:()=>assert.fail('Bad queries must not call provider'),now:T0,
    });
    assert.equal(result.status,400,query);
  }
  assert.equal(mock.calls.length,0);
  const path='https://site.test/api/player-stats?team=40&page=1';
  const diagnoses=[];
  const first=await (await playerStatsResponse(env,{
    url:path,fetcher:mock.fetcher,now:T0,
    diagnose:error=>diagnoses.push(error?.message??String(error)),
  })).json();
  assert.equal(first.status,'ready',
    JSON.stringify({failures:diagnoses,rows:sqlite.prepare('SELECT cache_key,error_code,fetched_at FROM roster_cache').all()}));
  assert.equal(first.season,2024);
  assert.equal(first.page,1);
  assert.equal(first.totalPages,4);
  assert.equal(first.availablePages,3);
  assert.equal(first.limited,true);
  assert.equal(first.players[0].competitions[0].goals,4);
  assert.equal(first.players[0].competitions[0].assists,2);
  assert.ok(!JSON.stringify(first).includes('8.1'));
  assert.ok(!JSON.stringify(first).includes('untrusted.example'));
  assert.equal(mock.calls.length,1);
  for(let i=0;i<10;i++)
    assert.equal((await (await playerStatsResponse(env,{
      url:path,fetcher:mock.fetcher,now:T0+1000+i,
    })).json()).status,'ready');
  assert.equal(mock.calls.length,1,'every repeated view reads D1');
  const second=await (await playerStatsResponse(env,{
    url:'https://site.test/api/player-stats?team=40&page=2',
    fetcher:mock.fetcher,now:T0+60000,
  })).json();
  assert.equal(second.status,'ready');
  assert.equal(second.page,2);
  assert.equal(mock.calls.length,2,'each unique page is cached independently');
  const status=await (await rosterStatusResponse(env,{now:T0+60000})).json();
  assert.equal(status.quota.workerRequestsToday,2);
  assert.equal(status.quota.workerRemainingToday,78);
});

test('partial statistics remain readable after provider quota error, with retry backoff',async t=>{
  const {DB}=database(t);
  const env={DB,API_FOOTBALL_KEY:TEST_KEY,FOOTBALL_TEAM_IDS:'40',
    FOOTBALL_ENRICH_PLAYER_STATS:'1',FOOTBALL_STATS_SEASON:'2024'};
  let fail=false;
  const mock=provider(()=>fail?json({error:'SECRET_UNTRUSTED_DETAILS'},429)
    :json(statsFixture()));
  const url='https://site.test/api/player-stats?team=40&page=1';
  const first=await (await playerStatsResponse(env,{url,fetcher:mock.fetcher,now:T0})).json();
  assert.equal(first.status,'ready');
  fail=true;
  const second=await (await playerStatsResponse(env,{
    url,fetcher:mock.fetcher,now:T0+ROSTER_TTL_MS+1,
  })).json();
  assert.equal(second.status,'partial');
  assert.equal(second.source.stale,true);
  assert.equal(second.players[0].competitions[0].goals,4);
  assert.ok(!JSON.stringify(second).includes('SECRET_UNTRUSTED_DETAILS'));
  const again=await (await playerStatsResponse(env,{
    url,fetcher:mock.fetcher,now:T0+ROSTER_TTL_MS+60_000,
  })).json();
  assert.equal(again.status,'partial');
  assert.equal(mock.calls.length,2,'30-minute backoff must prevent request loops');
});

test('empty eligible season is cached as a legitimate zero-player page',async t=>{
  const {DB}=database(t);
  const env={DB,API_FOOTBALL_KEY:TEST_KEY,FOOTBALL_TEAM_IDS:'40',
    FOOTBALL_ENRICH_PLAYER_STATS:'1',FOOTBALL_STATS_SEASON:'2024'};
  const mock=provider(()=>json({get:'players',errors:[],results:0,
    paging:{current:1,total:0},response:[]}));
  const url='https://site.test/api/player-stats?team=40';
  const result=await (await playerStatsResponse(env,{url,fetcher:mock.fetcher,now:T0})).json();
  assert.equal(result.status,'ready');
  assert.deepEqual(result.players,[]);
  assert.equal(result.availablePages,0);
  await playerStatsResponse(env,{url,fetcher:mock.fetcher,now:T0+1000});
  assert.equal(mock.calls.length,1,'no repeated calls for nonexistent season');
});

test('player statistics Worker route rejects HEAD and remains off without configured opt-in',async t=>{
  const {DB}=database(t);
  const worker=createWorker({});
  const get=(method='GET')=>worker.fetch(new Request(
    'https://site.test/api/player-stats?team=40&page=1',{method}),
    {DB,API_FOOTBALL_KEY:TEST_KEY,FOOTBALL_TEAM_IDS:'40'});
  const off=await get();
  assert.equal(off.status,200);
  assert.equal((await off.json()).status,'disabled');
  const head=await get('HEAD');
  assert.equal(head.status,405);
});
