---
description: Execute PLAN-WORLD-LOOK.md — look, organization, models and self-sourced assets, phase by phase
---

Execute `PLAN-WORLD-LOOK.md` in this repo. Optional scope: $ARGUMENTS

## Scope

- Empty, `0`, or `1`: do Phase 0, then Phase 1 if Phase 0's gates are green.
- `2`: Phase 2 only. Before replacing licence-risk assets the answers to §8
  Q1–Q3 must be given in the arguments or already recorded by the owner;
  otherwise list the questions with their defaults and stop.
- `3`: Phase 3 only, and only the items Q4 approved (leave the rest off).
- `all`: Phase 0 → 1 → 2 → 3, pausing at each phase gate and at Q1–Q4.
- Anything else: treat it as the requested slice of the plan, but never
  exceed the rules below.

## First

1. Check tooling: `node --version` and `npm --version`. If either is not on
   PATH, say so and stop before editing; do not install a runtime, package or
   global tool.
2. Read `AGENTS.md`, the whole `PLAN-WORLD-LOOK.md`, `PLAN-WORLD.md` §0–§4.1
   and §7, `.opencode/skills/world-manifest/SKILL.md`, `assets/world/README.md`
   and `assets/creature/README.md`.
3. Run the baseline: `npm test`, `npm run smoke`, and note the current
   `?debug=1` numbers (fps, frame ms, draw calls, triangles at 1080p in
   `?overview` and from spawn, day and night). If the server or browser cannot
   be run, say so and do not claim a visual baseline.

## Rules (all phases)

- Planning is done; edit only what the selected phase owns. Match the existing
  style: 2 spaces, double quotes, semicolons, plain ESM, Node 18+, no build
  step.
- Hard constraints (`AGENTS.md`, `PLAN-WORLD.md` §0/§2, `PLAN-WORLD-LOOK.md`):
  the server owns the simulation and the browser only renders; no visitor
  avatar; no runtime npm dependencies; three.js and addons only vendored under
  `vendor/three/` at the same r170 revision; no CDN at runtime; no WebGPU;
  `world/world.json` is authored data validated at startup; `data/` is runtime
  state and never hand-edited; the editor save path (`POST /api/admin/world` →
  validate → atomic write + `.bak` → hot-swap) must keep working; 60 fps at
  1080p on the i5-8400 / UHD 630 is the floor. Do not change `PLAN-WORLD.md` §2
  (no post-processing stack, no real-time shadows) without an explicit owner
  answer to Q4.
- Simulation contract: keep every `ACTIONS` tag (`restaurant`, `berry-bush`,
  `puddle`), every code-searched tag (`bench`, `internet-cafe`, `post-office`),
  every `places` entry, the `inspect` / `look` affordances, every prop's
  procedural fallback, ≤ 400 props, spawn clear of colliders, and a prop
  scatter that keeps `offeringSpot()` working. Every new fallback name goes in
  `FALLBACK_NAMES` (`src/world-manifest.js`), `FALLBACK_BUILDERS` +
  `LABEL_HEIGHT` (`src/world-build.js`), the world-manifest skill doc and a
  manifest test.
- Assets: licence-verified only (CC0 preferred; CC-BY with a full credit
  line). Verify the source page and the GLB metadata; add every committed
  asset to `assets/world/CREDITS.md` in the same change. Prefer the verified
  direct-download list in `PLAN-WORLD-LOOK.md` §4.1 (Poly Haven, ambientCG,
  GitHub, Poly Pizza); never pull the heavy assets in §4.3. No unverified
  supplied files, ripped assets, real brands or paid packs; no purchases.
  Pack and inspect every new model with `scripts/pack-glb.mjs` /
  `scripts/inspect-glb.mjs`; refuse anything over the tri / texture budgets
  unless the exception is recorded in the credits.
- Keep the user's uncommitted work intact (e.g. `post-office-1`); fold it in
  rather than reverting it. Do not hand-edit `data/` or fake a check. Update
  `README.md`, `PLAN.md`, `TODO.md` and credits in the same change as the
  behavior they describe.
- Follow the selected phase's steps and acceptance gates in
  `PLAN-WORLD-LOOK.md` §7. If a gate fails, stop and report the failing check
  with `file:line`; do not paper over it or start the next phase.
- Do not commit unless `$ARGUMENTS` contains `commit`; if it does, commit per
  asset group as the plan says.

## Report

Reply with: phase(s) done; files changed; assets added/removed with licence
status; exact commands run and pass/fail counts; before/after fps, frame ms,
draw calls and triangles (or "not measured" and why); manual visual checks
still owed; any §8 questions that blocked or remain.
