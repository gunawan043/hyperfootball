# Team 02 — Gameplay & AI — GAME-02 handoff
Date: 2026-12-26
Status: **Standalone tactical AI implementation committed for PM review; not integrated into canonical game**.

## Repository provenance
GitHub repository `gunawan043/hyperfootball` was newly created and initially empty. The default `main` contains only a bootstrap README, not GAME-01. The original GAME-01 worktree `/workspace/scratch/ea2d22f7a153/fifa-gameplay` and AGENTS/team briefs were unavailable in this session. This handoff is isolated on `team/gameplay-ai`. GAME-01 remains reported integrated in the PM environment, but could not be independently verified here. No shared interface was modified.

## Delivered
- Pure deterministic `src/tactical-ai.js` planner: attacking supporting runs (forward, wide, short), risk-sensitive off-ball offers, defending via one primary presser plus at most one outlet-covering presser, unique passing-lane marks and shape retention.
- Stamina and player ability affect pressing eligibility, scoring and urgency. Goalkeepers preserve position; stoppages and end-of-game issue stationary orders.
- Handles duplicate player slot IDs across opposing teams using explicit `ball.ownerTeam`.
- Deterministic tests in `tests/tactical-ai.test.js`, scripts in `package.json`, isolated CI workflow.
- Safety corrections: exhausted nearest defenders do not block fitter pressers; same slot ID across teams cannot make two carriers.

## Verification
The predecessor standalone handoff at `/mnt/data/game02-handoff` was run locally with Node 22.16.0 and yielded **22/22 tests passing** and `npm run build` passing (syntax check). That handoff is the provenance for this GitHub implementation. The GitHub branch has its own 16 focused test cases; its CI status must be checked separately after push. The repository does not contain original game code, so **canonical full tests, production bundle, match goals/substitutions, 30/60 Hz full replay and GAME-01 integration have not been run**.

## PM integration review
1. Import the canonical GAME-01 repository baseline from PM's original worktree/history, preserving authoritative commit hashes and shared interfaces; do not mistake this bootstrap repository for canonical gameplay.
2. Review `src/tactical-ai.js` and `tests/tactical-ai.test.js` on `team/gameplay-ai` and port the planner into the canonical gameplay source with compatible module format and player field mappings.
3. Use actual deterministic match-tick snapshots (`ball.ownerId`, `ball.ownerTeam`, phase, players, pitch, orientations). Normalize 0..1 attributes and stamina. Map team IDs and match-phase names.
4. Apply off-ball `target` / `urgency` through existing speed/steering and collision logic, not position teleports. Keep keeper control, the GAME-01 pass selector, substitution, score and replay systems untouched.
5. Add regression tests for ball turnover, offside/formation spacing, keeper commands, substitutions, goals, dead-ball phases and 30/60 Hz match replays. Run full `npm test` and actual app `npm run build` before cherry-pick/merge. PM owns merge and publication.

## Limitations
Static 2D lane-risk approximation is **not** GAME-01's ball-flight evaluator. No real physics, awareness of offside, collisions, active sprint fatigue accumulation, set pieces, or formation transitions. The planner does not itself move footballers; effect in-match remains unverified.

## Proposed next milestone
**GAME-03 — Adaptive Match Tactics & Formation Transitions**: build-up/counter-press/rest-defense phases, offside-safe timed runs, coordinated zonal marking, set pieces and replay-stable phase transition telemetry. Begin after actual GAME-02 integration and match QA.
