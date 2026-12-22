# Cyberpunk town — asset request

> **History (2026-12-22):** this request was answered with the supplied
> `assets/world/cyberpunk/` pack, which was later found to lack redistribution
> licences (Sketchfab Standard / TexturesCom / Valve-derived). The 2026-12-22
> look pass replaced it with verified CC0/CC-BY assets (Quaternius, Poly Haven)
> and removed `assets/world/cyberpunk/`; see `PLAN-WORLD-LOOK.md` and
> `assets/world/CREDITS.md`. The document below is kept for context only.

The current yard is 32 × 32 m with 21 props. The target is a **96 × 96 m**
district — roughly **9× the ground area** — with four blocks, a main street,
side streets, alleys, a plaza, and a dense neon skyline, while keeping the same
walking speed, 1.9 m creature, and server-owned movement.

I will not generate the art. Drop the files into the folder layout below and I
will build the manifest, collision shapes, lighting, fog, signs and layout
around them.

## Art direction

**Recommended: stylized low-poly / hand-painted PBR cyberpunk.**

Think rainy neon, wet asphalt, crowded vertical signage, concrete and rust,
with clean silhouettes. It will age better with the current Hollow Walker and
run far faster than photoreal assets.

If you would rather have photoreal, tell me before downloading; the performance
budget and texture sizes change.

## Format contract

- **GLB / glTF 2.0 binary only.** The loader does not read FBX, OBJ or Blender
  files directly.
- **Metres.** Wamdarius is 1.9 m tall. A door is about 2.2 m, a floor about 3 m,
  a road lane about 3.5 m.
- **+Y up**, transforms applied, origin at the **base centre of the object**, not
  the bounding-box centre.
- **No cameras, no lights, no animation** on static props.
- **PBR materials**, textures embedded in the GLB. 1–2 materials per module.
- **Budget:** normal props ≤ 20k triangles; hero buildings ≤ 40k; textures
  1024 or 2048 px. Total pack under ~250 MB if possible.
- **No Draco or KTX2 compression** unless the pack includes the decoder files.
  Plain GLB is easier to load here.
- **Separate files per modular piece.** A whole building kit exported as one
  scene is much harder to place and collide with. Name each module clearly.
- Lowercase, hyphenated filenames: `building-mid-neon-01.glb`.
- Include a `manifest.csv` (or a text file) with one line per asset:
  `filename, category, width_m, depth_m, height_m, source, author, licence`.

## Folder layout

```text
assets/world/cyberpunk/
  buildings/
    modular/        ground floors, mid floors, corners, roofs, back walls
    hero/           restaurant, internet cafe, apartment, tower, arcade, clinic
  streets/         road, sidewalk, intersection, crosswalk, alley, plaza, stairs
  signs/           wall signs, blade signs, roof signs, billboards, holo panels
  props/           lamps, bins, vents, pipes, barriers, benches, kiosks, etc.
  vehicles/        cars, vans, bikes, monorail/tram pieces
  backdrop/        distant skyline, mega-tower, elevated rail, bridges
  decals/          graffiti, posters, road marks, puddles, hazard stripes
  textures/        wet asphalt, concrete, metal, grime, puddle masks
  manifest.csv
```

## Priority 1 — the minimum useful city kit

These unlock the first full build. Everything else is polish.

### 1. Modular building kit

One coherent kit, ideally on an 8 m grid.

- 3 facade styles (concrete apartment, glass/steel corporate, rusted market)
- **ground floor storefront** with door and window, 2 variants
- **mid-floor module** with windows, 2–3 variants
- **corner module**, 2 variants
- **roof cap / parapet**, 2 variants
- **back-alley wall** with service door
- **fire escape** or external stairs
- rooftop AC units, vents, antenna, pipes
- 12–20 pieces total

The kit can be one purchased pack. Do not download 20 unrelated buildings; a
coherent modular kit looks much better.

### 2. Street kit

- straight road tile
- 4-way intersection
- T-junction
- crosswalk tile
- sidewalk straight
- sidewalk corner
- curb / kerb ramp
- alley floor
- plaza / open paving tile
- raised walkway or short stairs
- 10–14 pieces

If the road tiles are 12 × 12 m, say so in the manifest; I will keep the grid
consistent.

### 3. Neon and signage

- 15–20 wall signs
- 5–8 vertical blade signs
- 3–5 roof signs
- 2–3 holographic billboards / ad panels
- generic glyphs, arrows, bars and symbols are better than real brand logos

Static emissive meshes are enough; I can add flicker and bloom in code.

### 4. Street props

Choose 15–20 from:

- street lamp, traffic light, bollard, barrier
- bins, dumpster, crates, barrels
- pipes, vents, cables, cable spools
- vending machine, kiosk, phone booth, bus stop
- bench, planter, fire hydrant, road cone
- food stall or market counter

These will be reused many times, so 15 good ones beat 60 unique ones.

### 5. Vehicles

