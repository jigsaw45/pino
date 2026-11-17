# World assets

Drop `.glb` files here, then reference one from a prop in `world/world.json`:

```json
{
  "id": "bench-2",
  "model": "bench.glb",
  "fallback": "bench",
  "at": { "x": 4.2, "z": 1.1 },
  "rotY": 0,
  "scale": 1,
  "tags": ["bench"],
  "interact": { "radius": 1.2, "affordances": ["inspect", "sit"] }
}
```

`model` is relative to this directory. `fallback` must be one of the procedural
shapes in `src/world-build.js`; it is what renders when the file is missing,
broken or still loading. A prop without a model is fine and is the default.

## Blender → GLB contract

- **Units:** metres. A bench is about 1.2 m wide, a tree about 2.5 m tall.
- **Up axis:** Y. Export with `+Y up` (the glTF default).
- **Origin:** at the feet / base centre, not the object's bounding-box centre.
  The prop's `at` is where the origin lands. If an asset has a centred origin,
  set `offsetY` on the prop (the sample `box.glb` uses `0.4` at scale `0.8`)
  instead of editing the model.
- **Scale:** 1 in the manifest means 1:1. Bake transforms before export.
- **Budget:** ≤ 20k triangles per prop, one or two materials, textures ≤ 1024².
  The template target is 60 fps at 1080p on an i5-8400 with integrated graphics.
- **Animation:** not supported in v1. Static props only.
- **Compression:** Draco and KTX2 are optional. If you use them, add the loader
  wiring in `src/world-build.js` and the decoder files under `vendor/`.
- **Naming:** lowercase, hyphenated, `.glb`; e.g. `bench.glb`, `berry-bush.glb`.

Blender export settings that work: `File → Export → glTF 2.0 (.glb)`, format
`glTF Binary`, `+Y up`, apply modifiers, no cameras or lights.

`npx gltf-transform` is allowed as a development tool for inspection and
compression. It is not a runtime dependency, and the project keeps no build
step.

## Licensing

Add one line per committed asset, including the source and licence:

```
bench.glb — Low Poly Bench by <author>, CC0, <url>
```

Do not commit an asset you cannot redistribute.

Current assets:

```
box.glb — Box, Khronos glTF Sample Assets, CC0 1.0, https://github.com/KhronosGroup/glTF-Sample-Assets
```

