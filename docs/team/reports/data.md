# DATA-02 — API-Football roster integration handoff

Status: **STAGED ON TEAM BRANCH, NOT INTEGRATED INTO GAME** (2026-12-26)

## Repository verification

- Repository: https://github.com/gunawan043/hyperfootball
- Branch: `team/squad-ratings`; base: `main`.
- At review, `main` held only `README.md` and `.gitignore`; game source, `AGENTS.md`, `docs/team/README.md`, canonical DATA-01 source and prior report were **absent**. `main` explicitly states the canonical GAME-01 baseline has not been imported.
- Branches `team/gameplay-ai` and `team/visuals-animation` were checked; neither provided the full canonical game source.
- Therefore no integration with game runtime, production scheduler, project build or replay engine can be claimed. PM must import original game tree before merge. Do not publish this staged branch as playable game.

## Deliverables

- `contributions/data02/roster-sync.mjs`: server-only API-Football `/players/squads` adapter, normalized provider-stable `api-football:<id>` player IDs, names, club, jersey number, role and nullable nationality; placeholder `unrated` rating; optional position-weighted **internal** 1–99 OVR computation (not official FIFA/PES); squad reconciliation retaining appearance, rating, attributes, nationality, transfer history, historical matches and replay references.
- `contributions/data02/persistent-roster.mjs`: atomic JSON-file cache for single-process Node server; weekly refresh scheduling helper.
- `contributions/data02/roster-sync.test.mjs`, `persistent-roster.test.mjs`: 15 tests covering incomplete data, transfer, historical data integrity, API failure, TTL, no secret, duplicate membership, multi-team atomicity, durable restart, concurrent writes and scheduler lifecycle.
- `contributions/data02/README.md`: activation instructions and detailed limitations.

## Verification

The unchanged handoff implementation was re-run locally on 2026-12-26 before upload:

```
cd /mnt/data/data02-handoff
node --test roster-sync.test.mjs persistent-roster.test.mjs
# 15 tests, 15 pass, 0 fail
node --check roster-sync.mjs
node --check persistent-roster.mjs
# pass
```

This is **module-level verification only**. No full-game tests/build because the canonical game tree is missing. The GitHub branch contains the same implementation and test logic staged under `contributions/data02/`.

## Security and integration notes

- Do not put `API_FOOTBALL_KEY` in Git history, frontend bundles, browser calls, log output or issue comments. Inject only via server-side secret environment.
- The squad endpoint alone does not guarantee nationality. Missing data stays `null`; a guarded player-profile enrichment pass is future work.
- Do not treat calculated OVR as licensed EA/FIFA/PES rating. Players remain `unrated` without validated attributes and positional weights.
- Current position categories (`GK`, `DEF`, `MID`, `ATT`) must be reconciled with the canonical DATA-01 position/OVR schema before runtime use.
- Snapshot-based historical matches/replays must be checked against real game types. This module preserves `matches` and `replays` fields but cannot independently guarantee the actual replay engine's storage contract.
- JSON persistence and timer scheduling are **single-process** reference infrastructure. For multi-worker/edge production, use transactional durable store, distributed lock, external cron, rate-limits, and audits.
- The update implementation must be wired into a server route / queue with a known list of real API-Football team IDs; no automatic production refresh runs from this branch.
- Missing server key is safe: it returns previous cache, or no data, without inventing real players.

## Required PM steps

1. Import canonical GAME-01 source with git history into the existing repository (do not overwrite it with a skeleton).
2. Compare `AGENTS.md`, `docs/team/README.md`, previous data report, and live DATA-01 types with staged modules.
3. Adapt entity IDs, appearance preset and 1–99 rating/OVR fields, position mappings, and fixture/replay serialization.
4. Wire a server-side credential and refresh endpoint, persistent transactional store, scheduled refresh, and allow real-club selection.
5. Run complete tests/build, including transfer + replay regression. Review changes in a PR and merge only after verification.

## Proposed DATA-03

Verified player profiles and provenance: nationality enrichment where source permits, per-field source/timestamps, transfer conflict resolution across asynchronous team snapshots, audit trail and API quota/rate-limit monitoring, plus data-quality alerts.

No credential value is included in this report.

## Repo synchronization note (later on 2026-12-26)

While this branch was being staged, PM imported the canonical application into `main` (including `src/roster.js`, `src/player-ratings.js`, `worker/roster-service.js`, `drizzle/0000_roster_cache.sql`, gameplay tests, and build scripts). This makes the initial observation above **historical**, not the current state of `main`.

The new baseline already has a server-only API-Football endpoint, D1 cache locking, provider error handling, `parseRosterImport`, profile/OVR support, and match snapshot handling. These are a **different, more suitable canonical implementation** than the standalone Node JSON adapter in this branch. Do NOT replace existing `worker/roster-service.js` or `src/roster.js` with the staged reference implementation.

Next: reconcile DATA-02 requirements against that canonical implementation, migrate only missing behaviors/tests (not wholesale overwrite), run full `npm test` and `npm run build`, and update this report with tested integration evidence. This branch remains a reviewable source/contract reference, not proof of game integration.