- 3–5 static vehicles: a sedan, a van/taxi, a hover car or bike
- optional: one monorail/tram car for the backdrop
- no wheels or doors need to animate

### 6. Backdrop / skyline

- 6–10 low-poly distant building silhouettes
- 1 mega-tower or corporate spire
- 1 elevated rail / bridge section
- rooftop antennas and industrial stacks

These sit outside the walkable area and do not need collision detail.

### 7. Ground / PBR textures

If the kit does not already include them:

- wet asphalt
- concrete
- sidewalk tiles
- metal grating
- grime / rust masks
- puddle normal/roughness
- 1K or 2K, tileable

## Priority 2 — hero locations

These give the town identity. The internet cafe and restaurant are already
gameplay locations, so they should be the first two.

- **Internet cafe / cyber cafe** — glass front, screens, neon, a place to read
- **Restaurant / noodle bar** — counter, awning, warm light, open late
- **Apartment block** — fire escapes, balconies, laundry, satellite dishes
- **Corporate/security tower** — clean vertical mass, logo-less signage
- **Arcade or clinic** — one bright, saturated storefront
- **Market / pawn shop** — clutter, crates, tarps, cages

4–6 hero buildings is enough. They can be assembled from the modular kit plus a
few unique pieces.

## Priority 3 — polish

- graffiti and poster decal planes
- road arrows, hazard stripes, painted numbers
- puddles, drain grates, steam vents
- hanging cable bundles between buildings
- rooftop water tanks, satellite dishes, AC clutter
- neon “open” signs without readable brand names
- optional rain sprite / streak texture
- optional HDRI for the sky (or I can make a procedural neon dusk)

## What I do **not** need

- no NPCs or crowd characters yet — the creature is the only living thing, and
  the grounded-thinking check currently assumes that
- no interiors or enterable rooms
- no rigged people, animals or animated props
- no audio
- no real-world brand logos or copyrighted characters
- no crypto/token/coin art

## Licensing

Use CC0 or a licence that allows redistribution. Add one line per asset in
`manifest.csv`:

```csv
filename,category,width_m,depth_m,height_m,source,author,licence
building-mid-neon-01.glb,building,8,8,3,KitName,Author,CC0
```

Do not send ripped game assets. If a pack is paid, confirm the licence allows
you to use it in this project.

## Pack suggestions

Pick **one** visual family, not a mixture.

- **Synty POLYGON Cyberpunk City / Neon / Hover Cars** — stylized low-poly,
  coherent, fast, and close to the current creature style. My recommendation.
- **KitBash3D cyberpunk/neon kits** — more detail, heavier.
- **Poly Haven** — CC0 textures and HDRIs.
- **Quixel Megascans** — free with an Epic account; good wet asphalt, concrete,
  metal and decals.
- **Sketchfab** — filter to CC0/permissive and check the licence manually.

## The one thing to confirm before downloading

Which look do you want?

1. **Stylized low-poly neon** — recommended, fast, matches the creature.
2. **Semi-realistic** — more detail, tighter performance budget.
3. **Photoreal** — possible, but the town will be smaller or need aggressive
   culling and LODs.

Once the first pack is in `assets/world/cyberpunk/`, I will lay out the 96 × 96 m
district, write the manifest and colliders, and build the lighting/fog/neon
pass around the assets you provide.

## What arrived

The supplied files were copied into `assets/world/cyberpunk/` and used as-is:

- `buildings/hero/metro-cafe.glb` — the internet cafe, with its patio and vending
  machine retained as street furniture.
- `buildings/hero/chinese-market.glb` — the restaurant/night market, aligned to
  the grid in the south-east block with its stalls left walkable.
- `buildings/shops/shop-1…5.glb` — storefront rows along the avenue and cross
  street, reused for infill.
- `buildings/tower/high-rise-1.glb` — three apartment slabs that form the block
  walls and skyline.
- `props/street-objects.glb` — split by node (`modelNode`) into vending machine,
  bench, car door, arch, table, dumpster, barrier, barrel, cone, awning, sign,
  cinder blocks and fire ladder. The source scene is authored at ~2–4× life
  size, so each node has its own measured scale.
- `props/bench.glb` — one real bench by the cafe.
- `scenes/alley-scene.glb` — not placed yet; its authored bounds are
  246 × 219 × 413 m and it previews poorly at that scale. Kept for a later
  interior or a cropped alley pass.
- The animated donkey is unrelated to the cyberpunk build and is not copied into
  the world assets.

The layout lives in `world/world.json`: 96 × 96 m, four walkable blocks around
a central intersection, 78 props after the 2026-12-22 look pass, procedural
crosswalks, lane dashes, neon lamps/signs, pocket plazas and a distant instanced
skyline. The one-off generator (`scripts/make-cyberpunk-world.mjs`) has been
retired; the manifest is now the single source. `?overview` lifts the drone for
a layout pass; `?debug=1` shows live camera stats. Asset licences and
replacements are tracked in `assets/world/CREDITS.md` and
`PLAN-WORLD-LOOK.md`.
