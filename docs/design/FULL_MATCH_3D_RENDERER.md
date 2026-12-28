# VISUAL-03 — Optional 11v11 Three.js Match Renderer

Date: 28 Dec 2026. This is a **GPU presentation layer**, not a substitute for the authoritative 11v11 simulator.

- `src/full-match-3d-renderer.js` renders a 105 x 68 m field, markings, goals, basic stadium surrounds, football, control ring and **only** active players from `FullMatchSimulation`.
- The character factory is shared with the existing 5v5 renderer and Character Lab, including the gated procedural Real Madrid profiles. It does **not** introduce externally downloaded images, photo likenesses, fictional club impersonation or official kits.
- `full-match-lab.html` now offers user-selectable 3D/2D with broadcast, tactical and close cameras. Real main 11v11 attempts 3D first, while the original 2D remains the fallback for devices without WebGL. Local multiplayer, scores, substitutions, rules and 11v11 real-roster gate use the unmodified simulation.
- No extra /api/squads call or API-Football quota is consumed by changing camera or render mode.
- The real 11v11 gate remains: two verified, distinct API clubs with valid matchday squads. The locked offline preview is never labelled as a real fixture.
- Manual acceptance: mobile performance, 22-actor frame rate, context loss recovery, keeper animation, substitutions, camera visibility, replay camera behavior, complete browser-driven interaction.
- The 3D character figures remain stylized procedural prototypes. They are not scanned faces, production GLB rigs, likeness-verified assets or official EA FC models.
- CI uses Node tests for deterministic state and field geometry; browser/GPU acceptance requires a separate run against the actual WebGL device.
