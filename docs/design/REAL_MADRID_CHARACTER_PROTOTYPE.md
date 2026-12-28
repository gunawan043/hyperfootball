# Real Madrid character prototype — 28 Dec 2026

This increment activates a **procedural appearance preset**, starting with Kylian Mbappé, for known Real Madrid players whose runtime team ID is API-Football 541. The existing footballer rig, locomotion, foot landmarks, replay and detail tiers are preserved. Also includes initial rough palettes for Vinícius Júnior, Bellingham, Valverde, Güler and Courtois.

- Selection requires the authoritative team ID and a matching player name; unknown clubs/players preserve the existing generic appearance.
- No real likeness, scanned face, downloaded image, authorized crest, official 2026/27 kit, player attribute score or licensed 3D model is claimed. Colors are manually authored prototypes, not measured against photographs.
- The game must supply a real `clubId` / `teamId` in actor state for the preset to activate. The prototype does **not** bypass roster readiness, fake an API response or replace the 11v11 identity gate.
- Source implementation: `src/real-madrid-appearance.js`; integration: `src/footballer.js`, `src/renderer.js`; regression checks: `tests/real-madrid-appearance.test.js`.
- Later: source licensed multiview reference photographs, produce a legally usable GLB, perform rig/animation/LOD/browser QA and swap only when verified.

This is an initial integration milestone, **not** a photorealistic player.
