# Fair Play integrated release check — 2026-12-27

**Integrated on `main`** through [PR #47](https://github.com/gunawan043/hyperfootball/pull/47), squash commit [`a5dbed4`](https://github.com/gunawan043/hyperfootball/commit/a5dbed43107c5355039cedeadee8e67e1571ce67).

- [Hyperfootball CI run 52030389054](https://github.com/gunawan043/hyperfootball/actions/runs/52030389054): `npm ci`, **427/427 tests passed**, `npm run build` succeeded.
- [Browser Smoke run 52030389068](https://github.com/gunawan043/hyperfootball/actions/runs/52030389068): **passed** (browser game, controls and training/11v11 lab exercised).
- This completion applies to the consolidated *11v11 fair-play* scope below; it does **not** claim actual VAR video analysis, licensed players, online multiplayer, or real-GPU FPS profiling.
- Release status: merged to source control only; this report does not claim an external production deployment.

---

# Fair Play consolidated integration — 2026-12-27

Implementation branch: `feat/fairplay-handball-replay-integrated`. This update is intended as **one cohesive change** following merged #45 and #46.

- Adds deliberate versus non-deliberate observed handball cards for DOGSO and SPA, including the special yellow / no-yellow distinctions for penalty kicks and straight-red distinctions outside the box.
- Integrates discipline into `observeHandContact` for outfield players and keepers attempting to catch outside the box while keeping legal keeper catches and restricted back-pass IFKs without cards.
- Unifies yellow/red/second-yellow ledger updates; the 11v11 tackling and handball paths both preserve correct send-offs and owner team statistics.
- Captures immutable incident-time player/ball snapshots for penalties, dismissals, goals and optional corner reviews. Read-only review access **does not overturn** refereeing decisions or imply actual video coverage.
- Adds a passive referee-review evidence notice to 11v11 LAB while retaining all existing 5v5 controls and solo/two-local-human UX.
- Adds substantial unit/integration coverage including both halves, both sides, goal/corner windows, post-restart immutability and 30/60 Hz determinism.
- Full feature contract and IFAB reference links: [FAIR_PLAY_IMPLEMENTATION.md](../../FAIR_PLAY_IMPLEMENTATION.md).
- Verified and merged as documented in the integration release check above.

---

# Referee Phase II — penalty DOGSO, SPA and review eligibility (2026-12-27)

Implementation branch: `feat/referee-dogso-var-phase2`.

- Foul discipline now uses the observed tackle action plus a reachable ball to identify a possible genuine ball challenge. The same geometric foul can instead be modelled as a non-ball action by explicitly passing `attemptToPlayBall:false`. Mere proximity does not establish intent.
- DOGSO in the penalty area: observed attempt/challenge for the ball -> yellow; non-ball denial -> straight red. Outside the area DOGSO -> straight red. Independently excessive-force red is never reduced.
- Promising-attack denial (SPA): inside-box ball challenges do not add a *tactical* yellow; outside or non-ball SPA does. Independent reckless yellows still apply. Two cautions still dismiss an athlete.
- `refereeReviewEligibility` recognises 2026/27 goal, penalty, direct red and mistaken-identity categories; clearly incorrect second cautions and optional immediately correctable corner decisions are guarded separately. It **does not** see video or decide that an error occurred.
- A deterministic `refereeReviewCandidate` is recorded only for penalty or dismissal stoppages. `reviewRefereeDecision()` returns non-mutating review eligibility, including any explicitly supplied error evidence, and the candidate is cleared when play restarts.
- This is a prototype groundwork for future replay-assisted review; **there is no automated VAR overturn, independent video observer, referee on-field review animation, or FIFA-certified officiating**.
- Regression coverage includes DOGSO/SPA decision priority, second cautions, the stoppage review lifecycle, and non-reviewable ordinary fouls. Full CI and browser smoke must be green before merge.

References: IFAB 2026/27 Law 12 and VAR protocol: https://www.theifab.com/laws/latest/fouls-and-misconduct/ and https://www.theifab.com/laws/latest/video-assistant-referee-var-protocol/

---

# Referee fair-play extension (2026-12-27)

Implementation branch: `improve/referee-fairplay-tackle-guards` (PR #45).

- Guard the 11v11 tackle entry point: inactive / substitute / red-carded players and stoppage phases cannot challenge.
- Add deterministic, *conservative* opportunity classification for a ball carrier advancing toward goal; consider location, number of available defenders beyond the attacker, and possession. Clear opportunity outside the penalty area can lead to DOGSO red; potential promising-attack denial to a yellow.
- Do **not** infer a clear opportunity from stationary ball carriers, missing defenders, loose balls or unobserved tactical intent. Preserve preexisting non-card advantage behavior.
- Add rule-level and match-level regression tests for these scenarios. The estimates are gameplay heuristics, not full IFAB referee accreditation.
- Historical guard-only commit `5b478ae` passed CI; an initial opportunity-classification commit failed advantage regressions. Follow-up patch `e2f3b2f` tightened the classification and must be checked by CI before merging.
- Additional follow-ups: explicitly model a real attempt to play the ball for DOGSO penalty-area reduction; expand opponent movement/goalkeeper positioning, tactical fouls and referee review observations.

---

# Local Multiplayer — integration addendum (2026-12-26)

Integrated [PR #24](https://github.com/gunawan043/hyperfootball/pull/24), merge commit `893bfe31`, on top of the previously integrated GAME-02 AI. **This addendum supersedes only the historical merge-status assertions below**, not the older AI implementation notes.

### End-to-end behavior

- One-player matches remain CPU-versus-human, with keyboard/mouse as before. A new explicitly selected *2 PEMAIN · MULTIPLAYER LOKAL* match mode accepts **two human inputs in the same match**.
- P1 (Home) has WASD movement; J pass, K/Space shot, Q switch, F tackle, E close-control, left Shift sprint. P2 (Away) has arrow movement; U pass, I shot, O switch, P tackle, L close-control, right Shift sprint.
- Each human selects only their own outfield athlete, and the off-ball tactical AI is prohibited from moving either selected athlete. The remaining 4 athletes per side are subject to the existing AI/keeper logic.
- Separate player input edges and shot charge prevent a pass/switch/shot by one human from activating the other. Existing 5v5 rules (without full 11v11 offside/foul simulation) remain.
- Recording/replay retains the local match identity plus both selected athlete IDs in snapshots. The follow-up PR interpolates both shot meters in playback without breaking legacy solo clips.
- Two editor views are visible in local match setup, but one editor remains in solo. Starting players stay only on pitch markers; the adjacent right-hand panel contains substitutes only.

### Evidence and known limitations

- CI: 293 of 293 tests and production build passed on PR #24 head `341e8889`: [run 51962381373](https://github.com/gunawan043/hyperfootball/actions/runs/51962381373).
- Chromium/WebGL smoke passed, including real P2 keyboard switch, pause, reset, and training isolation: [run 51962381391](https://github.com/gunawan043/hyperfootball/actions/runs/51962381391).
- **Not yet supported:** online/networked multiplayer, two physical gameplay controllers, PS5 deployment, guaranteed hardware NKRO keyboard compatibility, or measured real GPU FPS.
- Further QA: visual comparison on actual monitor and low-performance GPU, two people playing simultaneously on a physical keyboard (ghosting), ergonomic controls, two-gamepad matchmaking, goalkeeper distribution and opponent-controlled keeper interactions.

---

# Team 02 — Gameplay & AI — GAME-02 integration handoff

Date: 2026-12-26
Status: **Integrated implementation proposed for PM review; not merged or published.**
Canonical baseline: `main` at `6f9b52ad1f5072a6470305296953459c9e56dfc0`. This GitHub main now contains the match simulation and the GAME-01 selector. Integration branch: `team/gameplay-ai-game02-integration`.

## Work completed
- Pure ESM `src/tactical-ai.js` with deterministic, immutable movement planning, attacking space searches (hold formation, forward, wide and short-pass support) scored against opposition proximity, ball-lane risk, teammate spacing, and player stamina/attributes.
- Defensive pressure: up to two pressing participants, exactly one leading the ball challenge; second covers an outlet. Remaining defenders mark distinct pass lanes or hold the positional block.
- `src/match-simulation.js` integration uses current tick snapshots, existing `_seek` and movement/physics; manual controlled players and keepers are left alone. Receiver chasing an actual released pass overrides support movement. Only designated lead may attempt AI tackles.
- Existing GAME-01 `_chooseAiPass` and passing logic untouched.
- `tests/tactical-integration.test.js` adds 13 targeted scenarios covering pure planning, defensive cohesion, stamina, duplicate marks, bounds, stoppages, GAME-01 pass selector, physical movement and 30/60 Hz determinism.
- GitHub workflow `.github/workflows/game02-integrated.yml` runs `npm ci`, full `npm test` and app `npm run build` on the integration branch.

## Verification / evidence
- Prior standalone module branch `team/gameplay-ai`: GitHub Actions successful at commit `aabf25b93d10fbe91004b9b51b49168491297b71`. That is a *separate* simplified module.
- **Integrated GitHub Actions passed**: run [51930055447](https://github.com/gunawan043/hyperfootball/actions/runs/51930055447) on source commit `46d5dc5169188c00f4f8dafb21e8479983ec9f7c`: `npm ci` succeeded, **230/230 tests passed**, and `npm run build` completed successfully (production Vite build). Existing bundle-size warning remains.
- Initial integrated runs failed first on a real manual passing regression (`h3` received instead of intended `h2`), then on a missing `chooseSupportPosition` helper while recovering the legacy kickoff baseline. Both were corrected before the passing run. These failures are not represented as passing.
- The integration retains original during-flight GAME-01 receiving/keeper behavior, and protects early manual kickoff passing while enabling GAME-02 tactical planning in settled attacking/defending phases.
- This session lacks the original `/workspace/scratch/ea2d22f7a153/fifa-gameplay` worktree, but the complete game baseline was recovered via the user's GitHub repository. The earlier original `AGENTS.md`, `docs/team/README.md` and `docs/team/02-gameplay-ai.md` are not present on GitHub.

## Known limitations / review points
- The five-a-side simulation has no offside/fouls; planner does not introduce them.
- Tactical lane scoring is a *run-selection* approximation, not a duplicate or replacement for GAME-01's safer ballistic pass evaluation.
- No full camera/animation quality evaluation in browser here. Regression tests are necessary but not a substitute for a human playtest.
- The planner is stateless per tick; may produce nearby-target preference oscillation. Consider hysteresis and spacing telemetry once integration quality is measured.
- The two-press cap applies to AI tactics; a manually controlled defender can additionally press independently.
- This branch is separated from standalone branch because the standalone branch's CommonJS syntax/package.json do not match the canonical ESM/Vite game. Do not merge standalone package.json into the actual game.

## Concurrent PM changes
The PM simultaneously added `src/ai-support-position.js` and a manual-pass-lane safeguard on the current `main` branch (e.g. commit `bba82b2893ddab048e810d0743afc448c6697b87`). The integration branch copied the helper to retain compatibility with the baseline movement method, **not** to supersede PM's implementation. PM should compare both approaches carefully, port the unique defensive coordination and tactical planning, and resolve divergent `match-simulation.js` edits rather than blindly merging the draft PR. The native ESM branch is the review target, not the standalone CommonJS branch.

## PM integration checklist
1. Review integration PR against canonical `main`. Ensure its base is the latest canonical game.
2. Verify that GitHub Actions full tests and production build complete successfully. Inspect regression failures, if any.
3. Playtest match situations: attack/defend transitions, collision spacing, goalkeeper distribution, pass acceptance and second-half / restart behavior.
4. Run and review replay snapshots at 30/60 Hz and substitution/roster regression tests. All shared match state and public snapshots remain unchanged.
5. Integrate to main and publish only from PM workstream. This team has not merged or released.

## Proposed GAME-03
Adaptive Match Tactics & Formation Transitions: context-dependent build-up/counter-press/rest-defense, offside-aware timed runs (after rule implementation), structured set-piece runs, and replay-stable tactical phase transitions with diagnostics.
