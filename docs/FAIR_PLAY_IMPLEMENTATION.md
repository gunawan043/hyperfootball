# Hyperfootball 11v11 — fair-play and referee integration

Scope: **opt-in E2 11v11 laboratory**. The existing 5v5 match simulator and
local-multiplayer controls are not replaced. This document describes
implemented, deterministic gameplay abstractions; **not** a licensed or
IFAB-certified referee, camera-based VAR, or online arbitration.

## Observed handball / disciplinary matrix (IFAB 2026/27 inspired)

| Observed offence | Penalty for defender inside own area | Outside own area |
| --- | --- | --- |
| Natural accidental arm contact | No handball, no card | No handball, no card |
| Deliberate handball that denies goal / DOGSO | Penalty + straight red | Direct free kick + straight red |
| Non-deliberate handball that denies goal / DOGSO (e.g. unnatural arm) | Penalty + yellow | Direct free kick + straight red |
| Deliberate handball stopping promising attack | Penalty + yellow | Direct free kick + yellow |
| Non-deliberate handball stopping promising attack | Penalty, no tactical yellow | Direct free kick + yellow |
| Ordinary deliberate / unnatural-arm handball with no opportunity flag | Penalty, no card | Direct free kick, no card |

An **explicit observation** (not predicted impact from a frame or tackle
proximity) is required. The caller invokes
`sim.observeHandContact(playerId, { deliberate, unnaturalArm,
immediateScorer, opportunity:'none'|'spa'|'dogso', deniesGoal })`.
`deniesGoal` is an explicit observed dangerous goal denial and takes
precedence over `opportunity`. The actor must be active, nearby/owning the
ball, and the match must be playing. Merely setting an opportunity flag
cannot convert a natural accidental arm contact into a foul.

A goalkeeper handling legally *inside their own penalty area* is exempt.
Attempts to use hands outside the goalkeeper's own penalty area use the
handball sanction matrix; an **observed attempted catch** is deliberate.
The familiar deliberate teammate back-pass or throw-in restriction
inside the box still awards an indirect free kick **without a card**.
Second cautions dismiss the player, and the sending-off and card
statistics are each updated once.

For ordinary contact fouls, a real attempt/challenge for a reachable ball
inside the box may downgrade **DOGSO** to a caution (penalty still stands).
The foul's independently reckless or excessive-force sanction is never
downgraded. Promising-attack tactical-caution exceptions are applied only
for the proper observed penalty-area ball challenge.

## Replay evidence and eligibility (not automatic VAR)

At a reviewable *stoppage*, the 11v11 state retains
`state.refereeReviewCandidate` with an incident type, offender ID (if
known), awarded team, recorded card, actual offence position and
`decisionEventId`. The `evidence` object is captured **before** the
card or whistle mutates the state:

- `schemaVersion:1`, `source:'simulated-position-evidence-not-video'`;
- simulation elapsed time, period and minute;
- ball position, velocity, possessor and last toucher;
- pitch coordinates/velocity for all active players, sorted by stable ID;
- score and original incident position.

The evidence is not footage and **cannot itself prove intent or clear
error**. `sim.getRefereeReviewEvidence()` returns an isolated copy while
reviewable play is stopped. `sim.reviewRefereeDecision({incident,
clearError,cornerReviewEnabled})` returns a read-only answer about
*eligibility*. Even when `clearError:true` is asserted by an external
observer, this method does not edit the score, awarded restart, cards, or
roster.

Recorded categories cover penalties, dismissals (including clearly
incorrect second cautions), goals and optionally clearly incorrect
corners. Corner correction is gated by the explicit
`cornerReviewEnabled` competition option and must be possible before
restart. A goalkeeper's >8s control corner is recorded as a corner
decision, but is not automatically judged incorrect.

Candidates and their evidence are cleared at the next restart; review
eligibility then becomes false. User-facing 11v11 LAB shows a modest
**informational** notice about saved simulated evidence, not a VAR button
or a promise of automatic overturn. Replay/snapshot and transport-neutral
lockstep remain deterministic.

## Deliberate non-goals

The narrow referee interfaces do **not** decide whether a defender's
arm really prevented a goal, whether a player genuinely intended to
handle the ball, or whether television footage conclusively overturns a
referee call. These need a future verified input observer and a
controlled referee adjudication transition, not random gameplay guesses.

Penalty awards use the appropriate goal-end 11-metre mark, while the
review evidence stores the original contact point. The pitch orientation
flips with the period and team; both halves and both teams are tested.

## Tests and shipping checks

`tests/full-match-fairplay-complete.test.js` covers the rule table,
natural contact, two yellow cards, penalty geometry, goalkeeper,
review-eligibility contracts, actual incident-time evidence, corner/goal,
isolation after restart, and fixed-step determinism. Existing goalkeeper,
advantage, card, offside and competition tests must continue passing.

GitHub Actions must report **both** the unit/build CI and Browser Smoke
green on the final PR head before merging. The workflow report and
merge state, not this document, are the source of truth for pass status.

### Rules references

- IFAB 2026/27 Law 12: https://www.theifab.com/laws/latest/fouls-and-misconduct/
- IFAB 2026/27 VAR Protocol: https://www.theifab.com/laws/latest/video-assistant-referee-var-protocol/
- IFAB 2026/27 Law changes: https://www.theifab.com/law-changes/latest/
