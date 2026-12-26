# PM Status — 2026-12-26

## Repository recovery

The main Hyperfootball 3D source is present on branch `main` in `gunawan043/hyperfootball` (including `src/main.js`, `src/match-simulation.js`, tests, and the DATA-02 Worker integration). This removes the prior blocker that the main game source was inaccessible.

## Verified in this PM session

- GitHub repository and `main` tree inspected; source modules and tests exist.
- The standalone `hyperfootball-v082-squad-console` package available in the session passed **18/18** Node tests and `npm run check` locally. This package is *not* the main-game repository and was **not** merged into `main`.
- The GitHub `main` tree was read through the connector; the full game test/build commands were **not** executed in this PM session.

## Next gates

1. Download/clone current `main` into an environment with Node 24 and install dependencies; run `npm ci`, `npm test`, `npm run build`.
2. Compare newer standalone squad-console logic with the existing DATA-02 Worker modules; only merge functional gaps, preserving D1, replay snapshots, player identities, and secret handling.
3. Confirm GAME-02 and VISUAL-01 changes with commits and tests before merging. WebGL visual acceptance remains separate from CPU tests.
4. Verify Site deployment before claiming a version is live.

Never commit `API_FOOTBALL_KEY` or assume missing player ratings are official FIFA/PES ratings.

## PM reconciliation checkpoint — 2026-12-26

- `main` at `bba82b2893ddab048e810d0743afc448c6697b87`: CI run [51929708959](https://github.com/gunawan043/hyperfootball/actions/runs/51929708959) confirmed 222/222 tests and production build.
- GAME-02 candidate `fd0bb2989c57d6268fcae08cd056e0cd4f8316ad`: CI run [51930127586](https://github.com/gunawan043/hyperfootball/actions/runs/51930127586) confirmed 230/230 tests and production build on the team branch. PM compared both files and confirmed the legacy movement body and helper match main exactly. Candidate staged on a separate PM branch, preserving main-only tests and avoiding changes to team branches. PM corrected secondary pressing so the outlet excludes the carrier and is reserved from other screening assignments; added two regression tests. Candidate CI and actual playtest remain gates before merge.
- DATA-02: main already has the D1 cache, fixed upstream club scope, refresh-on-request TTL, conflict protection and server-only endpoint. Do not merge standalone JSON store; autonomous scheduled refresh not established. Live configuration and deployment remain unverified.
- VISUAL-01: previous WebGL 2 SwiftShader run [51929837603](https://github.com/gunawan043/hyperfootball/actions/runs/51929837603) succeeded with artifacts; team is actively iterating on diagnostic evidence. Athlete-v2 variants and visual acceptance remain open. No release.
- This is a repository-side fallback record, not a claim that the original PM worktree or canonical coordination documents were accessed.
