---
name: Wamdarius world manifest
description: Add, move, or validate props and areas in world/world.json — schema, hard validation rules, fallbacks, GLBs, tags, affordances, and the editor save path.
---

# Editing the Wamdarius world

Use this when a task touches `world/world.json`, `src/world-manifest.js`,
`src/world-build.js`, `src/editor.js`, or a prop's tag, affordance, or collider.

## Two ways in

- **By hand:** edit `world/world.json`, then start the server. `validateWorld()`
  runs at startup, and a bad manifest stops the server loudly.
- **In-page editor:** open `http://localhost:8080/?edit=1`, place or select a
  prop, drag to move, `R` rotates, `[` / `]` scale, `Delete` removes. **Save**
  posts the manifest to `POST /api/admin/world`, which validates, writes, and
  hot-swaps it.

Never edit `data/world.json`. That is the creature's runtime state, not the
authored world.

## Shape

```json
{
  "version": 1,
  "name": "the neon district",
  "spawn": { "x": 0, "z": 0 },
  "areas": [
    {
      "id": "district",
      "ground": "asphalt",
      "height": 0,
      "walk": [[-48, -48], [48, -48], [48, 48], [-48, 48]]
    }
  ],
  "props": [
    {
      "id": "bench-1",
      "fallback": "bench",
      "model": null,
      "at": { "x": -2.35, "z": -1.45 },
      "rotY": 0,
      "scale": 1,
      "collider": { "kind": "circle", "r": 0.5 },
      "interact": { "radius": 1.1, "affordances": ["inspect", "sit"] },
      "tags": ["bench", "rest"],
      "label": "bench"
    }
  ],
  "places": ["bench", "tree"]
}
```

Units are metres. `x` / `z` are the ground plane and Y is up. `rotY` is radians
in JSON; the editor shows degrees and converts.

## What validation actually enforces

`src/world-manifest.js` validates the manifest; the startup call to
`validateConfig(world)` in `src/config.js` adds the action/tag checks. Together
they reject:

- no areas; an area with fewer than three points; a non-convex `walk`; duplicate
  or non-slug area ids. Winding is normalized to counter-clockwise, not rejected.
- a `spawn` outside every walkable area.
- more than `MAX_PROPS` (400) props; duplicate or non-slug prop ids.
- a prop `at` outside every area, or closer than 0.3 m to an area edge.
- an unknown `fallback`.
- a `model` that is not a relative `.glb` path, contains `..`, or starts with `/`.
- a `collider.kind` other than `circle` or `none`, or a circle with `r <= 0`.
- an affordance outside `inspect | sit | look | reach`, or a non-positive
  interaction radius.
- no tags, or a non-slug tag.
- `harvest` with `stock > maxStock` (stock is clamped and floored).
- a `place` that is not a prop tag.
- a `spawn` inside a prop collider (a soft lock).

Each prop needs at least one tag, and every tag referenced by `ACTIONS` must be
carried by at least one prop. The pseudo-targets `here`, `sky`, and `ground` are
exempt because they resolve from the body.

## Adding a fallback

`fallback` must exist in both places:

1. `FALLBACK_NAMES` in `src/world-manifest.js`
2. `FALLBACK_BUILDERS` in `src/world-build.js`

Build it at the origin with its feet on `y = 0` and return a `THREE.Group`. Add
a height in `LABEL_HEIGHT` if it needs a floating label. Add a manifest test.

## Adding a GLB

Put the file under `assets/world/` and use a path relative to that directory,
for example `"model": "cyberpunk/metro-cafe.glb"`.

- `modelNode` selects one named node out of the GLB.
- `normalize: true` recenters the model on X/Z and puts its lowest point on the
  ground. It does **not** resize it.
- `offsetY` lifts a centred-origin model to sit on the ground.
- `scale` and `rotY` apply to the whole holder.
- Inspect bounds, triangles, and clips with
  `node scripts/inspect-glb.mjs <file>`.
- `.gltf` kits (Poly Haven, KayKit, Quaternius) become one `.glb` first:
  `node scripts/pack-glb.mjs <in.gltf> --out <out.glb>` (optional
  `--strip-extension KHR_materials_transmission,...`). Record the licence and
  source in `assets/world/CREDITS.md` in the same change.

Every prop keeps its procedural fallback, so a missing or broken GLB must never
empty the world.

## Tags and affordances

Tags are the vocabulary the brain sees. Reusing an existing tag (`bench`, `tree`,
`bush`, `puddle`, ...) is almost always right; a new tag only helps if an action
or target actually uses it. Adding a second bench with `["bench"]` needs no code
change: `targetFor()` picks the nearest one.

Affordances map to existing actions (`inspect → inspect`, `sit → rest`,
`look → look`, `reach → reach`). Do not add one without a handler; validation
rejects it on purpose.

## Verify

```powershell
node --test test/world-manifest.test.js
node --test test/editor.test.js
```

Then start the server, open `/?edit=1`, save one small change, and confirm
`GET /api/world` returns it. Run `npm run smoke` when the change affects spawn,
walkability, or offerings.
