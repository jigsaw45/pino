# Creature assets

- `hollow-walker.glb` — the current default. Meshy "The Hollow Walker",
  supplied by the owner. 66-joint skin, one mesh, three embedded textures and
  five clips: **Walking**, **Running**, **Run_03**, **BeHit_FlyUp**,
  **Skill_01**. 1.66 m tall at source; normalized to 1.9 m in-game.
- `donkey.glb` — the previous realistic donkey. Static (no clips, no skin),
  kept as an alternate body via `?body=donkey`.

Licence: both models were supplied with the project. Confirm redistribution
terms before publishing the assets or a build that includes them.

`createModelFigure()` in `src/world.js` prefers clips by name (`idle`, `walk`,
`run`, `eat`, `rest`, `dance`). The Hollow Walker has no idle/eat/rest clip, so
idle and rest reuse a paused or slowed **Walking** action, and `dance` uses
**Skill_01**. If a future asset adds an idle clip, name it `Idle` and it will be
picked up.
