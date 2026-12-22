# World and creature asset credits

Every committed asset lives here with its source, author, licence and status.
CC0 is preferred; CC-BY requires the credit line below. If in doubt, the asset
does not ship. See `PLAN-WORLD-LOOK.md` §4.5 for the line format.

## Verified and committed

```text
hero/metro-cafe.glb — "Metro Cafe" by tl0615, CC-BY-4.0 (https://creativecommons.org/licenses/by/4.0/), https://sketchfab.com/3d-models/metro-cafe-a0f67f183f1848a38afa87e35100a163, modified: recentred/grounded in-game (normalize), moved from cyberpunk/buildings/hero/, retrieved before 2026-12-22
buildings/brick-small.glb — "Building Small 1" from Downtown City MegaKit by Quaternius, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://quaternius.com/packs/downtowncitymegakit.html (Standard free pack, itch.io), modified: material dedupe, textures converted to 1024 JPEG, glTF→GLB packed, transmission/specular/ior stripped, retrieved 2026-12-22
buildings/brick-medium.glb — "Building Medium 2" from Downtown City MegaKit by Quaternius, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://quaternius.com/packs/downtowncitymegakit.html, modified: material dedupe, textures converted to 1024 JPEG, glTF→GLB packed, extensions stripped, retrieved 2026-12-22
buildings/brick-large.glb — "Building Large 2" from Downtown City MegaKit by Quaternius, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://quaternius.com/packs/downtowncitymegakit.html, modified: material dedupe, textures converted to 1024 JPEG, glTF→GLB packed, extensions stripped, retrieved 2026-12-22
textures/asphalt-02-diff-1k.jpg — "Asphalt 02" by Poly Haven, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://polyhaven.com/a/asphalt_02, retrieved 2026-12-22
textures/asphalt-02-nor-1k.jpg — "Asphalt 02" by Poly Haven, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://polyhaven.com/a/asphalt_02, retrieved 2026-12-22
textures/asphalt-02-arm-1k.jpg — "Asphalt 02" by Poly Haven, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://polyhaven.com/a/asphalt_02, retrieved 2026-12-22
textures/concrete-01-diff-1k.jpg — "Concrete Floor Worn 001" by Poly Haven, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://polyhaven.com/a/concrete_floor_worn_001, retrieved 2026-12-22
textures/concrete-01-nor-1k.jpg — "Concrete Floor Worn 001" by Poly Haven, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://polyhaven.com/a/concrete_floor_worn_001, retrieved 2026-12-22
textures/concrete-01-arm-1k.jpg — "Concrete Floor Worn 001" by Poly Haven, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://polyhaven.com/a/concrete_floor_worn_001, retrieved 2026-12-22
sky/shanghai-bund-1k.hdr — "Shanghai Bund" by Poly Haven, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://polyhaven.com/a/shanghai_bund, retrieved 2026-12-22
street/painted-wooden-bench.glb — "Painted Wooden Bench" by Poly Haven, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://polyhaven.com/a/painted_wooden_bench, modified: glTF→GLB packed, extensions stripped, retrieved 2026-12-22
street/utility-box-02.glb — "Utility Box 02" by Poly Haven, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://polyhaven.com/a/utility_box_02, modified: glTF→GLB packed, extensions stripped, retrieved 2026-12-22
street/barrel-stove.glb — "Barrel Stove" by Poly Haven, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://polyhaven.com/a/barrel_stove, modified: glTF→GLB packed, extensions stripped, retrieved 2026-12-22
street/old-tyre.glb — "Old Tyre" by Poly Haven, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://polyhaven.com/a/old_tyre, modified: glTF→GLB packed, extensions stripped, retrieved 2026-12-22
street/trashbag.glb — "Trashbag" by Poly Haven, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://polyhaven.com/a/trashbag, modified: glTF→GLB packed, extensions stripped, retrieved 2026-12-22
```

## Neon Rain district kit (bespoke, CC0)

