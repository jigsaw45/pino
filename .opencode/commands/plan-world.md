---
description: Plan Wamdarius's world — organization, look, graphics, models, and self-sourced assets
---

# Task: plan Wamdarius's world — organization, look, graphics, models, and self-sourced assets

Owner's optional focus for this pass: $ARGUMENTS

You are producing a **plan**, not an implementation. Do not edit code,
`world/world.json`, assets, or tests in this pass. Deliverable: a new
`PLAN-WORLD-LOOK.md` in this repo, plus a short chat summary.

## Read first

- `AGENTS.md` — non-negotiables.
- `PLAN.md` — architecture, world section, "Next steps".
- `PLAN-WORLD.md` — §0 decisions, §2 non-goals, §4.1 manifest contract, §14
  implementation log, §16.
- `CYBERPUNK-ASSETS.md` — the art-direction request and what arrived.
- `README.md` — run, controls, world behavior.
- `world/world.json`, `scripts/make-cyberpunk-world.mjs`,
  `src/world-manifest.js`, `src/world-build.js`, `src/world.js` (lights, clock
  keys, creature figures), `src/editor.js`, `assets/world/README.md`,
  `assets/creature/README.md`.
- `.opencode/skills/world-manifest/SKILL.md`, `scripts/inspect-glb.mjs`.

If `node` or `npm` is not on PATH, say so and audit by reading files; do not
install anything.

## Step 1 — audit the current world honestly (numbers, not vibes)

- Layout: count areas/props, GLB-backed vs fallback-only, tags, places,
  colliders, spawn, unused assets (`cyberpunk/scenes/alley-scene.glb`), missing
  credits. Check whether `make-cyberpunk-world.mjs` still reproduces
  `world/world.json` (it looks out of sync — e.g. `post-office-1` exists only
  in world.json). Decide the single source of truth for layout.
- Models: for each `assets/world/**/*.glb` and `assets/creature/*.glb` record
  bytes, bounds, triangles, materials, textures, animation clip names (use the
  inspector if node works). Note licence gaps: supplied cyberpunk files have no
  per-file licence line; the creature README says "confirm redistribution
  terms".
- Rendering: renderer settings/DPR, lights, fog, background, tone mapping,
  day-clock keys, skyline, labels, fallback look, `?overview`/`?watch=1`/
  `?debug=1`; the recorded baseline (144 fps, 6.9 ms, ~322 draw calls, ~554k
  tris in overview at 1080p on the i5-8400/UHD 630) and what it does not tell
  you (draw-call hotspots, shader/texture cost).
- Weak points to verify and quantify: grey `generic` fallbacks for hero
  buildings/street props, repeated shop façades, flat ground, no
  wet/asphalt/emissive response, no decals, no shadow grounding, invisible
  world edge against the flat 600×600 floor, Hollow Walker missing
  Idle/Rest/Eat clips (idle/rest faked from Walking, dance = Skill_01), static
  donkey, 322 draw calls / 554k tris.

## Step 2 — produce the plan

### A. Organization

- A legible district on the existing 96×96 m footprint: zones, landmarks,
  circulation, sightlines from spawn and `?watch=1`, plazas/pockets, readable
  boundary treatment, offering spawn areas.
- Keep the simulation contract intact: every tag referenced by `ACTIONS` still
  exists on some prop, every prop has tags, affordances stay within
  `inspect|sit|look|reach` (unless a handler is planned), max 400 props, spawn
  clear of colliders, every prop keeps a procedural fallback. No action-list or
  brain changes required by layout.
- Asset tree and conventions under `assets/world/`: lowercase hyphenated names;
  categories (hero/shops/modular/street/props/vehicles/signs/backdrop/decals/
  textures); GLB vs procedural fallback vs instanced decor vs decal vs sky;
  `modelNode`/`normalize`/`scale`/`offsetY`; credits file (`manifest.csv` or
  `CREDITS.md` with filename, source URL, author, licence, dims, tris). Say how
  world.json and the generator stay in sync. De-duplicate/reuse the 92-prop
  sprawl (repeated shops, street objects, lamps, signs) and clean up naming and
  collider mismatches.
- Creature/body organization: Hollow Walker default; donkey/kiwi/humanoid/blob
  alternates; keep or replace, with licence status.

### B. Good graphics / look

- One recommended art direction (visual family, palette, night-neon mood,
  day/night behavior under the 1 real hour = 1 day clock). Say what you
  rejected and why. It must sit coherently with the supplied cyberpunk GLBs, or
  explicitly propose replacing them as a set.
- Concrete rendering plan: fog/sky (procedural gradient sky, HDRI, or none),
  lighting rig, tone mapping, material upgrades (roughness/metalness, emissive
  neon, wet asphalt, puddle reflections or cheap fake reflections), ground
  treatments, decals, signage, skyline, depth cues, blob shadows vs shadow
  maps, bloom/post-processing only if it fits the budget (any three.js addon
  must be vendored under `vendor/three/`; no CDN). Call out that
  `PLAN-WORLD.md` §2 currently lists "no post-processing stack" and "no
  real-time shadows in v1": if you propose changing either, mark it as an owner
  decision with measured cost.
