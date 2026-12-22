# Wamdarius — world look, organization, graphics and asset plan

Status: **superseded** by `PLAN-WORLD-REDESIGN.md` (2026-12-22). The look pass
shipped as the baseline commit `4d7e0c4`; the district was then rebuilt from
scratch as "Neon Rain". Kept for history and the credit/licence rules.

Read with: `AGENTS.md`, `PLAN-WORLD.md` §0–§4.1, `.opencode/skills/world-manifest/SKILL.md`,
`CYBERPUNK-ASSETS.md`, `README.md`.

**Audit environment:** `node` and `npm` are **not on PATH** on this machine, so
`npm test`, `npm run smoke`, the server, `scripts/inspect-glb.mjs` and
`?debug=1` were **not run**. The audit below comes from reading code/docs, a
read-only Python port of `scripts/inspect-glb.mjs` over all 14 GLBs, licence
metadata embedded in the GLB JSON chunks, and previewing the supplied GLBs in
`asset-preview.html` (temporary static server, nothing written to the repo).
Re-run every recorded number with Node before Phase 0 closes.

**Owner decisions in §8 have defaults.** Phase 0 and Phase 1 can start without
waiting; Phase 2 (replacing licence-risk assets) needs answers to Q1–Q3.

---

## 1. Current-state audit (verified 2026-12-22)

### 1.1 World manifest

`world/world.json` — "the neon district", spawn `(0, 0)`.

| Item | Value |
| --- | --- |
| Areas | 5 convex polys: `district` asphalt 96 × 96 m at y=0 (−48..48) + 4 concrete blocks 37 × 37 m at y=0.015 (`nw/ne/sw/se-block`) |
| Props | **92**: 38 GLB-backed, 54 fallback-only |
| Places | 8: `street`, `internet-cafe`, `restaurant`, `post-office`, `market`, `shop`, `tower`, `neon` |
| Tags | 31 distinct; most common `neon` 49, `building` 23, `lamp` 20, `street` 18, `decor` 17, `shop` 17 |
| Affordances | `look` 92, `inspect` 55; `sit` and `reach` are never used |
| Colliders | 70 circle, 22 none |
| Labels | 20 canvas sprites (`bench`, `neon tree`, `rubble`, hero names, …) |
| Model reuse | 10 GLBs referenced; 17 shops reuse 5 files (counts 4/4/3/3/3); 3 towers reuse 1; 15 props are `modelNode` slices of `street-objects.glb` (13 street + 2 fences) |

Numbers from the audit scripts (`assets/world` + `assets/creature`):

- All assets on disk (world + creature): 14 GLBs total, **59.95 MB (57.17 MiB)**.
  `assets/world` = 49.2 MB: 36.5 MB referenced by the manifest, 12.74 MB
  `cyberpunk/scenes/alley-scene.glb` (unused), 1.6 KB `box.glb` (unused test
  fixture). `assets/creature` = 10.73 MB.
- **Fallback mismatch:** 35 of 38 GLB-backed props use `fallback: "generic"` —
  a **0.6 × 0.8 × 0.6 m grey box** (`src/world-build.js:421-427`). Only fences
  (2) and `bench-plaza` (1) have a matching fallback. The `internet-cafe` and
  `restaurant` fallback builders already exist (`src/world-build.js:277-316`)
  but are **not** referenced by the props that should use them.
- **Collider/footprint mismatches** (2D circles vs visual footprints):
  `restaurant-1` is a 19.69 × 6.39 × 27.18 m stall scene with `r: 6`;
  towers are 27.73 × 11.09 × 10.56 m slabs with `r: 12`; 17 shops use `r: 4.2`
  against footprints from 3.53 to 7.42 m wide. The middle of the 27 m market is
  solid to the creature; its ends are walk-through.
- **Protected vocabulary** (do not remove from the manifest):
  `ACTIONS` targets `restaurant`, `berry-bush`, `puddle` (`src/config.js`);
  code looks up `bench`, `internet-cafe`, `post-office`, `restaurant`, `puddle`,
  `berry-bush` via `nearestSeenProp` / `needsOffer`; every `places` entry must
  stay a prop tag; `inspect` needs props that carry the `inspect` affordance.
- **Offering placement** (`offeringSpot`, `src/world-manifest.js`) picks a prop
  8–20 m from the body and drops a point 1.5–3 m from it. Prop scatter is
  gameplay: do not thin out props without re-checking that `offeringSpot()`
  still finds free ground.
- **Source-of-truth drift:** `scripts/make-cyberpunk-world.mjs` is a stale
  one-off. It emits 91 props; `world.json` has 92. The missing one is
  `post-office-1` (plus the `post-office` place) — the uncommitted 32-line
  diff in `world/world.json`, `src/world-build.js` and
  `src/world-manifest.js`. Re-running the generator deletes the post office,
  and any `?edit=1` save desyncs it further.

### 1.2 Model inventory

Bounds are X × Y × Z in metres (Y = height), after node transforms. Textures are
embedded; "unique" is a hash count. Licence text is read from
`asset.extras` / `asset.copyright` inside each GLB.

| File | MB | Tris | Meshes / mats / imgs | Size (m) | Props | Clips / ext | Embedded licence |
| --- | ---: | ---: | --- | --- | ---: | --- | --- |
| `hero/chinese-market.glb` | 13.63 | 70,426 | 142 / 71 / 63 (41 unique, ≤512px) | 19.69 × 6.39 × 27.18 | 1 | none; `KHR_materials_unlit`; nodes named `element3ds_com_*` | **SKETCHFAB Standard** — katydid (Sketchfab); not a redistribution licence |
| `hero/metro-cafe.glb` | 2.49 | 14,762 | 13 / 13 / 13 (≤512px) | 8.22 × 10.32 × 14.55 | 1 | none | **CC-BY-4.0** — tl0615 (Sketchfab) |
| `buildings/shops/shop-1..5.glb` | 0.68–4.29 each | 908–1,408 each | 1 / 2 / 1–2 (≤1600px) | 3.53×4.42×7.89 … 7.42×9.31×4.61 | 17 | `KHR_materials_transmission` (4 of 5) + specular/ior | **none**; `copyright: katznboyz`; images `TexturesCom_*` |
| `buildings/tower/high-rise-1.glb` | 5.03 | 34,689 | 1 / 2 / 2 (≤1600px) | 27.73 × 11.09 × 10.56 | 3 | `KHR_materials_transmission` + specular/ior | **none**; `copyright: katznboyz`; `TexturesCom_*` |
| `props/bench.glb` | 2.32 | **96,000** | 1 / 1 / 0 | 3.00 × 1.16 × 0.92 | 1 | none | **CC-BY-4.0** — YouniqueĪdeaStudio |
| `props/street-objects.glb` | 3.43 | 7,430 total (15 nodes) | 15 / 15 / 15 (≤1024px) | scene 20.37 × 22.48 × 82.19 | 15 | none | **CC-BY-4.0** — Leafia dev.; page says "Credits: Valve" (Source Engine ports) |
| `scenes/alley-scene.glb` | 12.74 | 35,610 | 8 / 6 / 18 (≤1024px) | 246 × 219 × 413 | 0 | none | **CC-BY-4.0** — jorge_peral |
| `world/box.glb` | 0.002 | 12 | 1 / 1 / 0 | 1.0 cube | 0 | none | CC0 — Khronos glTF Sample Assets |
| `creature/hollow-walker.glb` | 8.11 | **75,428** | 1 / 1 / 3 (2048², 3.54 MiB) | 1.12 × 1.66 × 0.56 (scaled to 1.9) | — | 1 skin, 68 nodes; Running 0.63 s, Walking 1.03 s, BeHit_FlyUp 1.5 s, Run_03 0.8 s, Skill_01 1.07 s | **none**; README: owner-supplied Meshy model, "confirm redistribution terms" |
| `creature/donkey.glb` | 2.62 | 19,399 | 6 / 6 / 6 (≤2048²) | 1.99 × 2.20 × 1.64 | — | static, no skin | **none**; generator `fab-model-conversion` |

### 1.3 Rendering

| Concern | Current code |
| --- | --- |
| Renderer | `WebGLRenderer({ antialias: true })`, DPR capped at 1.5, sRGB output, **no tone mapping**, **no shadow maps**, **no `scene.environment`** (`src/world.js:615-618`) |
| Camera | Perspective 48° FOV, near 0.1, far 260; `?overview` = camera y 118, fog 130–240; `?watch=1` = (13, 10, 16) |
| Sky / fog | Flat `scene.background` colour + `THREE.Fog(color, 40, 150)`, both keyed to the day clock (`src/world.js:620-622, 635-673`) |
| Lights | 1 hemisphere (1.35) + 1 directional (1.4); **6 lit neon lamps each add a `PointLight` (0x67d9ff, 10, 16, 2)** (`src/world-build.js:108`) = 6 dynamic point lights; no env light |
| Clock | 1 real hour = 1 in-world day (`CONFIG.world.realSecondsPerDay = 3600`), starts 08:00; 8-key sky/sun/hemi table (night 0x141a2b, day 0xbcd7f2, dusk 0xf0b880) |
| Ground | 5 flat-colour triangulated meshes (`GROUND_COLORS`, roughness 1), concrete blocks only +0.015 m with no curbs or texture; 600 × 600 dark floor at y −0.12; 36 instanced skyline boxes in 2 instanced draws at 94–140 m |
| Fallbacks | Fully procedural, per-prop geometry and materials (not shared): tree 3 spheres, bench 4 boxes, crosswalk 8 boxes, road-lines **20 boxes**, neon-sign 3 boxes, lamp pole + glow, post-office 8 boxes; 54 props have nothing else |
| Labels | 20 canvas sprites (256 × 64), each its own texture + material, visible inside 20 m, `L` toggles all |
| GLB loading | Per-URL `modelCache`, `clone(true)` per prop (shared geometry/materials); `normalize` re-centres X/Z and grounds Y (no rescale); fallback builds immediately, is disposed on successful load, kept on error + `console.warn` |
| Manifest model rule | `MODEL = /^[a-z0-9][a-z0-9._/-]*\.glb$/` (`src/world-manifest.js:48`) — `.gltf` kits must be packed to `.glb` |
| Recorded baseline | **144 fps, 6.9 ms, ~322 draw calls, ~554k tris** at 1080p in `?overview` on the i5-8400 / UHD 630 (`PLAN.md:473-477`, `TODO.md:527-530`) |
| Not recorded | day vs night split, per-pass cost, transmission pass, GPU memory, draw calls outside overview, frame time while walking/animating |

