# Fase 1 — Release & Smoke-Test Checklist

This checklist is executable evidence, not a claim that a public Site has been updated.

## Repository gates (automated)

- [ ] `npm ci`, `npm test`, `npm run build` pass on the **same commit**. See `.github/workflows/ci.yml`.
- [ ] Browser smoke completes in a real Chromium WebGL2 session (software-rendered in CI): start 5v5, watch clock advance, move/pass/switch, pause/resume/reset, enter training; inspect artifact screenshots. See `.github/workflows/browser-smoke.yml`.
- [ ] No JS page exceptions or WebGL initialization error.
- [ ] Review CPU test regressions for manual passing, tactical AI, replay, lineup/ratings and D1 refresh.

## Deployment gates (require actual Site access)

- [ ] Confirm Site points to intended repository/revision and the deployment target is the existing Hyperfootball Site.
- [ ] After deploying, read `GET /api/version` with `Cache-Control: no-store`; ensure its `revision` matches the intended source commit exactly. Check `X-Hyperfootball-Revision` on the HTML response; if it is `unknown` or different, **do not claim a verified release**.
- [ ] Confirm `.openai/hosting.json` provides the `DB` D1 binding, and `drizzle/0000_roster_cache.sql` has been migrated **before** testing live caching.
- [ ] Store `API_FOOTBALL_KEY` only in server-side secret configuration. Never place its value in a commit, browser bundle, issue, log or chat.
- [ ] If multiple clubs are desired, validate `FOOTBALL_TEAM_IDS` as an optional comma-separated allowlist of up to eight actual provider team IDs.
- [ ] Without credentials, `GET /api/squads` must return an honest `unconfigured` status and the game must remain playable with fictional squads.
- [ ] With credentials, verify that a real roster is attributed to its provider, maintains player IDs and timestamps, and handles API limits/stale cache without losing local lineups.
- [ ] Open the deployed page on desktop WebGL2; start a match, test J/Q/R/E and close-control, start training, check replay, switch Low/Medium/High graphics, inspect browser console.
- [ ] Record exact deployed revision, URL, deployment timestamp, and smoke-test evidence in `docs/pm/STATUS.md`. Do not mark released without this proof.

## Known limits

- CI software WebGL does not establish performance on user GPUs.
- API-Football provides roster/identity information; official FIFA/PES numeric ratings and real-player facial likenesses are separate licensing/data issues.
- A successful `npm run build` validates a deployable Worker artifact but does not publish it.
- Existing UI version label is still `PROTOTIPE 0.7.2`; change only as part of a traceable release, not for a testing-only pull request.