- Visual verification: `?overview`, `?watch=1`, `?debug=1`, before/after
  fps/frame ms/draw calls/tris/texture memory, and the manual checklist in
  `PLAN-WORLD.md` §7.

### C. Good models

- Quality bar and pipeline: GLB/glTF 2.0, metres, +Y up, origin at base centre,
  applied transforms, PBR, embedded textures, ≤20k tris normal / ≤40k hero,
  textures ≤1024–2048, no lights/cameras, static props unanimated, no
  Draco/KTX2 unless decoders are vendored; inspect with
  `scripts/inspect-glb.mjs`; dev-only optimization tools allowed (e.g.
  `npx gltf-transform`), no runtime dependency, no Blender requirement.
- Gap list → concrete replacements: real GLBs for props/buildings currently on
  `generic`/procedural fallback; modular street/building kit; hero landmarks
  (cafe, night market, post office, towers); signs, neon, vehicles, stalls,
  planters, puddle, berry bush; ground materials and decals; backdrop. Every
  GLB keeps a matching procedural fallback.
- Creature: decide how Wamdarius gets real idle/walk/run/eat/rest/dance clips
  (source a rigged CC0 creature that fits, add clips, or keep Hollow Walker and
  fix poses in code) and state licensing for any replacement or retention.
- Model-performance plan: instancing/draw-call merge, texture budget, tri
  budget, LOD/culling/load order (lazy load, fallback visible until loaded),
  per-zone ceilings and measured targets.

### D. Find your own assets (do not ask the owner to supply files)

- Research freely downloadable, legally redistributable assets yourself. CC0
  strongly preferred; CC-BY only with attribution recorded; permissive licences
  that allow committing into this repo. No ripped game assets, no real brand
  logos/characters, no crypto art. Check each licence page; don't trust memory
  or search snippets.
- Leads to verify (not guarantees): Kenney, KayKit, Quaternius, Poly Haven (CC0
  textures/HDRIs), ambientCG (CC0 PBR textures), Khronos glTF-Sample-Assets,
  Poly Pizza, OpenGameArt (CC0 filter), Sketchfab (CC0 filter — check whether
  download is actually scriptable), GitHub-hosted CC0 glTF repos. Verify
  whether a direct download actually works from this machine; if a site needs
  a login or browser, say so and pick an alternative instead of planning a
  step that will fail.
- Shortlist table: asset/pack, exact URL, author, licence + evidence URL, role
  (what it replaces/adds), format and conversion needs (GLB preferred; OBJ/FBX
  need a free converter — confirm it exists without adding a runtime
  dependency), size/tris, verification done (URL fetched, or downloaded to a
  scratch folder outside the repo and inspected with `inspect-glb.mjs`).
  Prefer a few coherent packs over 20 unrelated files; do not mix art styles.
- Include a Phase 1 shopping list of 5–10 items that gives the first visible
  jump, with credit lines ready to paste and the manifest/fallback mapping for
  each. For gaps with no good free asset, say whether to improve the
  procedural fallback (code) or list it as "owner buys X" with why.
- Also say what to do about the already-supplied cyberpunk pack: keep with
  licence confirmation, or replace; don't leave licensing unstated.

## Constraints (hard)

- Server owns the simulation; browser renders only; no visitor avatar.
- No runtime npm dependencies, no build step, vendored three.js/addons only,
  no CDN at runtime, Node stdlib.
- `world/world.json` is authored data validated at startup; actions target
  tags/affordances; `data/` is runtime state and never hand-edited; the editor
  save path (`POST /api/admin/world`, validate → atomic write + `.bak` →
  hot-swap) must keep working.
- 60 fps at 1080p on i5-8400 / UHD 630 is the floor; no WebGPU.
- Do not break `npm test`, `npm run smoke`, the brain/offerings/judge/movement,
  or the creature's action targets. Keep docs true if the plan lands (README,
  PLAN, TODO, PLAN-WORLD, credits).

## Deliverable: `PLAN-WORLD-LOOK.md`

Sections:

1. Current-state audit (numbers + weak points)
2. Target look / art direction
3. World organization and source-of-truth flow
4. Asset-sourcing shortlist (verified table + credits format + Phase 1 list)
5. Models gap list → replacements → manifest/fallback changes
6. Graphics plan with performance cost per item
7. Phased workstreams (Phase 0–3), each with goal, files owned, steps,
   acceptance checks (commands, visual checks, budget numbers), rollback
8. Risks/open questions (only genuine owner decisions; give a default for each)
9. Verification checklist

Make it skimmable (tables/checklists), actionable by another agent without
more research, and grounded in real file paths. Then reply in chat with a
10-line summary: top recommendations and the biggest trade-off. Do not
implement.
