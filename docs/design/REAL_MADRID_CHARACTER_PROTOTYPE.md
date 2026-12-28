# Real Madrid character prototype — 28 Dec 2026

This increment activates a **procedural appearance preset**, starting with Kylian Mbappé, for known Real Madrid players whose runtime team ID is API-Football 541. The existing footballer rig, locomotion, foot landmarks, replay and detail tiers are preserved. Also includes initial rough palettes for Vinícius Júnior, Bellingham, Valverde, Güler and Courtois.

- Selection requires the authoritative team ID and a matching player name; unknown clubs/players preserve the existing generic appearance.
- No real likeness, scanned face, downloaded image, authorized crest, official 2026/27 kit, player attribute score or licensed 3D model is claimed. Colors are manually authored prototypes, not measured against photographs.
- The game must supply a real `clubId` / `teamId` in actor state for the preset to activate. The prototype does **not** bypass roster readiness, fake an API response or replace the 11v11 identity gate.
- Source implementation: `src/real-madrid-appearance.js`; integration: `src/footballer.js`, `src/renderer.js`; regression checks: `tests/real-madrid-appearance.test.js`.
- Later: source licensed multiview reference photographs, produce a legally usable GLB, perform rig/animation/LOD/browser QA and swap only when verified.

This is an initial integration milestone, **not** a photorealistic player.

## Character Lab 01: interactive visual QA route

- Standalone route `/real-madrid-character-lab.html` uses the production `createFootballer` factory and a real WebGL renderer, not static screenshots.
- Six named preview presets, three camera angles, high/medium/low LOD options, and idle/walk/run/dribble/kick previews. The page is separated from main gameplay and uses no API calls or API quota.
- The existing `auditAthleteRig` gate runs before a model is accepted for display. Node tests also verify the actual rig for all six prototypes and all three LOD tiers.
- Deployment build explicitly packages the new HTML route and every emitted asset through the existing Worker; no new Site is created.
- The preview does not attest to realistic likeness or licensed photos, material authenticity, actual match 11v11 WebGL rendering, GPU performance, or deployment. These remain separate acceptance gates.