Likely hotspots from the inventory (estimate until measured):

- `chinese-market.glb`: **142 meshes + 71 materials** ≈ up to 142 draw calls
  (~44% of 322) and 63 embedded images.
- **Transmission pass:** three.js renders an extra scene pass when any material
  uses `KHR_materials_transmission`; four of five shop models and the tower use
  it (17 shops + 3 towers).
- **Triangles:** towers 3 × 34,689 = 104k, bench 96k, creature 75k, market 70k
  = 346k of the 554k from four files.
- Six `PointLight`s evaluated per fragment on every `MeshStandardMaterial`.
- Unshared procedural fallback meshes (road-lines alone is 20 draws) + 20
  label sprites + 6 point lights; `bench`, `crosswalk`, `neon-sign` each
  multiply across the district.

### 1.4 Licence findings — the blocker

Nothing in the repo records per-file credits except `box.glb`
(`assets/world/README.md`). The GLB metadata shows the real picture:

| File(s) | Evidence | Status | Action |
| --- | --- | --- | --- |
| `chinese-market.glb` | `asset.extras.license = "SKETCHFAB Standard"`, author katydid, source sketchfab.com/3d-models/chinese-market-74ce2820…; nodes `element3ds_com_*` | **Not redistributable** as a repo asset (Sketchfab Standard is not CC) | Replace (Q1/Q2) |
| `shops/shop-1..5.glb`, `tower/high-rise-1.glb` | `asset.copyright = "katznboyz"`, images `TexturesCom_Shops*` / `TexturesCom_HighRiseTowerblocks*`, no licence field | **Unknown** — artist + commercial texture set | Owner confirms in writing or replace (Q1/Q2) |
| `props/street-objects.glb` | extras say CC-BY-4.0, author Leafia dev., but the Sketchfab page description reads "Credits: Valve — Source Engine street objects" | **Doubtful** — likely Valve-derived | Replace |
| `hero/metro-cafe.glb` | extras CC-BY-4.0 (tl0615), Sketchfab page links CC-BY | **OK with attribution** | Keep + credit line |
| `props/bench.glb` | extras CC-BY-4.0 (YouniqueĪdeaStudio), Sketchfab page links CC-BY | **OK with attribution**; 96k tris is the problem | Credit if kept; prefer replacing with a 630-tri CC0 bench |
| `scenes/alley-scene.glb` | extras CC-BY-4.0 (jorge_peral) | Legal, but **unused** (12.74 MB) | Remove (or credit and use later) |
| `creature/hollow-walker.glb`, `donkey.glb` | no licence metadata; README says supplied with the project, "confirm redistribution terms" | **Unconfirmed** | Owner confirms or replace (Q1/Q3) |

`assets/world/README.md` credits only `box.glb`. There is no `CREDITS.md`.

### 1.5 Weak points, ranked

| # | Priority | Weak point | Evidence |
| --- | --- | --- | --- |
| 1 | **P0** | Licence exposure: 36 of 38 GLB-backed props use assets whose licence is not redistributable, unknown or doubtful (only `metro-cafe` and `bench` are verified CC-BY); both creatures are unconfirmed | §1.4 |
| 2 | P1 | 35/38 GLB props fall back to a 0.6 m grey cube; 54 props are untextured primitives | §1.1 |
| 3 | P1 | Flat untextured ground, no curbs, no wet/asphalt read, invisible world edge at ±48 m against a flat 600 m floor | `world-build.js:553-564`, `world.js:620-622` |
| 4 | P1 | No tone mapping, no environment light, no grounding (no blob shadows), 6 point lights, flat fog | `world.js:615-673` |
| 5 | P1 | Collider/footprint mismatches (27 m market vs r=6; 27.7 m tower vs r=12) | §1.1 |
| 6 | P2 | Overweight outliers: bench 96k, towers 104k, market 142 meshes/71 mats, creature 75k; transmission pass | §1.2, §1.3 |
| 7 | P2 | Sprawl and sameness: 17 cloned shops, 20 procedural lamps, 12 signs, 4 identical plazas, 20 labels, 20-box road lines | `world.json`, `world-build.js` |
| 8 | P2 | Stale layout generator desyncs from `world.json`; 12.74 MB dead `alley-scene.glb`; no credits file | §1.1, §1.4 |

---

## 2. Target look / art direction

### 2.1 Recommendation: **"Neon Dusk, Wet Concrete"** — semi-realistic low-poly cyberpunk

Keep the district the owner already chose (the semi-realistic, photo-textured
low-poly look of `metro-cafe.glb` and the street objects), and make it look
finished: a quiet, rain-slick district at dusk, where **wet ground carries the
neon** and the city reads from the spawn intersection in every direction.

One frame, described so any agent can judge a screenshot against it:

- Indigo-to-charcoal night sky with a soft city glow near the horizon; a ring
  of dark tower silhouettes with sparse lit window bands (no flat horizon).
- Slate asphalt with visible grain, normal-mapped and **damp** (roughness ≈
  0.35–0.55 over a sky-reflection environment map), so magenta/cyan signs and
  amber shop windows streak across the street.
- Cool concrete blocks with real curbs, grates and puddles; the four blocks
  read as raised pavement, not slightly different flat colours.
- Boxed storefronts and mid-rise slabs with glowing windows and fictional neon
  blade signs; street-level clutter (benches, utility boxes, barrels, lamps)
  grounds the bottom third of the frame.
- Every object sits on the ground (blob shadow decal under the creature and
  key props). No floating objects, no unlit materials except deliberate signs.
- By day the palette turns overcast cool-warm haze (not bright blue): the
  district is a night city that happens to have daylight.

Palette anchors (existing clock colours stay as the night/dusk anchors):

| Token | Hex | Use |
| --- | --- | --- |
| Night sky | `#141a2b` → `#1a2036` | background, fog, HDRI grade |
| Day haze | `#aebdd0` / dusk `#f0b880` | sky keyframes (replace current bright `#bcd7f2`) |
| Asphalt | `#232832` | wet ground base (texture × colour) |
| Concrete | `#474e59` / `#5b6470` | blocks, curbs |
| Neon magenta | `#ff4fd8` | signs, emissive 1.8–3.0 |
| Neon cyan | `#35d7ff` | signs, lamps, emissive 1.8–3.0 |
| Amber / warm window | `#ffb347` / `#ffcf8a` | lamps, shop windows, market |

Material rules:

- PBR everywhere except deliberate sign faces: ground roughness 0.35–0.55
  (wet look comes from env reflections, not from a mirror mesh); concrete 0.85–1;
  metal 0.35–0.5; glass never `KHR_materials_transmission` — use alpha-blended
  glass or opaque emissive windows (removes the transmission pass).
- Neon: emissive materials + additive glow billboards; avoid relying on
  unlit (`KHR_materials_unlit`) meshes so the day clock still moves the scene.
- Signage: fictional glyphs, arrows, bars and symbols generated on canvases
  (one 512² atlas), no real brands.
- Day/night: keep 1 real hour = 1 day. Night is the signature (roughly 19:00–
  05:00 in-world); window/lamp emissive intensity ramps up as the sky darkens;
  fog blends to the sky colour; environment intensity drops at night while
  neon glow rises.

### 2.2 Rejected alternatives

| Alternative | Why not |
| --- | --- |
| Full stylized/chibi CC0 rebuild (KayKit City Builder Bits, Kenney City Kit, Quaternius) as the primary art direction | Coherent and clean-licensed, but KayKit's bench is 0.40 × 0.10 × 0.15 m / 44 tris and visibly cartoon-scale; it clashes with the surviving CC-BY `metro-cafe` and loses the semi-realistic register the owner supplied. Keep as the emergency clean-slate option only if the owner confirms no supplied assets can ship. |
| Photoreal rebuild | Poly Haven's `modular_urban_apartments_facade` alone is **270,045 tris / 147 meshes** per 3.8 × 3.1 × 3.6 m module; `potted_plant_01` is 176k tris. It cannot fit the UHD 630 floor or the 1080p/60 target for a 96 m district. |
| Keep the supplied pack as-is, just add effects | Doesn't fix the licence blocker, the 0.6 m grey-box fallbacks, the collider mismatch or the draw-call hotspots. |

