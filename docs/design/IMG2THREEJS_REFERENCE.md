# VISUAL-02 — img2threejs Reference Study and Original Hyperfootball Rig Gate

Reference: [img2threejs/img2threejs](https://github.com/img2threejs/img2threejs), main revision `d4a67955a83f4b8c9a2a4da02fe9443f13c560e4`, reviewed 28 Dec 2026. License: Apache-2.0. No source code, generated textures, photographs or model assets were imported into Hyperfootball.

## Relevant observations

The reference is an **image-to-editable-procedural-Three.js** agent/tooling pipeline, not a ready-made footballer assets library or a realistic likeness guarantee. Its documented sequence is blockout → structure → form → materials → lighting → interaction → optimization, with geometric acceptance before any browser render. A component hierarchy with pivots/sockets/colliders enables animation. The project distinguishes evidence-backed visible features from unknown/unseen ones; images and camera/light evaluations belong in a separate review gate. A separate path offers optional paid textured GLB generation and Blender review, **not** a dependency required by Hyperfootball.

Applicable to Hyperfootball: machine-checkable bilateral athlete limb rig, preserved sole/toe contact landmarks, finite procedural geometry, reproducible multi-angle animation screenshots, tested LOD and WebGL budgets. Already-existing Hyperfootball strengths include an original editable `THREE.Group` player factory, two-sided football rig, procedural fabric maps, 8-scenario 1/4/10/22 player WebGL benchmarks, and low/medium/high graphics tiers.

## Implementation in VISUAL-02

- `src/athlete-rig-audit.js` independently audits the existing athlete hierarchy, left/right hip mirroring, knee/ankle/sole/toe parentage, the forward toe contact convention, finite transforms and mesh vertices, and a bounded per-actor vertex budget.
- `src/visual-benchmark.js` validates **every newly created actor** before benchmarking, and emits `verifiedRigs`, `auditedVertices`, and `likenessVerified: false`. Broken rig geometry fails the scenario rather than producing misleading positive screenshots.
- `scripts/visual-browser-check.mjs` requires the audit counts to match the actual actor count in all 8 scenarios, publishes the values in JSON and CSV, and preserves existing image screenshots and GPU diagnostics.
- Unit tests check original athlete and keeper rigs at all graphics tiers, movement, malformed/incomplete hierarchies, and intentional asymmetry/contact errors.

## Deliberately not claimed

- A player photo has **not** been supplied or reconstructed; no likeness similarity has been measured.
- The audit does **not** prove photorealistic faces, anatomically perfect skinning, legal rights to real players' likenesses, GPU hardware FPS, or a production deployment.
- No external GLB, paid generator, Python/Blender runtime, foreign code, or new API key requirement is introduced.
- The user previously postponed high-fidelity character work until real player data is ready; this change solely improves validation of the *existing* procedural athlete, preserving gameplay priorities (real-club 11v11, 5v5 practice).
- Future true reference fidelity requires authorized photographs/multi-view evidence, measured camera matching, facial/material region review, animation deformation review, and hardware-backed capture with explicit provenance.
