# Creature assets

- `quaternius-walker.glb` — the default Wamdarius body. "Superhero Male FullBody"
  from **Universal Base Characters** by Quaternius (CC0 1.0), 65-joint rig,
  14,318 triangles, three meshes (body, eyes, eyebrows), 1.82 m tall at source
  and scaled to 1.9 m in-game. Textures were converted to 1024/512 JPEG and
  the glTF was packed to GLB on 2026-12-22.
- `universal-animation-library.glb` — **Universal Animation Library 1**
  (Standard, no root motion) by Quaternius (CC0 1.0). The character and the
  library share the same 65-joint rig, so clips bind by bone name. 43 clips;
  the game uses `Idle_Loop`, `Walk_Loop`, `Jog_Fwd_Loop`, `Interact`
  (eat/forage/drink), `Sitting_Idle_Loop` (rest) and `Dance_Loop`.

Sources and licences:

- <https://quaternius.com/packs/universalbasecharacters.html> — CC0 1.0
- <https://quaternius.com/packs/universalanimationlibrary.html> — CC0 1.0

Both were downloaded from the official itch.io free Standard packs on
2026-12-22. The previous `hollow-walker.glb` and `donkey.glb` had no
redistribution licence and were removed.

`createModelFigure()` in `src/world.js` prefers clips by name
(`idle`, `walk`, `run`, `eat`, `rest`, `dance`), configured in
`CREATURE.model.clips` (`src/config.js`). If a future asset adds different clip
names, update that map. `?body=kiwi`, `?body=humanoid` and `?body=blob` remain
procedural alternates; an unknown body logs a warning and falls back to the
default walker.