---

## 3. World organization and source-of-truth flow

### 3.1 One source of truth

`world/world.json` is the **single authored source**. It is edited by hand or
through `?edit=1` → `POST /api/admin/world` (validate → atomic write + `.bak` →
hot-swap) and validated at startup (`validateWorld` + `validateConfig(world)`).

- **Retire `scripts/make-cyberpunk-world.mjs`** (delete; git history keeps it).
  It already drifts by `post-office-1`; any editor save drifts it further.
  Do not replace it with a second generator unless it reads and rewrites
  `world.json` itself.
- Fold the existing uncommitted post-office change (`world/world.json`,
  `src/world-build.js` post-office fallback, `src/world-manifest.js`
  `FALLBACK_NAMES`) into the first Phase 0 commit.
- Every prop keeps at least one tag; every `ACTIONS` tag and every `places`
  entry stays covered; affordances stay in `inspect | sit | look | reach`;
  every prop keeps a procedural fallback; max 400 props; spawn clear of
  colliders; new fallback names go in both `FALLBACK_NAMES`
  (`src/world-manifest.js`) and `FALLBACK_BUILDERS` + `LABEL_HEIGHT`
  (`src/world-build.js`), plus the skill doc and tests.
- Add `assets/world/CREDITS.md` (§4.5) and keep it current in the same change
  as any asset add/remove.

Asset flow:

```
licence-verified source (Poly Haven / ambientCG / GitHub / itch)
  → scratch download outside the repo
  → scripts/pack-glb.mjs  → assets/world/<category>/<name>.glb
  → assets/world/CREDITS.md line
  → world/world.json prop (model, fallback, collider, tags, affordances)
  → validateWorld + validateConfig (startup + tests)
  → GET /api/world → src/world-build.js (fallback first, GLB upgrade in place)
```

### 3.2 District layout on the existing 96 × 96 m footprint

Keep the four-block cross plan (18 m avenues between block edges at ±9, 2 m
outer margin, spawn 0,0). Give each quadrant one readable identity and one
landmark visible from the intersection:

| Quadrant | Zone | Anchor | Fix |
| --- | --- | --- | --- |
| NW (−, −) | **Cafe corner** | `internet-cafe-1` at (−16, −12) (CC-BY, keep) | one pocket plaza, bench + tree + lamp near the cafe front; clean sightline from spawn |
| NE (+, −) | **Apartment row / shop row** | 1–2 tower slabs at (31, −34) + east shop row (x=13) | replace 9 cloned shops with 3–4 varied storefronts; tower footprint visible; lit window bands |
| SE (+, +) | **Market & post** | `restaurant-1` at (28, 29) + `post-office-1` at (13, 15) | restaurant becomes a compact night-market block (≤ 10 m footprint), post office gets a clear sign/mailbox silhouette; keep both tags |
| SW (−, +) | **Rest plaza** | plaza set around (−24, 24) | densest tree/bench cluster, puddle + berry bush already nearby at (6,3)/(8,6) |

Organization rules:

- **Sightlines:** from spawn, each avenue end should show a landmark silhouette
  or a gate/arch, never bare floor. From `?watch=1` ((13, 10, 16), looking at
  spawn) the cafe sign, one shop row and one tower should read in one frame.
- **Boundary:** the walkable edge at ±48 m is an invisible wall today. Add a
  low continuous boundary treatment on the outer ring (instanced neon-edged
  barrier/chain-link posts or kerb + darker apron from ±48 to ±60 m) so the
  edge is legible; do not add colliders — the polygon edge already holds the
  creature.
- **Circulation:** keep avenues clear (props inside blocks, never in the
  central 8 m of the intersection); keep raised blocks (walkable polygons at
  y=0.015) and draw curbs as decor with `collider: none`.
- **Offering anchors:** keep 45–65 props with a good scatter across all four
  blocks and the avenue edges (the current 92 is denser than needed, 45–65
  still gives `offeringSpot` neighbours 8–20 m from everywhere). Re-run
  `npm run smoke` after any prop removal.
- **Labels:** keep labels only for the 6–8 hero/interactive places (cafe,
  night market, post office, 2–3 benches, berry planter, puddle); show within
  ~12–15 m; no labels on the 4 identical trees/signs, lamps, rubble or decor.
  `L` still toggles all.

### 3.3 Prop taxonomy and target counts (92 → 60–75)

| Group | Count target | Examples | Collider |
| --- | --- | --- | --- |
| Hero landmarks | 4–6 | cafe, night market, post office, 2–3 tower slabs | circle matched to footprint (or box, Q7) |
| Shopfronts | 8–12 (6–7 modules reused) | storefront A–F with procedural sign variants | circle matched to façade depth |
| Plaza sets | 4 | bench + tree + lamp + sign per quadrant (varied accents) | bench r≈0.6, tree r≈0.4, rest none |
| Street furniture | 12–18 | 6 lit + 6 dim lamps, 4–6 Poly Haven props ×1–2, puddles, manholes | lamps r 0.2; utility box r 0.4; none for puddles/manholes |
| Functional flora/water | 3 | `berry-bush` (keep `harvest`), `puddle`, 4–6 trees | bush 0.5, tree 0.4, puddle none |
| Ground dressing | 6–10 | crosswalks ×4, road lines ×1, curbs, boundary ring | none; `look` only |

Naming: prop ids stay `<kind>-<n>` (`shop-01`, `neon-lamp-01`, `plaza-bench-1`);
new ids follow the same slug. Model files are lowercase, hyphenated, under a
category folder (§3.4). No prop without a matching fallback.

### 3.4 Asset tree and conventions

```text
assets/
  creature/
    hollow-walker.glb            # owner-confirmed, or replaced (§5.3)
  world/
    CREDITS.md                   # every committed asset, one line each (§4.5)
    README.md                    # authoring/export contract (update credit section)
    hero/                        # metro-cafe.glb (CC-BY), night-market.glb, post-office.glb
    shops/                       # shop-a.glb … shop-f.glb
    buildings/                   # tower-a.glb …
    street/                      # painted-wooden-bench.glb, street-lamp-01.glb,
                                 # utility-box-02.glb, barrel-stove.glb, old-tyre.glb, trashbag.glb
    textures/                    # asphalt-02-diff-1k.jpg, asphalt-02-nor-1k.jpg, asphalt-02-arm-1k.jpg,
                                 # concrete-01-diff-1k.jpg, …
    sky/                         # shanghai-bund-1k.hdr
```

Conventions:

- `model` paths are `.glb` only, relative to `assets/world/`, lowercase; the
  regex in `src/world-manifest.js:48` enforces it. Kit `.gltf` + `.bin` + PNGs
  (Poly Haven, KayKit, Quaternius) are packed by `scripts/pack-glb.mjs`.
- One `.glb` = one prop model (no `modelNode` slicing once `street-objects` is
  replaced). `normalize: true` re-centres X/Z and grounds Y — models keep
  their authored scale in metres; if source units differ, bake via `scale` in
  the manifest or in the packer and record it in `CREDITS.md`.
- `offsetY` stays 0 for feet-origin models. No prop should need it after Phase 2.
- Textures: 1k for street props and ground (2k only for a hero façade if
  measured), JPEG for colour/normal/ARM, PNG only where alpha is needed.
  `src/world-build.js` maps ground kinds (`asphalt`, `concrete`) to texture
  sets in code; no manifest schema change for materials.
- Sky/env: `assets/world/sky/shanghai-bund-1k.hdr` loaded with
  `RGBELoader` (vendor it from three r170 examples) → `PMREMGenerator`.
- Every GLB prop's `fallback` names a procedural builder that reads like the
  same class of object (no `generic` on hero/shop/tower props).

### 3.5 Creature and body

- Default body: `CREATURE.body = "walker"` → `assets/creature/hollow-walker.glb`
  (1.9 m in-game, 75,428 tris, one skinned mesh, 5 clips).
- It has no `Idle`, `Rest`, `Eat` clips: `src/world.js:524-529` plays
  `Walking` at `timeScale 0.12` for idle and pauses it for rest/drink. Fix in
  code with a small **pose layer** (§5.3) rather than a new dependency.
- `donkey`, `kiwi`, `humanoid`, `blob` remain alternates (`?body=…`). `donkey`
  ships only if the owner confirms its licence; otherwise drop it from
  `FIGURES` and the README rather than redistribute an unconfirmed file.

---

## 4. Asset sourcing (verified from this machine, 2026-12-22)

Every row below was checked with a real request (`curl.exe` / Python) or a
download + inspection. Sizes are the 1k packages; "pkg" = glTF + `.bin` +
textures as listed by the source API. Poly Haven's glTF packages are fetched
directly from `dl.polyhaven.org`, then packed to GLB with a script — verified
end-to-end on `street_lamp_01` (6,419 B gltf + 748,908 B bin + 3 JPGs →
**2,471,576 B GLB**, 30,610 tris, 3.87 m tall) and on KayKit's `bench.gltf`
(→ 24,084 B GLB, 44 tris).

Licence evidence fetched and read:

- Poly Haven: <https://polyhaven.com/license> — "All assets … licensed as CC0";
  asset JSON also carries `"license": "https://creativecommons.org/publicdomain/zero/1.0/"`.
- ambientCG: <https://ambientcg.com/license> — "All ambientCG assets are
  provided under the Creative Commons CC0 1.0 Universal License."
