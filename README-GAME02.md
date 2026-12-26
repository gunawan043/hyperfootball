# GAME-02 — Tactical AI / Off-ball movement (standalone)
This contribution is on `team/gameplay-ai` for PM review. The `main` branch is only a bootstrap: **the canonical GAME-01 integrated simulation has not been imported to this GitHub repository**. Do not treat this as a playable game or merge it blindly into an imported canonical source.

## Use
`const {tacticalPlan}=require('./src/tactical-ai')`
`const orders=tacticalPlan(snapshot)`

Each order contains `id,team,type,mode,target:{x,z},urgency` and optionally `risk` or `markId`. Snapshot structure:
`{pitch:{width,length},attackDirection:{A:1,B:-1},ball:{x,z,ownerId,ownerTeam},phase:'playing',players:[{id,team,x,z,role,stamina,attributes:{offBall,speed,defending},home:{x,z}}]}`.

The module **does not** control ball physics, score, clock, player locomotion, substitutions, animations or GAME-01 passing. Off-ball users must use the existing locomotion controller; leave GAME-01 pass selection authoritative. Never teleport players to `target`. Map duplicate slot ids using `ownerTeam`; stop tactical movement for `stoppage`, `halftime` and `finished`.

Run `npm test` and `npm run build`. **The build command is only a JavaScript syntax check, not the game's production bundler.** Full-match / replay validation requires PM's canonical source.

See `docs/team/reports/gameplay.md` for handoff and GAME-03.
