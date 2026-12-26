# DATA-02 — staged squad synchronization (server-only)

This folder contains an isolated, independently tested **reference implementation**, not a live integration. The canonical game source is currently absent from this GitHub repository.

## Run the tests

Requires recent Node.js with native `node:test`, `structuredClone`, and `AbortSignal.timeout`.

```sh
node --test contributions/data02/*.test.mjs
node --check contributions/data02/roster-sync.mjs
node --check contributions/data02/persistent-roster.mjs
```

Verified on 2026-12-26: 15/15 tests passed (mock provider, transfers, stale cache, invalid data, persistence, scheduler).

## Module contract

`normalizeSquad(payload, teamId)` converts one API-Football squad payload to a provider-stable player list with `api-football:<id>` identifiers. `mergeSquads(previous, squads, updatedAt)` updates indexed club members while preserving curated player attributes, ratings and appearance, and keeping previous `matches` and `replays` references. `evaluateInternalRating(attributes, position, weights)` calculates a clearly labeled *internal* OVR in the range 1–99 or returns `unrated`.

`RosterSynchronizer({ fetchImpl, store, key, ttlMs, clock }).refresh(teamIds, {force})` updates all requested teams atomically from the caller's perspective: it only writes after all provider calls normalize successfully; on failure it returns stale cached data. `memoryStore` is for testing; `fileRosterStore(path)` is a local single-process JSON store with temp-file/rename writes. `startRosterSchedule` can refresh periodically while the server process is running.

```js
import {RosterSynchronizer} from './roster-sync.mjs';
import {fileRosterStore,startRosterSchedule} from './persistent-roster.mjs';

const synchronizer = new RosterSynchronizer({
  key: process.env.API_FOOTBALL_KEY, // server only; never embed a real value
  store: fileRosterStore('/var/lib/hyperfootball/rosters.json'),
});
const scheduler = startRosterSchedule({
  synchronizer,
  teamIds: [/* real API-Football club IDs */],
  immediate: true,
});
process.on('SIGTERM', () => scheduler.stop());
```

Do not put real secrets in this source or client code.

## Important restrictions

- No production runtime is wired up by this contribution. The scheduler is an opt-in helper and is **not running automatically** until a server actually imports and starts it.
- `/players/squads` supplies squad membership, not official FIFA/PES ratings. Nationality may be missing and stays `null`. Do not fabricate source data.
- Position categories are coarse `GK/DEF/MID/ATT`; map to the canonical roster/position system before gameplay usage.
- The cache is local filesystem JSON, appropriate for one persistent Node process only; use a transactional database and distributed lock for concurrent serverless/worker deployments.
- Multi-team provider responses with duplicate player IDs fail closed; asynchronous transfers need an authoritative reconciliation policy in production.
- Historical match/replay preservation is structural in the reference store; verify real replay snapshots after game integration.
- Do not merge or publish as playable game until PM imports the canonical baseline, runs project tests, and verifies build/replay.

See `docs/team/reports/data.md` for status, blockers and DATA-03 proposal.