- KayKit: repo `LICENSE.txt` — CC0 1.0.
- Quaternius: each pack page states `License CC0` + links
  `creativecommons.org/publicdomain/zero/1.0/`.
- Kenney: asset page states `License: Creative Commons CC0`.
- Poly Pizza: per-model page states licence (example below: "Public Domain
  (CC0)"); a bundle page can mix CC0 and CC-BY — check each model.

### 4.1 Verified direct-download assets (no login, no browser needed)

| Asset | Licence | Verified | Fit / role | Size / tris |
| --- | --- | --- | --- | --- |
| Poly Haven `asphalt_02` 1k | CC0 | API + direct JPG 200 | district ground texture set (diff 731,707 B, nor_gl 1,240,122 B, arm 296,770 B) | 2.27 MB; PBR |
| Poly Haven `concrete_floor_worn_001` 1k | CC0 | API + direct JPG 200 | block pavement / curbs (diff 118,806 B, nor_gl 110,906 B, arm 152,919 B) | 0.38 MB; PBR |
| Poly Haven `shanghai_bund` 1k HDR | CC0 | files API + HDR 200 (1,640,377 B) | night-city sky + env reflections. Alternatives: `modern_buildings_night` (1.66 MB), `cobblestone_street_night` (1.76 MB) | 1.64 MB; equirect HDR |
| Poly Haven `painted_wooden_bench` | CC0 | files API + glTF JSON | replaces 96k-tri bench + procedural benches; 1.16 × 0.89 × 0.50 m | pkg 1.90 MB; **630 tris** |
| Poly Haven `street_lamp_01` | CC0 | full download + packed GLB inspected | 2 hero lamps at the intersection (not 20×); 3.87 m tall | pkg 2.07 MB → GLB 2.36 MiB; 30,610 tris |
| Poly Haven `street_lamp_02` | CC0 | files API + glTF JSON | wall/short lamp alternative; 0.39 × 1.68 × 0.81 m | pkg 1.78 MB; 20,338 tris |
| Poly Haven `utility_box_02` | CC0 | files API + glTF JSON | street dressing; 0.92 × 1.12 × 0.43 m | pkg 1.94 MB; 6,268 tris |
| Poly Haven `barrel_stove` | CC0 | files API + glTF JSON | warm market-corner prop; 0.59 × 0.86 × 0.59 m | pkg 2.05 MB; 9,216 tris |
| Poly Haven `old_tyre` | CC0 | files API + glTF JSON | street clutter; 0.60 × 0.60 × 0.16 m | pkg 2.13 MB; 2,880 tris |
| Poly Haven `trashbag` | CC0 | files API + glTF JSON | street clutter; 0.53 × 0.57 × 0.46 m | pkg 1.62 MB; 4,482 tris |
| Poly Haven `water_manhole_cover` | CC0 | files API + glTF JSON | road detail; 0.69 × 0.07 × 0.69 m | pkg 2.23 MB; 6,301 tris |
| Poly Haven `outdoor_table_chair_set_01` | CC0 | files API + glTF JSON | market/cafe seating; 0.79 × 0.86 × 1.71 m | pkg 1.18 MB; 9,828 tris |
| Poly Haven `metal_trash_can` | CC0 | files API + glTF JSON | sidewalk bin; 0.61 × 0.98 × 0.56 m | pkg 4.76 MB; 13,960 tris |
| Poly Haven `modular_fire_escape` | CC0 | files API + glTF JSON | façade detail on an apartment block; 4.89 × 6.47 × 1.66 m | pkg 4.58 MB; 11,322 tris |
| ambientCG `Asphalt033` 1K-JPG | CC0 | API `downloadLink` + GET 200 (9,722,569 B zip) | alternative ground texture set (also `Road012A`, `Concrete049`) | ~9.7 MB zip |
| Poly Pizza `Cyberpunk Platform` (Quaternius) | CC0 (per page) | page text + static GLB 200 | example of direct CC0 GLB download; a modular platform, not needed for Phase 1 | 853,792 B; 13,328 tris; 6 mats; 1 texture |
| KayKit City Builder Bits 1.0 | CC0 | GitHub raw gltf/bin/png 200; packed + inspected | 41 `.gltf` models, one 1024² atlas. **Chibi/cartoon scale/style — not for the semi-realistic district** (bench 0.40 × 0.10 × 0.15 m, 44 tris, GLB 24 KB) | tiny; 32+ models |

Poly Haven models are glTF packages with external buffers and textures; they
are **not** `.glb` until packed. Their textures are 1k JPGs (an ARM map packs
AO/roughness/metalness in one image).

### 4.2 Verified sources that need a browser download or a pack unpack

| Source | Licence | Verified | Role | Download reality |
| --- | --- | --- | --- | --- |
| **Quaternius Downtown City MegaKit** — <https://quaternius.com/packs/downtowncitymegakit.html> | CC0 (page states it) | page fetched 200; itch page fetched: "Name your own price", "CC0 License" | 315 modular building + street models, FBX / Blend / glTF. Primary candidate for Phase 2 city mass (shops, towers, night market) after previewing 5–8 pieces for style fit | Free via <https://quaternius.itch.io/downtown-city-megakit> (itch flow, browser). No direct curl URL verified |
| Quaternius Cyberpunk Game Kit — <https://quaternius.com/packs/cyberpunkgamekit.html> | CC0 | page fetched 200 | 71 models (animated hero, enemies, platforms, props), FBX/OBJ/Blend/glTF | Free download button opens a Google Drive folder (browser); single models also on Poly Pizza (above) |
| Quaternius Universal Base Characters (26 animated models) + Universal Animation Library (120+ animations, GLB) | CC0 | pages fetched 200 | Creature fallback if Hollow Walker licence fails (Q3): base character + animation pack share a universal humanoid rig | <https://quaternius.itch.io/universal-base-characters>, <https://quaternius.itch.io/universal-animation-library> (browser) |
| Quaternius Ultimate Animated Animals (12 animals, 12+ clips each, glTF) | CC0 | page fetched 200 | Alternate bodies (donkey/kiwi replacement) if needed | Google Drive folder link on page |
| Kenney City Kit (Commercial) — <https://kenney.nl/assets/city-kit-commercial> | CC0 (page) | page fetched 200; 50 models GLB/FBX/OBJ | Backup city kit (flat low-poly; style clash with semi-realistic district) | `https://kenney.nl/download-link/<id>` returns `{"error":"forbidden"}` to curl — needs a browser session |
| Sketchfab (supplied files' origin) | per model | pages fetched 200 | Not a sourcing route for new assets here | Downloads need login/API token — not scriptable |

### 4.3 Verified heavy — do **not** pull into the district

| Asset | Why |
| --- | --- |
| Poly Haven `modular_urban_apartments_facade` | 270,045 tris, 147 meshes, 15.7 MB (1k) for a 3.8 × 3.1 × 3.6 m module |
| Poly Haven `modular_chainlink_fence` | 89,232 tris, 20 meshes, 6.95 MB |
| Poly Haven `potted_plant_01` | 176,226 tris, 6.03 MB |
| Poly Haven `modular_electric_cables` | 42,078 tris, 49 meshes, 5.74 MB |
| Poly Haven `modular_street_seating` | 25,156 tris, 16 meshes, 7.27 MB — only if a bench hero prop really needs it |
| KayKit / Kenney kits as district primary | visual register clash (§2.2) |

### 4.4 Phase 1 shopping list — 9 items, ~16 MB, first visible jump

| # | Item | Source (verified) | Role | Lands as |
| --- | --- | --- | --- | --- |
| 1 | `asphalt_02` 1k (diff, nor_gl, arm) | Poly Haven, CC0 | wet district ground | `assets/world/textures/asphalt-02-*`; `GROUND_COLORS.asphalt` material |
| 2 | `concrete_floor_worn_001` 1k (diff, nor_gl, arm) | Poly Haven, CC0 | block pavement + curb tone | `assets/world/textures/concrete-01-*`; `GROUND_COLORS.concrete` |
| 3 | `shanghai_bund` 1k HDR | Poly Haven, CC0 | night sky + env reflections | `assets/world/sky/shanghai-bund-1k.hdr`; PMREM env + sky/glow tint |
| 4 | `painted_wooden_bench` | Poly Haven, CC0 | replaces `bench.glb` (96k tris) | `assets/world/street/painted-wooden-bench.glb`; `bench-plaza` model swap, fallback `bench` |
| 5 | `street_lamp_01` | Poly Haven, CC0 | 2 hero lamps at the intersection | `assets/world/street/street-lamp-01.glb`; 2 new props or two of the corner lamps, fallback `neon-lamp` |
| 6 | `utility_box_02` | Poly Haven, CC0 | sidewalk dressing | `assets/world/street/utility-box-02.glb`, fallback `street-prop` |
| 7 | `barrel_stove` | Poly Haven, CC0 | warm corner near the market/cafe | `assets/world/street/barrel-stove.glb`, fallback `street-prop` |
| 8 | `old_tyre` | Poly Haven, CC0 | clutter cluster | `assets/world/street/old-tyre.glb`, fallback `street-prop` |
| 9 | `trashbag` | Poly Haven, CC0 | clutter cluster | `assets/world/street/trashbag.glb`, fallback `street-prop` |

Credit lines to paste into `assets/world/CREDITS.md` (author = Poly Haven):

```text
textures/asphalt-02-diff-1k.jpg — "Asphalt 02" by Poly Haven, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://polyhaven.com/a/asphalt_02, retrieved 2026-12-22
sky/shanghai-bund-1k.hdr — "Shanghai Bund" by Poly Haven, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://polyhaven.com/a/shanghai_bund, retrieved 2026-12-22
street/painted-wooden-bench.glb — "Painted Wooden Bench" by Poly Haven, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://polyhaven.com/a/painted_wooden_bench, modified: glTF→GLB packed, retrieved 2026-12-22
```

(One line per file or per pack with file list — pick one style and keep it.)

### 4.5 Credits format — `assets/world/CREDITS.md`

```markdown
# World asset credits

## Verified and committed
metro-cafe.glb — "Metro Cafe" by tl0615, CC-BY-4.0
(https://creativecommons.org/licenses/by/4.0/),
https://sketchfab.com/3d-models/metro-cafe-a0f67f183f1848a38afa87e35100a163,
modified: recentred/grounded in-game (normalize), retrieved 2026-12-22

## Owner-supplied — pending written confirmation (do not redistribute)
cyberpunk/buildings/hero/chinese-market.glb — embedded licence "SKETCHFAB Standard", author katydid — NOT redistributable; replace

## Removed / replaced
(old path → replacement, date)
```

Rules: every committed GLB and texture has a line with title, author, licence
+ URL, source URL, modifications, date. CC-BY lines stay forever (attribution
is a licence condition); CC0 lines are still recorded. If in doubt, the asset
does not ship.

---

## 5. Models: gap list → replacements → manifest/fallback changes

### 5.1 Building and street gaps

| Current prop(s) | Now | Target (licence-safe) | Manifest change | Fallback change |
| --- | --- | --- | --- | --- |
| `internet-cafe-1` | `metro-cafe.glb` (CC-BY, keep) | keep model + credit; verify the Sketchfab page link is still live at commit | `fallback: "internet-cafe"` (builder exists) | already exists |
| `restaurant-1` | `chinese-market.glb` — 13.6 MB, 70k tris, 142 meshes, Sketchfab Standard | **replace**: CC0 night-market block from Quaternius Downtown kit + procedural awning/sign, or code-built stalls with CC0 textures; footprint ≤ 10 m; keep tags `restaurant`, `market`, `building` | new `model`, `normalize: true`, collider `r` ≈ footprint | `fallback: "restaurant"` (builder exists) |
| `shop-01…17` | 17 clones of 5 unverified GLBs; 4/5 use transmission | **replace**: 6–7 modules from Quaternius Downtown kit (or 3–4 code-built textured facades) placed as 8–12 storefronts with procedural sign variants; keep tags `shop`, `building`, `neon` | one entry per storefront, collider matched to façade depth | new `shop` fallback (lit window + awning box); remove `generic` from shops |
| `tower-1…3` | 3 × `high-rise-1.glb` = 104k tris, unverified, transmission | **replace**: 2 tower slabs (kit or textured procedural slab) at (31,−34) and (−31,34), or keep 3 lighter modules; target ≤ 15k tris each; keep tag `tower` | one entry per slab, new model, collider matched (drop the third or reuse a lighter module) | new `tower` fallback (slab with emissive window grid) |
| `street-vending…street-fire-ladder` (13) | `street-objects.glb` (Valve-derived) node slices | **replace**: Poly Haven props (§4.4 #6–9, plus `metal_trash_can`/`water_manhole_cover` as budget allows) + improved procedural vending/awning/barrier where no asset exists; keep a `prop`/`street` prop on each | separate `.glb` each, `modelNode: null`; keep `tags` (`prop`, `street`) and `interact` radii | new `street-prop` fallback; `bench` for the bench; `fence` for fences |
| `fence-north`, `fence-south` | `street-objects.glb` node `Object_12/14` (CC-BY-4.0, Valve origin) | replace with Poly Haven-style procedural fence (already has `fence` fallback) or remove — `boundary` tag not used by ACTIONS | `model: null` or a clean CC0 chain-link (not the 89k-tri Poly Haven one — keep procedural) | `fence` |
| `bench-plaza` | `bench.glb` 96k tris (CC-BY) | `street/painted-wooden-bench.glb` (CC0, 630 tris) | swap `model`; keep id, tags `bench`/`rest`, label; collider r≈0.6–0.8 | `bench` |
| `post-office-1` | procedural only, uncommitted | keep; optional procedural sign + envelope canvas texture in the fallback builder | already in manifest | `post-office` (exists) |
| `neon-lamp-1…20` | 6 lit with PointLight + 14 dim procedural | keep procedural; **share geometry/materials**, instance; add 2 Poly Haven `street_lamp_01` at the intersection; max 2–3 real lights | 2 new lamp props (or swap 2 corner lamps) | improve `neon-lamp` / `neon-lamp-dim` |
| `neon-sign-1…8`, `plaza-sign-1…4` | 3-box procedural | procedural canvas-texture signs from one fictional-glyph atlas; emissive material + glow billboards | no asset change | improve `neon-sign` |
| `plaza-tree-1…4`, `tree-1…2`, `bush-1` | sphere-tree, sphere bush + berries | keep procedural; nicer low-poly crown + trunk, shared geometry, emissive-tip option for "neon tree"; keep `berry-bush` tag + `harvest` on `bush-1` | keep tags/labels | improve `tree`, `bush` |
| `puddle-1` | flat blue disc | procedural wet decal plane with low-roughness/env-map material (and 2–3 more puddles as decor) | keep tag `puddle` | improve `puddle` |
| `rock-1/2`, `window-1`, `path-1`, `road-lines`, `crosswalk-1…4` | procedural primitives | improve procedural: merge road-lines 20 boxes → 1 geometry; crosswalk 1 merged mesh; window becomes lit façade patch; sidewalk slab with curb edge | `model: null` | merge/instance in `world-build.js` |
| `cyberpunk/scenes/alley-scene.glb` | unused 12.74 MB | remove from repo (or keep out of `assets/` until an interior pass); credit line only if kept | — | — |
| `cyberpunk/buildings/tower/high-rise-1.glb` etc. | unverified | remove from `assets/world` once replaced; owner keeps originals outside the repo | — | — |

### 5.2 New fallback builders (keep in both registries + skill + tests)

| Fallback | Shape | Used by |
| --- | --- | --- |
| `shop` | 3.2 × 3.0 × 3.4 m dark box, awning slab, emissive window strip + sign strip | all shop props |
| `tower` | 6 × 10 × 5 m slab, emissive window grid (one material) | tower props |
| `street-prop` | 0.8 × 1.0 × 0.7 m utility/bin silhouette with one accent strip | Poly Haven street clutter props |
| `generic` (upgrade) | replace 0.6 m cube with a 1.4 × 1.6 × 1.0 m dark mechanical block | last-resort fallback only |
| `internet-cafe`, `restaurant`, `bench`, `tree`, `bush`, `puddle`, `neon-lamp`, `neon-lamp-dim`, `neon-sign`, `fence`, `post-office` | share geometries/materials per kind; keep feet at y=0; softer PBR colours that match §2 | existing props |

### 5.3 Creature gaps

| Issue | Plan | Fallback |
| --- | --- | --- |
| No Idle clip (`Walking` at timeScale 0.12), Rest = paused frame, Eat/Drink/Forage reuse nothing | Add a small pose layer in `src/world.js` `createModelFigure`: after `mixer.update(dt)`, apply additive bone offsets (hips/spine/head/arm bones by `mixamorig:` name) for idle breathing/sway, rest (still + settle −0.06 y, head bow), eat/forage/drink (forward bow + arm raise), then reset offsets when the action changes. Keep `Skill_01` for dance and Walking/Running for travel. | Placeholder kiwi for the first load; `?body=blob` works with no clips |
| 75,428 tris, 3 × 2048² textures (3.54 MiB) | Keep (one skinned mesh is acceptable); optional dev-only optimisation to 1024² textures when `gltf-transform` is available | unchanged |
| Licence unconfirmed (`hollow-walker`, `donkey`) | Q1/Q3: keep with written confirmation and add `assets/creature/README.md` credits; otherwise replace with a Quaternius CC0 base character + Universal Animation Library GLB (verified CC0 pages, §4.2) and update `CREATURE.model` + clip map | Keep `?body=blob`/`kiwi` procedural figures as instant fallback |

### 5.4 Model-performance rules (apply during Phase 1/2)

- Draw-call budget: total ≤ **180** (from ~322). Merge/instance procedural
  geometry: one shared material per kind, `InstancedMesh` for lamps, signs,
  crosswalk stripes and blob shadows, merged geometry for road-lines/curbs.
- Triangle budget: total ≤ **330k** (from ~554k), including creature 75k.
  Per prop: normal ≤ 20k tris, hero ≤ 40k (and only for 1–2 landmarks),
  static props have no lights/cameras/clips.
- Texture budget: ≤ 80 MB estimated GPU memory; 1k max for new props;
  packed `.glb` total ≤ 60 MB.
- Strip `KHR_materials_transmission` / specular / ior in the packer (replace
  with alpha-blended or opaque emissive glass) to remove the extra scene pass.
  Verify on a copy before committing; keep the source untouched.
- Lazy load: fallback visible first; `.glb` cached per URL; failures keep the
  matching fallback and `console.warn` once. Pre-load hero buildings before
  clutter. Frustum culling stays on.

---

## 6. Graphics plan with performance cost

Every cost below is an **estimate until measured** on the target box with
`?debug=1`; record before/after numbers in `PLAN.md` (the existing baseline is
144 fps / 6.9 ms / ~322 draw calls / ~554k tris at 1080p in overview).

| # | Change | Where | Look gain | Cost / budget | Gate |
| --- | --- | --- | --- | --- | --- |
| 1 | `ACESFilmicToneMapping`, exposure ≈ 1.05 | `src/world.js` renderer | neon stops clipping, highlights roll off | ~0; no extra pass | Phase 1 |
| 2 | Night HDRI (`shanghai_bund` 1k, 1.64 MB) → `PMREMGenerator` → `scene.environment` + sky tint; three r170 `RGBELoader` vendored | `src/world.js` | reflections on wet ground/metal, ambient coherence | +1.64 MB; one-time PMREM ≈ 30–80 ms; PBR env sampling est. +0.3–1 ms on UHD 630 | Phase 1; measure |
| 3 | Sky dome + retuned fog (replace flat `scene.background` + `Fog`); 6–8 clock keyframes incl. overcast day | `src/world.js` | depth, softer horizon, day/night character | 1 draw call, ~500 tris, no textures | Phase 1 |
| 4 | Textured PBR ground (`asphalt_02`, `concrete_floor_worn_001` 1k; wet roughness 0.35–0.55) + curbs | `src/world-build.js` | the single biggest "finished" jump: damp streets, real blocks | ~2.65 MB files, ~25–35 MB GPU with mips; same 5 ground draws; +0–0.5 ms | Phase 1 |
| 5 | Puddle decals (merged/instanced wet planes) | `world-build.js` | neon streaks on the street | 1–2 draws; transparent overdraw est. +0.2–0.4 ms | Phase 1 |
| 6 | Lights: 6 `PointLight`s → 2 (or 0) + emissive neon + 1 instanced additive glow billboard batch | `world-build.js` | cleaner neon glow, cheaper fragments | saves est. 1–3 ms on UHD 630; +1 draw | Phase 1 |
| 7 | Blob shadow decals (1 instanced mesh, soft radial canvas alpha) under creature + key props | `world-build.js`, `world.js` | objects stop floating | 1 draw, ~80 quads; est. +0.2 ms | Phase 1; no shadow maps (§2) |
| 8 | Draw-call/tri pass: shared fallback geometry + instancing; merge road-lines (20→1) & crosswalks; 20 labels → 6–8; swap bench (96k→630) in Phase 1; replace towers/market in Phase 2 | `world-build.js`, `world.json`, assets | tidy, less clutter | target **≤ 220 draws / ≤ 470k tris after Phase 1**, **≤ 180 draws / ≤ 330k tris after Phase 2**; est. saves 2–4 ms + startup time | Phase 1–2; measure |
| 9 | Strip transmission from kept shop/tower GLBs; texture 1k caps; dedupe images | `scripts/pack-glb.mjs` | removes a full extra scene pass | biggest unknown before measurement; est. 1–4 ms saved on UHD 630 | Phase 2 (or Phase 1 if files are kept) |
| 10 | Boundary ring (instanced barrier/kerb + darker outer apron ±48→±60 m) + skyline window bands | `world-build.js` | hides the invisible wall / flat 600 m floor; closes the skyline | 1–2 draws (instanced); shared material | Phase 1 |
| 11 | Optional bloom: vendor `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `ShaderPass`, `OutputPass` + shaders from three r170 (matching `vendor/three/three.module.js`, r170) | `vendor/three/addons/postprocessing/` | halo around neon | est. +1.5–4 ms at 1080p UHD 630; ~60 KB vendored; default off (`?bloom=1`), auto-off if fps < 55 | **Phase 3, owner decision Q4** — `PLAN-WORLD.md` §2 says no post-processing stack |
| 12 | Optional directional shadow map (1024; creature + hero casters) | `src/world.js` | real cast shadows | est. +2–5 ms; extra caster pass | **Phase 3, owner decision Q4** — §2 says no real-time shadows in v1 |
| 13 | Drizzle particles / steam vents (1 `Points` draw) | `world-build.js` | atmosphere | est. +0.2 ms, 1 draw | Phase 3, optional |
| 14 | Adaptive DPR (1.5 → 1.0 if frame > 20 ms for 60 frames) | `src/world.js` | keeps 60 fps on the floor | 0; smooths spikes | Phase 3, optional |

Performance gates: 60 fps at 1080p on i5-8400 / UHD 630 is the floor (record
fps, frame ms, draw calls, triangles at day and at night in `?overview` and
from spawn). Budget target after Phase 2: ≤ 180 draw calls, ≤ 330k tris, world
`.glb` ≤ 60 MB, ≤ 10 ms frames on the target box.

---

## 7. Phased workstreams

### Phase 0 — Licence triage, credits, source of truth, tooling (no visual change)

**Goal:** every asset is accounted for, the manifest has one source, the
packer exists, and a fresh baseline is recorded.

**Files owned:** `assets/world/CREDITS.md` (new), `scripts/pack-glb.mjs` (new),
`test/pack-glb.test.js` (new, pure functions), `scripts/make-cyberpunk-world.mjs`
(delete), `world/world.json` (fold in uncommitted `post-office-1`; cafe/restaurant
fallback names), `src/world-build.js` + `src/world-manifest.js` (only fallback
names already staged), `PLAN.md`, `TODO.md`, `README.md` (credit/source-of-truth
lines), `.opencode/skills/world-manifest/SKILL.md` (generator note).

**Steps:**

1. Commit/fold the staged `post-office-1` work as the first change.
2. Write `assets/world/CREDITS.md` from §1.4 and §4.5: every file is either
   **Verified** (with licence line) or **Pending owner confirmation** (not for
   redistribution). Add the CC-BY lines for `metro-cafe`, `bench`,
   `alley-scene`, `street-objects` (flagged).
3. Delete `scripts/make-cyberpunk-world.mjs`; state in `README.md` that
   `world/world.json` is the single authored source (`?edit=1` is the editor).
4. Add `scripts/pack-glb.mjs` (Node stdlib ESM, no deps): inputs `.gltf` +
   external buffers/images in a folder → single `.glb` with merged BIN chunk
   (rebase **all** bufferViews when buffers merge — the naive single-buffer
   shortcut is not enough for multi-buffer kits), embedded images, optional
   `--texture-max 1024` (requires no npm; skip if no encoder available),
   `--strip-extension KHR_materials_transmission,…`, prints bytes, bounds,
   triangles. Export pure helpers so `test/pack-glb.test.js` can round-trip a
   generated 1-triangle GLB. `scripts/inspect-glb.mjs` stays the read-only
   inspector.
5. Quick manifest fix: `internet-cafe-1.fallback = "internet-cafe"`,
   `restaurant-1.fallback = "restaurant"`; add `shop`, `tower`, `street-prop`
   fallback names in `world-manifest.js` + builders in `world-build.js` +
   `LABEL_HEIGHT` + the skill doc + manifest test (builders can ship in Phase 1
   if split; names must land together).
6. Record fresh baseline with Node available: `npm test`, `npm run smoke`,
   `?debug=1` at 1080p in `?overview` and from spawn, day (08:00) and night
   (Admin → time or `POST /api/admin/action {"action":"time","minutes":1380}`),
   and `?watch=1`. Append to `PLAN.md`.

**Acceptance:** `npm test` and `npm run smoke` green (needs Node on PATH);
`CREDITS.md` lists all 14 GLBs + every referenced texture with a status; a
KayKit bench or a generated test glTF packs to a valid `.glb` that
`inspect-glb.mjs` reads; `validateConfig` still passes; baseline recorded.

**Rollback:** revert the commit; generator is recoverable from git; assets not
yet removed.

### Phase 1 — First visible jump (licence-safe look, atmosphere, safe assets)

**Goal:** the district reads as a wet neon city without touching the
licence-risk GLBs, and the worst draw-call/tri offenders among the safe props
are gone.

**Files owned:** `src/world.js` (renderer, env/sky/fog/clock, lights, blob
shadows, `createModelFigure` pose layer is Phase 2), `src/world-build.js`
(textured ground, curbs, puddles, merged/instanced fallbacks, glow billboards,
label tuning, boundary ring, improved procedural builders), `index.html`
(importmap entries only if `RGBELoader` is added under `vendor/three/addons/loaders/`),
`vendor/three/addons/loaders/RGBELoader.js` (three r170), `assets/world/textures/*`,
`assets/world/sky/*`, `assets/world/street/*.glb`, `assets/world/CREDITS.md`,
`world/world.json` (bench swap, 4–5 new street props, 2 hero lamps),
`test/world-manifest.test.js`, `PLAN.md`, `README.md` (look notes).

**Steps:**

1. Download the 9 Phase 1 items (§4.4) to scratch; pack Poly Haven `.gltf`
   packages with `scripts/pack-glb.mjs`; inspect with `scripts/inspect-glb.mjs`
   (reject anything > 40k tris or missing textures); add CREDITS lines.
2. Swap `bench-plaza` to `street/painted-wooden-bench.glb` (fallback `bench`,
   collider r≈0.7); add the Poly Haven street props (fallback `street-prop`)
   and 2 `street-lamp-01` hero lamps; do not remove existing props yet.
3. Renderer/atmosphere: tone mapping, `RGBELoader` + PMREM env, sky dome +
   clock-key retune, fog, ground texture sets + wet roughness, curb strips,
   puddle decals, glow billboards, lights 6 → 2, blob shadows, boundary ring.
4. Procedural cleanup: shared/merged geometry for road lines, crosswalks,
   lamps, signs, benches, trees; labels 20 → 6–8; upgrade `generic`, `bench`,
   `tree`, `bush`, `puddle`, `neon-lamp`, `neon-sign`, `post-office`.
5. Verify each step with `npm test`, a server start and `?debug=1`; keep the
   pre/post numbers.

**Acceptance:**

- `npm test`, `npm run smoke` green.
- `?debug=1` at 1080p: fps ≥ 60 (target ≥ 100), draw calls ≤ 220 (record
  exact, from ~322), tris ≤ 470k (from ~554k; the bench swap alone removes
  ~95k, the licence-risk buildings are still present until Phase 2), frame
  ms ≤ 10.
- Visual: `?overview` shows textured wet ground, curbs, lit skyline, readable
  boundary; `?watch=1` and spawn view show reflections + neon glow + blob
  grounding; day and night both read (§2.1); labels ≤ 8 and readable; `L`
  toggles; no console errors.
- Missing-asset test: rename one new `.glb` → matching fallback (not a grey
  cube) renders, one `console.warn`, no crash; missing ground texture →
  flat colour fallback, no crash.
- Editor: `?edit=1` place → save → reload works; `/api/world` validates;
  `offeringSpot` still places (smoke).
- Rollback: visual constants are local; reverting the commit restores the old
  look; assets are additive.

### Phase 2 — Licence-safe city and creature (needs Q1–Q3; defaults let it start)

**Goal:** remove every unverified/overweight asset from the shipped district;
fix colliders; hit the draw-call/tri budgets.

**Files owned:** `assets/world/{hero,shops,buildings,street}/*`,
`assets/creature/*`, `assets/world/CREDITS.md`, `world/world.json`,
`src/world.js` (`createModelFigure` pose layer, `FIGURES` if creature
changes), `src/world-build.js` (new fallback builders, collider/placement),
`src/world-manifest.js` + `src/physics.js` + `src/editor.js` (only if box
colliders are approved — Q7), tests, `README.md`, `PLAN.md`, `TODO.md`.

**Steps (default path):**

1. Apply Q1 answers: keep any files the owner confirms in writing (add credit
   lines, e.g. metro-cafe stays); everything else is replaced/removed.
2. Download **Quaternius Downtown City MegaKit** (itch, browser, CC0) to
   scratch; preview 5–8 building/street pieces in `asset-preview.html`
   (`?asset=` only reads `assets/world`, so copy candidates there temporarily
   in a worktree and do not commit them). If the preview fits §2.1, pick 6–7
   shop modules, 2 tower modules, 1 night-market building; pack them with
   `scripts/pack-glb.mjs` (re-centre/ground, strip transmission, 1k
   textures). If it clashes with `metro-cafe`, use the fallback: build 3–4
   textured modular facades in code from Poly Haven/ambientCG 1k PBR textures
   + procedural emissive windows/signs.
3. Replace `chinese-market.glb` (`restaurant-1`), 17 shop clones
   (`shop-01…12`, keeping ids stable where tests don't depend on them), 3
   towers, the 13 `street-*` props and 2 fences with the new assets /
   procedural + Poly Haven props; keep every protected tag, affordance, place
   and a fallback on each prop; set colliders to footprint; remove
   `assets/world/cyberpunk` unverified files and `alley-scene.glb`; update
   `CREDITS.md` (moved to "Removed / replaced").
4. Creature: if `hollow-walker` is confirmed, add the procedural idle/rest/eat
   pose layer (§5.3) and test all five actions + transitions; if not, swap
   `CREATURE.model` to the Quaternius CC0 base character + UAL clips (pack to
   GLB, map clip names in `clips`, update README/credits) and drop `donkey`
   unless confirmed.
5. Colliders: retune circles to footprints (default); optional box collider
   (`{ kind: "box", w, d }`) with rotY-aware collision in `src/physics.js`,
   validation, editor inspector and 500-step random-walk tests only if Q7
   approves.
6. Re-check offering placement and smoke; run the manual checklist.

**Acceptance:** no unverified file referenced or committed; `CREDITS.md` line
for every asset; `npm test` + `npm run smoke` green; draw calls ≤ 180, tris
≤ 330k, fps ≥ 60 at 1080p; every GLB prop has a class-matching fallback;
creature idle is visibly idle (not slow-marching), rest is still, eat has a
gesture; `?body=blob` and alternates still work; missing-GLB fallback test
passes.

**Rollback:** one commit per asset group (bench/street props, shop modules,
towers, market, creature); old files remain in git history until the phase is
accepted.

### Phase 3 — Polish (optional, after measurement and Q4)

- Bloom via vendored three r170 post-processing addons behind `?bloom=1` (only
  if Q4 approves changing `PLAN-WORLD.md` §2); auto-disable under 55 fps.
- Optional 1024 directional shadow map (Q4) or keep blob shadows.
- Drizzle/steam particles, light cones, window flicker, more fictional signs,
  skyline window texture, denser puddles.
- LOD/culling/adaptive DPR; optional creature decimation + 1024² textures if
  `gltf-transform` is available; texture streaming not needed at this scale.

**Acceptance:** measured no regression below 60 fps; before/after numbers in
`PLAN.md`; docs updated.

---

## 8. Risks and owner questions

### 8.1 Owner decisions (defaults allow Phase 0–1 to proceed)

| # | Question | Default if no answer | Needed by |
| --- | --- | --- | --- |
| Q1 | Do you have written redistribution rights for the supplied files: `chinese-market.glb` (GLB says **SKETCHFAB Standard**, nodes `element3ds_*`), `shops/shop-1..5.glb` + `tower/high-rise-1.glb` (`katznboyz`, `TexturesCom_*` textures, no licence), `props/street-objects.glb` ("Credits: Valve"), `hollow-walker.glb` / `donkey.glb` (no metadata)? Can you share receipts/links? | Treat as **not redistributable**; replace before publishing; keep them out of new commits | Phase 2 (Phase 0 only flags) |
| Q2 | If the city mass is replaced, which direction: (a) Quaternius **Downtown City MegaKit** CC0 subset (fast, coherent, more stylized), (b) code-built textured modular facades using Poly Haven/ambientCG textures (semi-realistic, matches `metro-cafe`), (c) you buy a paid pack (e.g. Synty)? | (a) first; if the preview clashes with `metro-cafe`, fall back to (b) | Phase 2 step 2 |
| Q3 | Creature: keep the Hollow Walker (if Q1 confirms) with a procedural idle/rest/eat pose layer, or replace with a CC0 rigged humanoid (Quaternius Universal Base Characters + Universal Animation Library)? | Keep with confirmation; otherwise replace | Phase 2 step 4 |
| Q4 | `PLAN-WORLD.md` §2 bans a post-processing stack and real-time shadows in v1. Approve an exception for optional bloom (`?bloom=1`) and/or a single 1024 shadow map after measurement? | **No change** — stay with tone mapping, env map, emissive + glow billboards, blob shadows | Phase 3 |
| Q5 | `node`/`npm` are not on PATH here. Restore Node 18+ so tests, smoke, the server and `?debug=1` can run? | Owner/agent restores Node before Phase 0's verification step; no test claims until then | Phase 0 acceptance |
| Q6 | Some packs (Quaternius via itch.io, Kenney) need a browser click; Sketchfab downloads need a login. OK to drive the in-app browser / ask you to click, or prefer direct-download sources only? | Direct-download first (Poly Haven, ambientCG, GitHub, Poly Pizza); browser only for the Quaternius pack; no purchases | Phase 2 |
| Q7 | Add a real `box` collider (`{kind:"box", w, d}`, rotY-aware) to manifest + physics + editor, or stay with tuned circles? | Tuned circles in Phase 2; box collider as a separate approved change with its own tests | Phase 2 step 5 |

### 8.2 Risks and mitigations

| Risk | Why it bites | Mitigation |
| --- | --- | --- |
| Licence mistake ships in a public repo | GLB metadata already shows Sketchfab Standard + Valve-derived + TexturesCom assets | CREDITS.md status per file; remove unverified files from `assets/` in Phase 2; verify every new asset's page + GLB extras before commit |
| Kit style clashes with `metro-cafe` | Quaternius/Kenney/KayKit are more stylized than the photo-textured CC-BY cafe | Preview 5–8 pieces before committing; fallback (b) code-built textured facades; last resort drop the cafe too and go full CC0 stylized |
| Poly Haven models blow the budget | `modular_chainlink_fence` 89k tris, apartment facade 270k, plant 176k | Only the measured low-poly list in §4.1; packer/inspector gate (> 40k tris hero or > 20k normal rejected unless recorded) |
| Texture memory grows | Each 1k prop package is 1.2–7 MB; 10+ props add up | 1k cap, 1024² hero max 2–3 assets, budget ≤ 80 MB, measure GPU memory |
| Transmission pass / lights hide cost | Recorded 144 fps is from overview; per-fragment cost on UHD 630 is the real floor | Strip transmission in packer; 6 → 2 point lights; measure day/night at 1080p before/after each step |
| Packer corrupts multi-buffer glTFs | Quaternius/KayKit kits can have several buffers; bufferView offsets break silently | Unit test with 2 buffers; validate each packed GLB with `inspect-glb.mjs` and `asset-preview.html` before writing the manifest |
| Layout cleanup starves offerings | `offeringSpot` anchors on props 8–20 m from the body | Keep 45–65 props spread across blocks; run `npm run smoke` after every prop removal |
| Source-of-truth drifts again | A second generator or hand edits outside the editor cause drift | Delete the generator; world.json + editor + startup validation are the only path |
| Stale docs | Look changes invalidate README/TODO/PLAN | Update them in the same commit as the phase; credits in every asset commit |

---

## 9. Verification checklist

Commands (require Node 18+ on PATH — not available in this audit):

```powershell
npm test
npm run smoke
node scripts/inspect-glb.mjs assets/world/street/painted-wooden-bench.glb
node --test test/world-manifest.test.js test/physics.test.js test/editor.test.js
```

Automated gates:

- [ ] `npm test` green after every phase.
- [ ] `npm run smoke` green after manifest/offering/prop changes.
- [ ] `validateWorld` + `validateConfig(world)` pass at startup; editor invalid
      save is rejected and `world.json` is byte-identical.
- [ ] Every `model` in `world.json` exists on disk, ends in `.glb`, and has a
      `CREDITS.md` line (Verified) — add a test or `scripts/check-assets.mjs`.
- [ ] Every GLB-backed prop has a non-`generic` fallback (cafe/restaurant/
      shops/towers/street props).
- [ ] `offeringSpot` still finds free ground after layout changes (smoke).
- [ ] Packer round-trip test (multi-buffer + images) green.

Manual visual checklist (record results and numbers in `PLAN.md`):

- [ ] `npm start`, open `http://localhost:8080` — no console errors, no failed
      requests.
- [ ] Spawn view (day 08:00 and night 23:00 via Admin → time): wet ground
      reflections, neon glow, blob shadows, readable boundary and skyline,
      ≤ 8 labels.
- [ ] `?overview`: ground textures/curbs, blocks, landmark silhouettes,
      boundary ring, skyline, no flat 600 m floor visible.
- [ ] `?watch=1`: cafe, shop row and tower read in one frame; no overflow at
      900 px width.
- [ ] `?debug=1` at 1080p: record fps, frame ms, draw calls, triangles for day
      and night, overview and spawn; gates: fps ≥ 60 (target ≥ 100), draws
      ≤ 180 after Phase 2, tris ≤ 330k after Phase 2.
- [ ] Missing-model test: rename a new GLB → matching fallback shows, one
      warn, no crash; rename a ground texture → flat colour, no crash.
- [ ] `?edit=1`: move/rotate/save a prop, reload, it persists; bad tag or
      affordance refused with problems[].
- [ ] `?body=walker|blob|kiwi|humanoid` (and `donkey` only if credited) render;
      creature idle is not slow-marching; rest is still; eat has a gesture.
- [ ] `L` toggles labels; `?theme=dark` still fine.
- [ ] `npm run smoke` after prop changes; restart keeps state.
- [ ] No stray `node`/Python server process left after checks.

---

## 10. Implementation log (2026-12-22)

All phases ran in one pass. Owner answers applied: Q1 no written rights for the
supplied files (replace); Q2 default (Quaternius Downtown City MegaKit, fallback
to code-built facades); Q3 swap the creature; Q4 do what looks good if measured;
Q6 browser downloads allowed; Q7 tuned circles only.

Tools: Node was absent from PATH at first and was restored at
`C:\Program Files\nodejs` mid-session (the shell's inherited PATH needed a
refresh; `npm.cmd` was used because PowerShell script execution is disabled).

### Shipped

- **Phase 0.** `assets/world/CREDITS.md`; `scripts/pack-glb.mjs` + 3 tests
  (multi-buffer rebase, external image embed, data-URI buffer, extension
  strip); retired `scripts/make-cyberpunk-world.mjs`; fallbacks `shop`, `tower`,
  `street-prop` added to both registries and tests; cafe/restaurant fallbacks
  fixed; `box.glb` removed; docs updated.
- **Phase 1.** Poly Haven `asphalt_02` + `concrete_floor_worn_001` 1k maps,
  `shanghai_bund` 1k HDR, `painted_wooden_bench` (630 tris), `utility_box_02`,
  `barrel_stove`, `old_tyre`, `trashbag` packed to GLB and credited; RGBELoader
  r170 vendored; ACES tone mapping, gradient sky dome, clock-keyed sky/fog/sun/
  hemi/env/glow, HDRI→PMREM environment, textured PBR ground with UVs, curbs,
  boundary ring, wet puddles, additive glow Points cloud, blob shadows, two
  point lights (rest of the neon is emissive + glow cloud), merged fallbacks,
  instanced `neon-lamp`, `neon-lamp-dim`, `neon-sign`, `tree`, `crosswalk`,
  `puddle`, labels 20 → 8 (6 after Phase 2), `?overview` fog widened.
- **Phase 2.** Quaternius Downtown City MegaKit (Standard free pack, CC0,
  224 MB zip downloaded through the itch.io flow in the browser) → three
  buildings (18,344 / 25,612 / 45,122 tris; 10 / 8 / 9 materials after dedupe;
  3.3 / 3.9 / 5.0 MB with 1024 JPEG textures). Layout: 3 towers (large, medium,
  small), 1 restaurant block, 5 brick shops, 4 procedural kiosk shops, 1 cafe;
  13 Valve-derived street props, 17 shop clones, the market and both old
  creature GLBs removed; `hero/metro-cafe.glb` kept (CC-BY-4.0, credited).
  Static GLB primitives sharing a material are merged at load (`collapseStatic`);
  fake-interior window material maps become emissive at runtime. Quaternius
  Universal Base Characters + Universal Animation Library (CC0, 43 clips)
  replace the Hollow Walker; `CREATURE.model.clips` maps Idle_Loop, Walk_Loop,
  Jog_Fwd_Loop, Interact, Sitting_Idle_Loop, Dance_Loop; unknown `?body=` falls
  back to the walker; instanced fallback transforms/deletes are editor-aware.
  Final manifest: **78 props**, 8 places, 31 tags, zero collider overlaps,
  60/60 offering spots valid.
- **Phase 3.** Optional bloom: vendored three r170 `EffectComposer`,
  `RenderPass`, `ShaderPass`, `UnrealBloomPass`, `OutputPass`, `Pass`,
  `MaskPass`, `CopyShader`, `LuminosityHighPassShader`, `OutputShader`.
  Enabled only with `?bloom=1` (off by default to keep the draw-call budget);
  auto-disables after four half-second windows below 52 fps. Blob shadows stay
  the default; no real-time shadow map was added. `?bloom=1` measured +14 draw
  calls in the sampled street view (91 vs 77) at 144 fps / 6.9 ms on this
  machine.

### Measured (in-app browser, 1040×890 viewport, single tab, night)

| Check | Baseline (92 props, 2026-12-22 start) | Final (78 props) |
| --- | --- | --- |
| `node --test` | 122 pass | **126 pass**, 0 fail |
| `npm run smoke` | ok, 92 props | **ok, 78 props** |
| Overview `?debug=1` draws | 684 | **178** |
| Overview triangles | 734,458 | **280,229** |
| Overview fps / frame | 89 fps / 11.3 ms | **144 fps / 6.9 ms** |
| Close-up street view | 144 fps / 6.9 ms, 69–166 calls, 417–453k tris | 144 fps / 6.9 ms, 96–110 calls, ~135k tris |

Note: the docs' old recorded baseline (144 fps / 322 calls / 554k tris) was
from a different view; the audit's live overview baseline was 684 calls /
734,458 tris (first sample before hiding HUD/UI overlays).

### Deviations from the written phases

- **Phase 1 intermediate gate not met on draws/tris** (438 calls / 712k tris
  after Phase 1 visuals): the plan's ≤ 220 / ≤ 470k gate was written against the
  old 322-call baseline and cannot be reached while the 142-mesh market, 17
  shop clones and towers are still present. Per the owner's `all`, Phase 2 then
  removed them and the final gate (≤ 180 draws, ≤ 330k tris) passed at 178 /
  280,229.
- **Poly Haven `street_lamp_01` retired** in Phase 2: two instances cost 61k
  tris, so the hero lamps went back to the instanced procedural lamp plus two
  real point lights. Its credit line moved to "Removed / replaced".
- **Bloom is opt-in (`?bloom=1`), not default**, because the composer passes
  add ~14 draw calls and would push the base-view budget over 180; visual gain
  was clearly visible on neon signs/lamps in the A/B screenshot, so it stays
  available and approved by Q4.
- **Colliders stay circles** (Q7): retuned to each new building footprint; no
  `box` collider schema.
- **Creature:** the Quaternius free Standard base character is a generic
  muscular humanoid with no clothing options; the pose layer from §5.3 was not
  needed because the animation library supplies Idle/Walk/Run/Interact/Sit/
  Dance clips on the shared rig.
- **Not verified on the target machine:** all fps/frame numbers are from the
  in-app browser on this desktop, not the i5-8400 / UHD 630. `?edit=1` load is
  checked in the browser; a full save→reload round trip and the target-box
  manual checklist remain owed (see §9).