The current district is built from these committed assets. All of them are
original work created for this project on 2026-12-22 and released CC0 1.0
(https://creativecommons.org/publicdomain/zero/1.0/); no paid or third-party
geometry/textures are used. Sources are the dev-only generator scripts, so
every asset can be regenerated:

```text
neon/*.glb — 41 models (arcade-hall, pachinko, karaoke-tower, capsule-hotel, cyber-cafe, noodle-bar, noodle-front, post-office, storefront-a/b/c, apartment-a/b, stair-house, skyline-a/b/c, lantern-spire, tram, lamp-post, stall-a/b/c, vending-a/b, dumpster, planter, tree-neon, rain-barrel, skiff, lantern-string, sign-noodle/arcade/pachinko/karaoke/hotel/cafe/24h/open/bar/market) authored procedurally in Blender 4.5 with embedded JPEG textures, built by scripts/blender/build_neon_kit.py, CC0 1.0, created 2026-12-22
textures/neon/brick-base.png, brick-normal.png, concrete-base.png, concrete-normal.png, metal-base.png, metal-normal.png, plaza-diff.png, plaza-nor.png, plaza-arm.png, deck-diff.png, deck-nor.png, deck-arm.png — tileable PBR ground/wall sets generated with Pillow by scripts/textures/make_textures.py, CC0 1.0, created 2026-12-22
vendor/three/addons/objects/Reflector.js — three.js r170 examples/jsm/objects/Reflector.js by the three.js authors, MIT License (https://github.com/mrdoob/three.js/blob/r170/LICENSE), retrieved 2026-12-22
```

Facade, billboard, vending and sign textures are generated in a temp work
directory by `scripts/textures/make_textures.py` and embedded inside the
`neon/*.glb` files; they are not separate committed files. The sign and
billboard copy is fictional (NOODLE, ARCADE, PACHINKO, KARAOKE, HOTEL, CAFE,
24H, OPEN, BAR, MARKET, RAMEN, TEA, SKEWERS, DREAM COLA, LUCKY CAT, RAIN TAXI).

Unused by `world/world.json` since the redesign (kept as archive, credits stay
valid): `hero/metro-cafe.glb` and `buildings/brick-small.glb`,
`buildings/brick-medium.glb`, `buildings/brick-large.glb`. The CC0 Poly Haven
ground textures (`textures/asphalt-02-*`, `concrete-01-*`), the HDRI
(`sky/shanghai-bund-1k.hdr`) and the `street/*.glb` props are still referenced
by the new district.

Creature assets live under `assets/creature/` and are credited in
`assets/creature/README.md`:

```text
quaternius-walker.glb — "Superhero Male FullBody" from Universal Base Characters by Quaternius, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://quaternius.com/packs/universalbasecharacters.html (Standard free pack, itch.io), modified: textures converted to 1024/512 JPEG, glTF→GLB packed, retrieved 2026-12-22
universal-animation-library.glb — "Universal Animation Library 1 (Standard, no root motion)" by Quaternius, CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/), https://quaternius.com/packs/universalanimationlibrary.html (Standard free pack, itch.io), unmodified copy of UAL1_Standard.glb, retrieved 2026-12-22
```

## Removed / replaced (owner confirmed no written redistribution rights; not committed)

```text
cyberpunk/buildings/hero/chinese-market.glb — embedded licence "SKETCHFAB Standard", author katydid — removed 2026-12-22, replaced by buildings/brick-small.glb
cyberpunk/buildings/shops/shop-1..5.glb — embedded copyright "katznboyz"; TexturesCom_Shops* textures — removed 2026-12-22, replaced by buildings/brick-*.glb + procedural shop kiosks
cyberpunk/buildings/tower/high-rise-1.glb — embedded copyright "katznboyz"; TexturesCom_HighRiseTowerblocks* textures — removed 2026-12-22, replaced by buildings/brick-*.glb
cyberpunk/props/street-objects.glb — CC-BY-4.0 (Leafia dev.) but "Credits: Valve" Source Engine ports — removed 2026-12-22, replaced by Poly Haven street props + procedural fallbacks
cyberpunk/scenes/alley-scene.glb — CC-BY-4.0 (jorge_peral), unused — removed 2026-12-22
cyberpunk/props/box.glb — Box, Khronos glTF Sample Assets, CC0 1.0 — unused test fixture, removed 2026-12-22
cyberpunk/props/bench.glb — "Bench" by YouniqueĪdeaStudio, CC-BY-4.0 — replaced 2026-12-22 by street/painted-wooden-bench.glb (630 tris vs 96,000)
street/street-lamp-01.glb — "Street Lamp 01" by Poly Haven, CC0 1.0 — removed 2026-12-22 to stay inside the triangle budget; hero lamps are procedural + two point lights again
../creature/hollow-walker.glb — owner-supplied Meshy model, no licence metadata — removed 2026-12-22, replaced by quaternius-walker.glb + universal-animation-library.glb
../creature/donkey.glb — owner-supplied, no licence metadata — removed 2026-12-22
```
