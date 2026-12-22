# Wamdarius — world + offerings build plan (M7 / M8)

Status: **proposed, decisions taken 2026-11-16**. This is the implementation
contract for M7 (walkable world) and M8 (offerings instead of talking).
`PLAN.md` describes what exists; `TODO.md` is the backlog; this file is what an
agent should read before touching code. The 2026-12-22 look/asset pass is
recorded in `PLAN-WORLD-LOOK.md` and summarized in §17 below; it replaced the
unverified supplied assets and added the approved rendering polish.

Read in this order: this file → `PLAN.md` → `TODO.md` §6–§8.

**Status 2026-11-16:** M7 and M8 are complete. Shipped: WS1 (manifest, physics,
fallbacks, vendored three), WS2 (talk removed), WS3 (server body, 10 Hz step,
motion SSE), WS4 (freecam, rendering, interpolation), WS5 (offerings, standing,
judge, crystals), WS6 (in-page editor), the day clock and WS7 (116 tests, a real
smoke script, admin guard, debug overlay, measured performance). A post-M8 mind
revamp replaced the factual store with three first-person sections, a daily log
and sleep consolidation (see §14). A needs/food/action pass and a public-viewing
trim followed; a free-wandering/discovery pass and a movable-window HUD followed;
the gap table is §16. Remaining work is M9's tool wrapper and
M10 (world growth), both specified below.

---

## 0. Decisions

These came from the owner on 2026-11-16 and are not open for re-litigation
unless the implementation proves them wrong. If one fails, stop and report
before changing it.

| Decision | Value |
| --- | --- |
| Target machine | Desktop: Intel Core i5-8400, 16 GB DDR4-2666, **no Raspberry Pi**. Plan for the integrated GPU (UHD 630) as the floor, not a discrete card. |
| Renderer | Three.js **WebGL**, vendored locally. No WebGPU. No build step. |
| Assets | `.glb` via `GLTFLoader`, Draco/KTX2 optional, **every prop has a procedural fallback**. First world ships procedural so Blender is not a blocker. |
| Visitor | **Drone / freecam. No avatar, no collision, no visitor entity.** WASD + mouse, Q/E for height, shift to boost. |
| Offerings v1 | **Text only**, httpOnly visitor cookie, standing from kept offerings only, server-placed. Pictures and vision are M9. |
| Talk | **Fully removed**: Talk UI, `POST /api/message`, the `say` field, the extra reply model call, and the message state. Narration (journal, verdicts, "right now") stays. |
| World scope | **One flat template area first**, in `world/world.json`. A second area must be addable as data only. |
| Money | The fake ledger stays. It never buys standing, attention or a verdict. |

Hard constraints for every workstream:

1. **No build step.** Plain ES modules, an `importmap`, `node server.js`.
2. **No new npm runtime dependencies.** Vendored three.js addons only. Tests
   use `node --test`.
3. **The server owns the world.** The browser renders and posts intents. A
   closed tab pauses nothing.
4. **The browser never fetches third-party pages or writes `data/`.**
5. **A bad asset, a bad manifest or a slow model must never blank the page or
   stop the loop.** Fallbacks are the default, not a nicety.

---

## 1. The demo this milestone must produce

1. Open `http://localhost:8080`. A soft, flat, bounded place renders. You fly
   the camera with WASD and look with the mouse.
2. Wamdarius walks to the bench, looks at the tree and rests, on his own, with a real
   body position on the server. Close the tab and he keeps walking.
3. You press **Leave an offering**, type one sentence. A crystal appears
   somewhere in the area and a golden marker points at it.
4. Wamdarius wanders. Within two minutes he comes within sense range, notices the
   crystal, walks to it and inspects it.
5. A verdict appears in your offering panel, in his voice: `kept` or
   `let go`. If kept, the crystal becomes permanent, your standing goes from
   "new face" to "someone he knows", and one memory fact is written.
6. Restart the server. Wamdarius's position, the kept crystal, the memory and your
   standing are all still there.
7. There is no Talk box anywhere. `POST /api/message` returns 404.
8. `npm test` is green and `node scripts/smoke.mjs` passes.

If any of 1–8 is false, M7/M8 is not done.

---

## 2. Non-goals

- No wager, token, wallet or real money. `readsHim` stays an empty lane.
- No accounts. A cookie is the identity.
- No picture offerings, no vision model, no upload pipeline (M9). The store has
  a `kind` field so it can grow without migration pain.
- No physics engine, no ragdolls, no climbing, no interiors.
- No visitor avatar and no multiplayer presence.
- No WebGPU, no post-processing stack, no real-time shadows in v1. **Owner
  exception, 2026-12-22:** optional bloom is allowed behind `?bloom=1` (off by
  default, auto-disables below 52 fps, vendored three r170 passes); blob shadows
  remain the default and there is still no real-time shadow map.
- No new creature body, persona rewrite or action-list rewrite. M7 adds one
  reserved `inspect` action and changes how targets resolve; it does not change
  what the creature wants.

---

## 3. Architecture

```
browser (renderer only)
  ├─ freecam controller
  ├─ world from /api/world (manifest) + procedural/GLB props
  ├─ interpolates body from `motion` frames
  └─ offering panel + world markers
        │ GET /api/world, /api/state, /api/offerings
        │ SSE /api/stream: state 1 Hz, motion ~10 Hz, offerings/journal/memory
        │ POST /api/offering, /api/admin/*
        ▼
node server (owns everything)
  ├─ server.js            routes, SSE, static files
  ├─ src/sim.js           1 Hz housekeeping + 10 Hz world step + think schedule
  ├─ src/world-manifest.js  validate + query world/world.json
  ├─ src/physics.js       shared movement/collision math (no DOM, no three)
  ├─ src/offerings.js     store, placement, perception, standing, caps
  ├─ src/judge.js         one small model call, separate from the brain
  ├─ src/brain.js         fake | Ollama decision, no `say` path
  └─ src/{economy,journal,memory,persist}.js  unchanged contracts
        ▼
  data/world.json        creature state: body, goal, current, emotions, ledger
  data/offerings.json    offerings
  data/visitors.json     cookie identity, kept count, daily count
  data/journal.json, memory.json, config.json
  world/world.json       authored manifest (committed, served by /api/world)
  assets/world/*.glb     authored or downloaded props (committed)
```

Why two loops: emotion drift, movement and offering proximity are smooth;
newsletters, locks, the journal window, memory sweeps, autosave and think
scheduling are timestamp-driven and do not care about 10 Hz. Keep them separate
so a busy world step cannot starve housekeeping and vice versa.

Why the body is on the server: the offering system needs to know where the
creature actually is. The current viewer-side `moveToward()` makes travel
cosmetic, so "he found it" would be a lie. This is the load-bearing change.

---

## 4. Contracts (normative)

Anything in this section is agreed between workstreams. Do not change a shape
without updating this file and telling the other agents.

### 4.1 `world/world.json`

```json
{
  "version": 1,
  "name": "the template",
  "spawn": { "x": 0, "z": 0 },
  "areas": [
    {
      "id": "template",
      "ground": "grass",
      "walk": [[-14, -14], [14, -14], [14, 14], [-14, 14]],
      "height": 0
    }
  ],
  "props": [
    {
      "id": "bench-1",
      "model": null,
      "fallback": "bench",
      "at": { "x": -2.35, "z": -1.45 },
      "rotY": 0,
      "scale": 1,
      "collider": { "kind": "circle", "r": 0.5 },
      "interact": { "radius": 1.1, "affordances": ["inspect", "sit"] },
      "tags": ["bench", "rest"],
      "label": "bench"
    }
  ]
}
```

Rules:

- Coordinates are metres, x/z on the ground plane, Y-up in three.js.
- **v2 additions (Neon Rain):** `validateWorld` now emits `version: 2` (v1
  manifests still validate; missing fields default). Areas may carry `level`
  (integer 0-9, default 0) and `height` (level ground plane, default 0); props
  may carry `level` and `anim` (e.g. `sway`, `tram`); the root may carry
  `portals: [{ id, at: {x,z}, r, level, to: {x, z, level}, label }]`. A prop
  must sit inside an area on its own level, portals must start and end on
  walkable areas at their levels, and `MAX_PROPS` is 2000. `targetFor` only
  considers props on the caller's level; `stepPortals` in `src/movement.js`
  teleports the body between levels with a 2.5 s cooldown. The browser reads
  prop ground height from the area at the prop's level (`propBaseY` in
  `src/world-build.js`).
- `walk` is a **convex** polygon, counter-clockwise, no holes. A concave area is
  split into convex areas that share an edge. Validation rejects non-convex.
- Every prop's `at` must be inside an area with a 0.3 m margin.
- Prop ids are unique and slug-like. `model` is either `null` or a relative path
  under `assets/world/` with no `..`.
- `fallback` must exist in `src/world-build.js`'s `FALLBACKS`.
- `affordances` are from the fixed set `inspect | sit | look | reach`. `inspect`
  is on every prop by default. `use` is deliberately absent until there is a
  handler for it. An affordance with no handler is a validation error.
  Affordances map to existing actions: `inspect → inspect`, `sit → rest`,
  `look → look`, `reach → reach`.
- `tags` are the vocabulary the brain sees. Adding a second bench with the same
  `["bench"]` tag needs no action change: the nearest one is used.
- At least one prop must carry each tag referenced by `ACTIONS` (after the
  conversion in §4.6), otherwise validation fails. The pseudo-targets `here`,
  `sky` and `ground` are exempt: they are resolved from the body, not a prop.

`GET /api/world` returns the validated manifest. The server reads it once at
start, and again on `POST /api/admin/world` (hot swap, see §4.5). The client
never imports the JSON directly.

### 4.2 Shared state additions

```js
state.body = { x, z, heading, speed };     // authoritative, persisted
state.goal = null | {
  kind: "tag" | "point" | "offering",
  id, x, z, gap, speed, action, target
};
state.phase = "idle" | "moving" | "acting" | "inspecting";
state.focusOffering = null | { id, at };   // noticed, not yet inspected
state.inspecting = null | { id, startedAt };
state.dynamicTargets = { inspect: [] };    // prop tags, refreshed by perception
```

`dynamicTargets` is transient: never persisted, and `hydrateState` resets it to
empty. It is how the offering module talks to the brain without importing it:
perception fills the list, `buildBrief` offers it, `validateDecision` accepts a
target from it, and `commit()` ignores the target when `state.focusOffering`
names the offering being inspected. Keep it a plain array of strings so the
brief stays tiny.

Removed from state and from `world.json` by migration: `messages`,
`lastUserMessageAt`, `lastPinoMessageAt`. `msg`/`say` anywhere in the decision
shape is removed.

`hydrateState()` must ignore unknown keys and fill the new ones, so an old save
loads without manual editing. A `savedAt`-era file is the test fixture.

### 4.3 Offering stores

`data/offerings.json`:

```json
{
  "version": 1,
  "offerings": [
    {
      "id": "o-9f2k1-7x",
      "kind": "word",
      "text": "I found a smooth stone by the river.",
      "imageId": "",
      "from": "v-3k9x2-a1",
      "at": 1763400000000,
      "x": 9.2,
      "z": -11.4,
      "state": "waiting",
      "verdict": "",
      "seenAt": 0,
      "keptAt": 0
    }
  ]
}
```

- `state`: `waiting → noticed → kept | let_go`. `let_go` keeps the record so the
  visitor can read the verdict; it is never rendered as a world prop.
- `text` is trimmed, ≤ 280 characters, HTML-escaped at render, never rendered
  as markup.
- `from` is the visitor id, never an IP.
- `verdict` is one short line in the creature's voice.

`data/visitors.json`:

```json
{
  "version": 1,
  "visitors": {
    "v-3k9x2-a1": {
      "id": "v-3k9x2-a1",
      "createdAt": 1763400000000,
      "lastAt": 1763400000000,
      "kept": 0,
      "offeredToday": 0,
      "day": "2026-11-16"
    }
  }
}
```

Tier is derived, never stored: `0` new face, `1` someone he knows, `3` familiar
face, `10` one of his own. Daily cap is derived from `kept`: 3, 4, 6, 8.

### 4.4 SSE frames

`GET /api/stream` keeps the existing `state`, `journal`, `memory` events and
adds:

```
event: motion
data: {"seq":412,"at":1763400000123,"body":{"x":3.4,"z":-1.2,"heading":2.1,"speed":1.15},
       "goal":{"x":3.0,"z":-1.7},"phase":"moving","action":"walk"}

event: offerings
data: {"mine":[...],"standing":{"kept":1,"tier":"someone he knows"},"caps":{"daily":4,"used":1},
       "world":[{"id":"o-…","x":9.2,"z":-11.4,"kind":"word","color":"#5b7cfa"}]}
```

- `motion` is emitted at the world rate **only when the body, goal or phase
  changed**. A resting creature costs no frames. Keep each frame under ~200
  bytes.
- `state` stays 1 Hz and includes `body`, `goal`, `phase`, offering counts and
  the manifest-driven action tags, but **not** the offering text, standing or
  the manifest.
- `offerings` is per-connection: use the request's cookie to decide `mine`. It is
  not a plain broadcast, because two visitors must never receive each other's
  `mine` array. Keep a `res → visitorId` map or compute the payload when the
  event is sent. `world` contains only geometry and colour for kept offerings.
- The full offering text for a visitor's own items comes from
  `GET /api/offerings` on first paint.

### 4.5 HTTP routes

New or changed:

| Route | Method | Body / query | Notes |
| --- | --- | --- | --- |
| `/api/world` | GET | — | validated manifest |
| `/api/offerings` | GET | — | own offerings + standing + caps + world markers; sets/reads the visitor cookie |
| `/api/offering` | POST | `{ text }` | creates one, enforces cap/length; returns the item and remaining |
| `/api/admin/offering` | POST | `{ id, decision:"remove" }` | moderation; loopback + token |
| `/api/admin/world` | POST | `{ world }` | validate, write atomically, hot-swap; 400 with `problems[]` |
| `/api/message` | — | — | **deleted** (404) |
| `/api/state` | GET | — | adds body/goal/phase/offerings to `snapshot` |

`/api/admin/*` is loopback-only from now on and requires `X-Pino-Token` when a
`data/admin-token` exists. The editor and moderation both need this; it is part
of M7, not a later chore.

### 4.6 Action catalog changes

- Add one reserved action:

  ```js
  inspect: {
    reserved: true,
    dynamic: true,        // targets come from the world manifest at runtime
    travel: true,
    energy: -0.01,
    effects: { boredom: -0.04, joy: 0.02 },
    urge: { boredom: 0.7, joy: 0.4 },
  }
  ```

- `ACTIONS` targets become **tag names**. `SPOTS` and `PLACES` are removed from
  `config.js`; positions come from the manifest.
- `validateConfig(world)` takes the manifest: every non-dynamic target must be a
  tag present on at least one prop. `sim.init()` calls it with the loaded world
  and refuses to start on a mismatch (loud failure, like today).
- `targetFor(world, tag, from)` returns the nearest prop with that tag. The brief
  offers tags, not coordinates. `inspect` offers the tags of props with the
  `inspect` affordance, deduplicated.
- Pseudo-targets resolve from the body, not from props: `here` is the current
  point, `sky` is a point in front of and above the creature (no travel), and
  `ground` is the nearest walkable point. `targetFor` returns
  `{ kind: "point", x, z }` for these so validation and travel share one path.
- Newsletter `{place}` slots draw from the manifest's place tags so a newsletter
  can never name a place that is not in the world.
- A trade-off to keep in mind: a tag shared by ten props makes `walk [tree]`
  pick the nearest, which is what we want. It also means the log no longer tells
  two benches apart. If that matters later, log `target#id`; do not add ids to
  the model's vocabulary yet.

### 4.7 Offerings state machine

```
POST /api/offering
   └─ waiting  ──(creature enters senseRadius)──▶ noticed
        noticed ──(creature within interactRadius)──▶ judging (transient)
        judging ──(judge returns kept)────────────▶ kept
        judging ──(judge returns let_go)──────────▶ let_go
        judging ──(judge errors)──────────────────▶ noticed (retry later, max 3)
```

Rules:

- Notification is server-side and continuous. The brief only *offers* the
  inspect action; the model still chooses. If it ignores a `noticed` offering
  for `CONFIG.offering.overrideAfterMs` (120 s) while in sense range, the sim
  commits an `inspect` decision with `source: "stimulus"` at the next think
  slot. That is the physical equivalent of a newsletter: the world intrudes.
- The judge is one call at a time, queued, with a 10 s timeout. A slow or
  missing judge never blocks the tick; the offering stays `noticed`.
- `kept` is the only transition that (a) increments `kept`, (b) writes a memory
  fact, (c) renders a permanent crystal. `let_go` writes a memory of having read
  it at lower strength, or nothing.
- The judge sees: persona, mood/emotions, the offering text, the visitor's
  standing tier, and the last two journal lines. It never sees a balance, a
  spend, a cap, an IP or another visitor.
- Fake-judge determinism is a test requirement: same offering + same standing
  = same verdict. Use a small hash of the id and text, not `Math.random()`.

---

## 5. Workstreams

Ownership is by file, not by idea. **Do not edit a file owned by another
workstream without asking the integrator.** New files are preferred over
edits to shared hot spots (`sim.js`, `viewer.js`, `index.html`).

### WS1 — Manifest, physics, build (foundation)

Owns: `world/world.json`, `src/world-manifest.js`, `src/physics.js`,
`src/world-build.js`, `assets/world/README.md`, `vendor/three/**`,
`index.html` (the `importmap` block only), `server.js` (MIME table only),
`test/world-manifest.test.js`, `test/physics.test.js`,
`test/fixtures/world-basic.json`.

Tasks:

0. Vendor `three.module.js`, `examples/jsm/loaders/GLTFLoader.js` and
   `DRACOLoader.js` (plus the decoder files if Draco is enabled) under
   `vendor/three/`, and point the `index.html` importmap at it:
   `"three": "/vendor/three/three.module.js"` and
   `"three/addons/": "/vendor/three/addons/"`. Add `.glb` and `.wasm` to
   `server.js`'s MIME table (a sanctioned, tiny edit; do not touch anything
   else in that file). Nothing else in the project should load three from a
   CDN after this.
1. Write `world/world.json` with one 32 × 32 m convex area, a spawn near the
   centre, and 8–13 procedural props (`bench`, `tree`, `rock`, `path`, `fence`,
   `plinth`, `bush`, `lamp`). Use the current yard positions where they make
   sense so M7 feels like the old place, not a regression, and put a few props
   near the edges so offerings have somewhere to be found.
2. `src/world-manifest.js`: `validateWorld(raw)`, `tagsOf(world)`,
   `targetFor(world, tag, from)`, `placesOf(world)`, `spawnPoint(world)`,
   `offeringSpot(world, fromPos, rng)`.
3. `src/physics.js`: pure functions with no DOM/three imports:
   `pointInArea`, `areaAt`, `clampToArea`, `circleOverlaps`, `resolveMove`,
   `distance`. `resolveMove` does axis-separated sliding against prop colliders
   and the area polygon, returns `{ x, z, blocked }`.
4. `src/world-build.js`: `buildFromManifest(scene, world, options)`. Builds the
   ground per area, props from `FALLBACKS` and optional GLB, labels, and returns
   `{ group, byId, dispose(), update(dt) }`. Also export `describeProps(world)`,
   a pure list of `{ id, fallback, model, at, rotY, scale, label }`, so tests
   and the editor can assert the scene contract without a DOM. GLTF loading is
   lazy and failure leaves the fallback visible. Loader code lives here, not in
   `viewer.js`.
5. `FALLBACKS`: box/cylinder/sphere compositions matching the old yard's visual
   language. `bench`, `tree`, `rock`, `path`, `fence`, `plinth`, `generic`.
6. Tests: duplicate id, prop outside area, non-convex polygon, unknown
   affordance, missing fallback, bad model path, a prop blocking spawn; movement
   reaches a point, stops at a collider, and never leaves the area.

Acceptance: `node --test test/world-manifest.test.js test/physics.test.js`
passes; `describeProps()` includes a prop added only in JSON; the manual scene
check shows it; deleting a prop's model still renders its fallback.

### WS2 — Remove talking

Owns: `index.html` (Talk panel only), `src/viewer.js` (chat render only),
`src/brain.js`, `src/state.js`, `src/sim.js` (only the message/`say` lines),
`server.js` (`/api/message` route), `README.md`, `PLAN.md` (talking section
only; WS7 does the final pass).

Tasks: everything in `TODO.md` §7.1, plus:

- Remove `replyFor`, the `messageNeedsReply` branch in `decide()`, and the extra
  Ollama reply request. Keep `summarize` and `distill` untouched.
- Remove `say` from the JSON schema line and from `validateDecision`'s return.
- Remove `MESSAGE_EFFECTS` and the conversation block in `buildBrief`.
- Remove the `.chat` CSS and `#chat-*` DOM. Do not remove the `.soft-card` or
  `.list` styles other panels use.
- Remove `messages` from `snapshot()` and from `state`.
- Migration: `hydrateState()` drops the keys; a fixture with them still loads.
- Update every doc mention of the Talk box / `/api/message` / `say`.
- Keep `replyQuickMs`? No: delete it. Keep `promptHistory`: yes, it sizes the
  recent-actions block.

Acceptance: no Talk UI; `POST /api/message` 404; the fake and Ollama paths both
still commit actions; an old `world.json` loads; `grep -ri "talk box\|\"say\"\|/api/message"` finds only this plan and TODO history; tests for the
migration pass.

Do this **before** WS3 and WS5 so they are not editing a moving target.

### WS3 — Server body, world tick, motion

Owns: `src/sim.js` (integration), `src/state.js` (body/goal/phase),
`src/movement.js` (server-side goal construction), `src/config.js` (world block),
`src/brain.js` (tag targets + dynamic inspect), `server.js` (SSE motion),
`test/world-movement.test.js`.

Depends on WS1 (physics + manifest) and WS2 (no message state).

Tasks:

1. Add `CONFIG.world = { hz: 10, walkSpeed: 1.15, exploreSpeed: 1.85,
   turnRate: 8, arriveEpsilon: 0.05 }`.
2. Split the loop: keep `tick()` at 1 Hz; add `worldStep()` at `CONFIG.world.hz`.
   `tickDrift(state, dt)` moves into `worldStep` with real seconds.
3. `commit()` resolves a travel target to a point via `targetFor()`, sets
   `state.goal`, `state.phase = "moving"`. `worldStep` moves the body with
   `resolveMove`, updates `heading`, sets `phase = "acting"` on arrival.
   `wasted` decisions do not travel.
4. Motion broadcast: `notify("motion")` only when a serializable motion key
   changed. Add the event to `server.js` and the client's EventSource.
5. `buildBrief`/`validateDecision`: offer each action's targets as tags, add
   `inspect [<tag>, …]` from `state.dynamicTargets.inspect` when non-empty, and
   reject an inspect target that is not in that list. This is the only
   `brain.js` change in M7.
6. Persist `body`, `goal`, `phase` in `world.json`; hydrate with clamps so a
   corrupt save cannot put him outside the area.
7. `?debug=1` payload: expose `phase`, goal, distance remaining in the state
   snapshot only. No new endpoint.
8. Tests: a walk from spawn to `bench` finishes in the expected number of
   steps; a goal inside a collider stops outside it; an interrupted goal
   (new decision) replaces cleanly; the body never leaves the polygon under 500
   random moves.

Acceptance: `state.body` moves on the server with no tab open; motion frames
appear only while moving; restart restores the position; the client still
animates the body once WS4 lands.

### WS4 — Freecam and the rendered template

Owns: `index.html` (view container + hint only), `src/viewer.js`,
`src/world.js`, `src/camera.js`, `src/ui-helpers.js` (optional).

Depends on WS1 and WS3.

Tasks:

1. Replace `createWorld`'s hardcoded `addYard()` with `buildFromManifest()`.
   Keep the `FIGURES` bodies and `applyPose` logic. Remove `moveToward`, the
   `SPOTS` lookup and the `goalMarker` movement. Keep facing: reimplement
   `faceSpot` as `facePoint` using the resolved goal point, so `look sky` and
   `call_out` still turn the head.
2. Body rendering: the client receives `body` and `motion` frames, keeps a small
   interpolation buffer (render ~100 ms behind the newest frame, clamp dt), and
   sets `figure.group.position` / `rotation.y` from it. Never integrate
   position locally.
3. Pose: `moving = body.speed > 0.05 && phase === "moving"`. `actionTime`
   resets on `current.at` and on arrival, so the rest/reach poses still play
   from the start.
4. `src/camera.js`: freecam with pointer lock (click to lock, Esc to release),
   WASD relative to yaw, Q/E vertical, shift ×3, wheel adjusts base speed,
   clamp inside the world bounds + 0.4 m above ground + a ceiling. A held key
   toggles "look at Wamdarius"; a short smooth lerp, not a snap.
5. Labels: render from manifest `label` (or tag), softer than the current dark
   sprite. Hide labels beyond a distance, and let `L` toggle all.
6. Lighting: hemisphere + one directional light, no shadow maps. A soft blob
   decal under the creature and props if it reads better. Target 60 fps on the
   i5-8400's integrated GPU at 1080p.
7. Resize/DPR cap stays (`min(devicePixelRatio, 2)`, consider 1.5 on low-end).
8. Visible "controls" hint on first load, dismisses on interaction.

Acceptance: the page renders the template with no console errors; the camera
cannot leave the world; the creature walks smoothly (interpolation, no
teleport); `?watch=1` starts in a wide framing; 60 fps measured.

### WS5 — Offerings, standing, judge

Owns: `src/offerings.js`, `src/judge.js`, `src/offering-ui.js`,
`src/offering-markers.js`, `server.js` (routes + per-connection event only),
`src/sim.js` (two hook calls), `test/offerings.test.js`,
`test/standing.test.js`.

Depends on WS1, WS2, WS3.

Tasks:

1. `src/offerings.js`: load/save both stores atomically; `createOffering`,
   `ownOfferings`, `worldMarkers`, `standingOf`, `tierOf`, `capFor`,
   `rollDay`, `noticeNearby(state, world, now)`, `beginInspect`, `applyVerdict`,
   `tickOfferings`. Pure state-machine functions where possible so tests need no
   HTTP.
2. Spawn: `offeringSpot(world, fromPos, rng)` picks a reachable point 8–20 m
   from the body, **biased to 1.5–3 m from a randomly chosen prop** so a
   wandering creature actually crosses it, clear of prop colliders and outside
   other offerings' 1.5 m radius. Retry 40 times, then fall back to the farthest
   reachable point. (Pure random placement in an open area can stay unfound
   for too long; discovery has to be likely, not guaranteed by a timer.)
3. Perception: in `worldStep` via `noticeNearby`, flip `waiting → noticed` when
   within `senseRadius` (4 m) and set `focusOffering`. Do not move the body.
4. Action integration: when a focus exists, set
   `state.dynamicTargets.inspect` to the deduplicated tags of props with the
   `inspect` affordance and leave the brief work to WS3. When the body is near
   (`interactRadius` 1.2 m), run the judge. `commit()` resolves the action
   against `state.focusOffering`, so the model never sees an offering id.
5. `src/judge.js`: `judgeOffering({ offering, state, standing }, brain)` with a
   strict prompt and a lenient parser. Returns `{ verdict, line }`; clamps
   `verdict` to `kept|let_go`; falls back to the deterministic fake on any
   error. Use the existing Ollama transport, not a second HTTP client.
6. `applyVerdict`: kept → standing, memory fact (`topic: "offerings"`,
   `source: "offering:<id>"`, strength 0.8), permanent crystal, journal
   prompt gets a line. let_go → verdict only. Save both stores and notify.
7. Cookie: `pino_v`, random 16-byte id, `HttpOnly; SameSite=Lax; Path=/;
   Max-Age=31536000`. Create on first `/api/offerings`. No IP storage.
8. Caps: text ≤ 280, daily cap by `kept`, 5-second minimum between submissions,
   blocklist substring check. A 429 with a readable reason.
9. UI: an **Offerings** tab (or a Now sub-card) with the text box, the daily
   count, your standing, and your own items with their four states. World
   crystals and the golden marker live in `offering-markers.js`. No HTML
   injection.
10. Moderation: `/api/admin/offering` removes an offering and its crystal;
    optional `CONFIG.offering.queueUnapproved` for a future approval flow.
11. Tests: full transition, retry cap, cap per tier, standing only on kept,
    `let_go` never increments, deterministic fake judge, store round-trip,
    a restart keeps `kept` and standing.

Acceptance: the demo in §1, steps 3–6, works with Ollama off and with Ollama on;
no offering text reaches another visitor; a tampered store entry is dropped at
load rather than crashing.

### WS6 — Editor and asset import

Owns: `src/editor.js`, `src/asset-library.js`, `assets/world/*`,
`server.js` (`/api/admin/world` only), `test/editor.test.js` (validation only).

Depends on WS1; can run in parallel with WS4/WS5.

Tasks:

1. `?edit=1` enters edit mode: grid, axis helper, current selection outline.
2. Place from the asset library (fallbacks + discovered GLBs), click ground to
   place, drag to move on the plane, `R` rotate 15°, `[`/`]` scale, `Delete`
   remove, `Esc` cancel. Snap to 0.25 m by default, hold Alt for free.
3. Inspector: id, tags (comma list), affordances (checkboxes), interaction
   radius, collider on/off + radius, fallback type. Save validates before
   posting; show the server's `problems[]` in a list.
4. `POST /api/admin/world`: validate, write `world/world.json` atomically,
   call `sim.reloadWorld(world)`. A failed validation must leave the live world
   untouched.
5. `asset-library.js`: scan `assets/world/` at startup (server-side, or a
   generated `assets/world/index.json` if scanning is not wanted) and expose the
   list to the editor. Every entry has a `fallback`.
6. Document the Blender → GLB contract in `assets/world/README.md`: Blender
   units metres, Y-up export, origin at the feet, ≤ 20k tris, one material where
   possible, texture ≤ 1024², Draco optional, `npx gltf-transform` allowed as a
   dev tool (not a runtime dependency).
7. Import one real GLB end to end (a free low-poly bench/tree) and commit it
   with a licence line, or leave the pipeline proven with a generated test GLB.
8. Tests: editor-shaped payloads validate; an invalid save is rejected and the
   previous file is byte-identical.

Acceptance: place a prop, save, reload the page, it is there; a bad tag/affordance
is refused with a readable error; deleting the GLB leaves the fallback.

### WS7 — Foundations and verification (continuous, final gate)

Owns: `test/**`, `scripts/smoke.mjs`, `package.json` scripts, `PLAN.md`,
`README.md`, `TODO.md` checkboxes, perf notes.

Tasks:

1. Add `"test": "node --test"` and `"smoke": "node scripts/smoke.mjs"`.
2. `scripts/smoke.mjs`: spawn `server.js` with `PORT=0` (or a random high port)
   and `PINO_BRAIN=fake`, wait for `/api/health`, GET `/api/world`, GET/POST
   offerings, force a world placement + verdict through a test-only admin route
   or by calling `sim` in-process, restart, assert the kept item and standing
   survive, then kill. No browser needed.
3. Add a debug overlay behind `?debug=1`: fps, frame ms, draw calls, triangles,
   number of props, snapshot bytes, body/goal/phase, offering counts.
4. Record baseline numbers in `PLAN.md`: fps at 1080p, frame ms, draw calls,
   triangles, snapshot bytes, motion frame bytes, server RSS, `worldStep` ms.
5. Run the manual checklist in §7 and tick the TODO boxes that are actually
   true.
6. Call `selfCheck()` from `src/scoring.js` once at startup. It is currently
   exported and never used, so no live config has ever been validated. A failure
   must stop the server loudly before the loop starts.
7. Update `README.md` for the new run shape (no Talk), the controls, the
   offerings concept and the hardware target. Update `PLAN.md`'s architecture
   table and "Next steps". Update the Pi references in
   `pino-project-context.md` with a dated note: the target is the i5-8400,
   not a Pi.

Acceptance: `npm test` and `npm run smoke` green; the manual checklist signed
off in `PLAN.md`; no stale docs.

---

## 6. Order, parallelism, and conflict rules

```
WS2 (remove talk) ──┐
                    ├──▶ WS3 (server body) ──┬──▶ WS4 (freecam)
WS1 (foundation) ───┘                        ├──▶ WS5 (offerings)
                    └──▶ WS6 (editor) ───────┘
                                                    WS7 continuous → final gate
```

- Start **WS1 and WS2 in parallel**. They do not overlap.
- Merge WS2 first, then WS1, then WS3.
- WS4, WS5 and WS6 may then run in parallel.
- WS7 starts with the test runner/fixtures on day one and owns the final gate.
- Shared hot spots:
  - `src/sim.js`: WS3 writes the loop; WS5 adds **one** `tickOfferings(...)`
    call and **one** `noticeNearby(...)` call. Nothing else.
  - `server.js`: WS2 deletes a route, WS3 adds the motion event, WS5 adds
    offering routes, WS6 adds the world route. Add them as clearly separated
    blocks so merges are trivial.
  - `src/viewer.js`: WS2 deletes chat, WS4 rewrites the render loop, WS5 calls
    `mountOfferingUI()` once. If WS4 must land first, WS5 rebases.
  - `index.html`: WS2 removes the Talk section, WS4 adds the control hint, WS5
    adds the Offerings section, WS6 adds the editor entry. Different regions;
    do not reformat the file.
- If a contract in §4 has to change, update this file in the same commit and
  message the other workstreams. Silent shape changes are the main way this
  plan fails.

---

## 7. Verification

### Automated

```powershell
npm test
npm run smoke
```

Required coverage:

- manifest: valid fixture, each rejection case, tag resolution picks nearest
- physics: reach, collide, slide, never leave the area
- movement: goal completes, interruption replaces, restart restores
- offerings: waiting → noticed → kept/let_go, retry cap, tier caps, only kept
  moves standing, deterministic fake judge, store round-trip
- migration: an old `world.json` with `messages`/`say` loads cleanly
- routes: `/api/message` 404; offering cap 429; admin token required;
  `/api/world` returns the validated manifest

### Manual checklist (record the result in `PLAN.md`)

- [ ] Fly the camera: WASD, look, Q/E, boost, bounds, look-at-him.
- [ ] Wamdarius walks to a tag target and the pose matches moving/acting.
- [ ] Close every tab for 60 s; reopen; the body moved.
- [ ] Restart; the body, kept crystal, memory and standing survive.
- [ ] Offer with Ollama off; verdict arrives; standing changes only on kept.
- [ ] Offer a second time; the daily cap eventually refuses with a clear reason.
- [ ] No Talk UI; `/api/message` 404; no console errors; no failed requests.
- [ ] `?debug=1` shows 60 fps at 1080p on the target box.
- [ ] Editor: add, rotate, save, reload, remove; bad input is refused.
- [ ] `?watch=1` and a 900 px-wide window both lay out without overflow.

---

## 8. Risks and mitigations

| Risk | Why it bites | Mitigation |
| --- | --- | --- |
| 10 Hz loop + 1 Hz tick double-applies drift | `tickDrift` currently runs once a second with `dt = 1`; calling it in the world step as well doubles the drift | Keep drift in exactly one loop (the world step) with real seconds and delete the 1 Hz call. `driftEmotions` already takes `dt`. |
| SSE bandwidth | A full snapshot 10×/s is megabytes/hour | `motion` is a tiny delta and only on change; full `state` stays 1 Hz. Measure frame bytes. |
| Interpolation jitter | Background tabs throttle rAF; frames arrive in bursts | Timestamped frames, a 2-frame buffer, clamp `dt`, and never extrapolate beyond 250 ms. |
| Collision corner cases | Concave polygons and prop circles create traps | Convex areas only, axis-separated sliding, a "stuck" counter that re-targets spawn as a last resort, and random-walk tests. |
| Manifest drift between server and client | The brain targets tags the scene does not render | Single `/api/world` source, validation on both ends, one shared `world-manifest.js`. |
| Slow/Ollama-down judge | Offering stuck in `noticed` forever | Timeout, deterministic fake fallback, queue cap, retry max 3, never block the tick. |
| Offering never found | Random placement in open ground may never enter a 4 m sense radius | Spawn 12–25 m away but adjacent to a prop the creature visits; 4 m sense; if a waiting offering goes unseen for 10 minutes, log it in the Admin tab rather than teleporting it. |
| Model follows offering text | Classic prompt injection | Offering text is data in a separate judge call, never in the decision brief; verdict enum clamped to two values. |
| Memory bloat | One fact per kept offering per visitor | Subject caps already apply; cap kept offerings per visitor and let decay do its job. |
| Integrated GPU | UHD 630 is the floor; shadows and DPR 2 will tank it | No shadow maps, DPR cap 1.5, instancing, tri budget, measured baseline before adding polish. |
| Asset licences | Downloaded packs have terms | One licence line per file in `assets/world/README.md`; commit only what is redistributable. |
| Editor writes live source | A bad save can break the next boot | Validate before write, atomic temp + rename, keep `world/world.json.bak`, reject on any problem. |
| Cookie identity abuse | Easy to farm standing with new cookies | Daily cap, rate limit, moderation, and no money path. Accept for v1; accounts later. |
| Removed chat breaks the fake brain | `replyFor` is used in fake/fallback paths | Delete the path with the state; keep `wonder` and `summarize`; run both brain modes in tests. |

---

## 9. Copy-paste briefs

Each brief is self-contained. Replace the bracketed part with the current
branch/worktree. Always read `PLAN-WORLD.md` §4 before coding.

### WS1 — foundation

> You are implementing WS1 of `PLAN-WORLD.md` in `[repo]`. Own only:
> `world/world.json`, `src/world-manifest.js`, `src/physics.js`,
> `src/world-build.js`, `assets/world/README.md`, `vendor/three/**`, plus the
> two test files listed in §5/WS1. In `index.html` edit **only** the importmap
> block; in `server.js` edit **only** the MIME table. Do not edit `sim.js` or
> `viewer.js`.
> Build the flat template area, the validator, the pure movement functions and
> the manifest→three builder with procedural fallbacks. Use three.js from the
> vendored path if it exists, otherwise the importmap specifier; no new deps and
> no build step. Write the rejection and movement tests. Run `node --test` and
> report: files changed, test output, anything you could not do. Follow §4.1 and
> §4.7 exactly.

### WS2 — remove talk

> You are implementing WS2 of `PLAN-WORLD.md` in `[repo]`. Remove two-way chat
> completely from `index.html`, `src/viewer.js`, `src/brain.js`, `src/state.js`,
> `src/sim.js`, `server.js` and the docs, exactly as listed in `TODO.md` §7.1 and
> §5/WS2. Keep journal narration, verdicts and the "right now" line. Add a
> migration that drops `messages`/`say` from an old `world.json` and a node test
> that loads a fixture containing them. Do not touch the world, offerings or
> economy. Run `node --test` and a fake-brain smoke start. Report every removed
> symbol and every doc line changed.

### WS3 — server body

> You are implementing WS3 of `PLAN-WORLD.md` in `[repo]`. WS1's
> `world-manifest.js` and `physics.js` exist. Own `src/sim.js`, `src/state.js`,
> `src/movement.js`, `src/config.js`, `src/brain.js` and
> `test/world-movement.test.js`; add the `motion` event in `server.js` only.
> Implement `state.body/goal/phase`, the 10 Hz `worldStep`, drift with real
> `dt`, tag→point resolution (including the `here`/`sky`/`ground`
> pseudo-targets), arrival, persistence/hydration, and change-only motion
> frames per §4.2/§4.4. Call `validateConfig(world)` in `init()`. Do not edit
> the renderer or offering store. Tests must cover reach, collision,
> interruption and a 500-step random walk that never leaves the area. Report
> before/after tick timing and any behavior that changed.

### WS4 — freecam

> You are implementing WS4 of `PLAN-WORLD.md` in `[repo]`. WS1 and WS3 are
> merged. Own `index.html`, `src/viewer.js`, `src/world.js`, `src/camera.js`.
> Replace the hardcoded yard with `buildFromManifest()`, delete all local
> movement (`moveToward`, `faceSpot`), interpolate the server body from `motion`
> frames, and add a drone/freecam controller per §0 and TODO §6.3. Keep the body
> figures and poses. No avatar, no collision for the camera. Add the controls
> hint and `?debug=1` fps/draw-call overlay (read-only). Target 60 fps at 1080p
> on integrated graphics. Do not touch offerings or the sim. Report fps, draw
> calls and console output.

### WS5 — offerings

> You are implementing WS5 of `PLAN-WORLD.md` in `[repo]`. WS1–WS3 are merged.
> Own the new offering modules, `server.js` offering routes, two hook calls in
> `sim.js`, and the offering tests. Implement the store, cookie identity,
> placement, perception, the `inspect` action's dynamic target feed, judge,
> standing, caps, memory hook and UI per §4.3/§4.7 and TODO §7.2–§7.3. Text
> only; no uploads, no accounts, no wager. The fake judge must be deterministic. The judge must never see money or
> another visitor. Run all tests with Ollama off, then once with a real model if
> available. Report the full state-machine test output.

### WS6 — editor

> You are implementing WS6 of `PLAN-WORLD.md` in `[repo]`. WS1 is merged. Own
> `src/editor.js`, `src/asset-library.js`, `assets/world/*` and the
> `/api/admin/world` route. Add `?edit=1` placement/rotation/scale/delete with
> validation and the inspector, atomic save with a `.bak`, hot-swap through
> `sim.reloadWorld`, and the Blender→GLB contract doc. Import one real or
> generated GLB end to end. A rejected save must leave the live world and the
> file untouched. Report the manual edit→save→reload check and the licence line
> for every committed asset.

### WS7 — gate

> You are the final gate for `PLAN-WORLD.md` in `[repo]`. Do not add features.
> Add `npm test`/`npm run smoke`, the smoke script, the debug overlay fields,
> the measured baseline in `PLAN.md`, the manual checklist, the startup
> `selfCheck()` call, and the doc updates
> (README controls/offerings/hardware, PLAN architecture/next steps, project
> context hardware note, TODO ticks). Run the full checklist on the target
> machine, record fps/frame ms/draw calls/triangles/snapshot and motion bytes/
> RSS/worldStep ms, and list every failing check with the file that owns it.
> Do not mark a box that you did not verify.

---

## 11. Actions, needs and tools (M9, after M8)

M7/M8 keep the current drive model: emotions plus energy. This is the next layer:
give the body needs, let it eat and drink, and turn every world asset into
something a finite tool catalog can use. It is planned now so M7's manifest and
M8's offering hooks do not have to be reopened later.

### 11.1 Needs

- `state.needs = { hunger, rest, curiosity }`, each `0..1` where `1` is urgent.
  (Thirst is deliberately deferred; hunger is the one that produces legible
  behavior first.)
- Tick in `worldStep` with real seconds: hunger and rest rise, curiosity rises
  while idle and falls after exploring, reading or inspecting.
- Needs feed the existing `urge` weights instead of replacing emotions:
  `hunger → eat`, `rest → rest/sleep`, `curiosity → explore/look_up/inspect`.
- Mood contribution is small and capped, so a hungry creature is not
  automatically miserable.
- HUD gets a **Needs** row; Admin gets rate sliders and a "make hungry" button
  for testing. Persist in `world.json`, hydrate with clamps.
- Acceptance: a simulated in-world day crosses the eat threshold once, and a
  fed creature stops choosing `eat`.

### 11.2 Eating and drinking

- `eat` is a normal tool with dynamic targets from props carrying the `eat`
  affordance plus food in `state.inventory`.
- Preconditions: hunger above `CONFIG.needs.eatBelow` (0.25), food available,
  and a 60-second digestion cooldown (the 3EYES rule). Eating when not hungry
  returns **no reward** but still consumes the food; that is what stops the
  dopamine loop.
- Two sources, one action: forage props (`berry-bush` with `stock` and
  `regrowAt`, so the world refills without a shop) and bought goods (`berry`
  in the inventory). A cafe/interior comes with M10.
- `drink` at the puddle or a tap is optional; it soothes a little and teaches
  the same "cost when not needed" rule. Add it only after `eat` feels right.
- Effects: hunger `-0.35`, energy `+0.05`, joy `+0.04`. Meals are worth a
  journal line, not a card.
- Acceptance: hungry + food rewards and consumes; full + food consumes with no
  reward; no food means `eat` is not offered at all; a restart keeps hunger and
  inventory.

### 11.3 The tool catalog

The current split is `ACTIONS` for movement and `economyOffer()` for create /
sell / buy. M9 unifies the gate without throwing away the data:

- `src/tools.js` exports `offerTools(state, world, now)` and `runTool(...)`.
  Each tool has `kind` (`move | act | perceive | body | learn | economy`),
  `targets(state, world)`, `preconditions(state, world, now)`, `cost`,
  `effects`, `travel` and `run`.
- The brief is built from `offerTools()` only. **A tool that fails a
  precondition is never shown**, and it is re-checked at commit time, so a model
  that emits it anyway is a wasted turn that spends nothing. This keeps the
  existing `economyOffer()` rule and generalizes it.
- `ACTIONS` remains the source of names, effects, costs and poses; `tools.js`
  wraps it rather than replacing the vocabulary. The model still cannot invent
  an action.
- Per-prop `interact.affordances` add targets: `eat`, `drink`, `sit`, `look`,
  `reach`, `inspect`. Each maps to one tool. `use` stays reserved until a
  handler exists, and validation rejects it.
- New tools in order: `eat`, `drink`, `sleep` (an extension of `rest`), then
  prop-specific `use` (a payphone, a lamp, a door).
- Acceptance: every offered tool has targets and passes its own precondition;
  every affordance maps to a handler; adding a prop with `eat` makes `eat`
  appear without touching action code.

### 11.4 Action and animation refinements

- Repetition still counts action + target, so eating at the same bush repeats.
  Shared tags mean the nearest bush is used; log the instance id if two matter.
- Travel gates the effect: the creature must arrive before eating, sitting or
  inspecting. An interrupted walk consumes nothing.
- New poses: `eat` (hand to mouth, or a bob for the blob), `drink` (tilt), and a
  slower `sleep` variant of rest. Body-agnostic, added to `FIGURES`.
- `look`/`reach`/`sit` already exist as poses; wire the new affordances to them
  instead of inventing new verbs where the motion is the same.
- Journalling: meals and purchases are notable; per-thought text stays out.

### 11.5 Order and gates

1. Needs store, tick, HUD, persistence, tests.
2. `tools.js` refactor with no behavior change; all existing actions still work.
3. `eat` + inventory + one forage prop + recipe effects.
4. `drink` and the puddle/tap.
5. Per-prop affordances and `use`.

Each step is demoable and gated by `node --test`, not by a screenshot.

---

## 12. Complete backlog map

Everything that came out of the M7/M8 review, and where it belongs.

| Item | Where | Milestone |
| --- | --- | --- |
| Remove two-way chat, migration, docs | §5 WS2 | M8 |
| Server-owned body, 10 Hz step, motion SSE | §5 WS3 | M7 |
| Manifest, validation, tag targets, GLB + fallbacks | §5 WS1 | M7 |
| Freecam, rendering, interpolation, debug overlay | §5 WS4 | M7 |
| Offerings, standing, judge, crystals, memory | §5 WS5 | M8 |
| World editor, asset library, atomic save, hot swap | §5 WS6 | M7 |
| Tests, smoke script, startup `selfCheck()`, perf baseline | §5 WS7 | M7/M8 |
| Admin token + loopback on every mutating route | §5 WS7 / §4.5 | M7 |
| Vendor three.js + loader, offline start | §5 WS1 | M7 |
| Save migration and versioned hydration | §4.2 / WS2 / WS3 | M7/M8 |
| Day clock (1 real hour = 1 day) | TODO §6.1 | M7 |
| Pictures, vision judge, uploads, moderation queue | TODO §11 / Later | M9 |
| Needs, eating, drinking, tool catalog | §11 | M9 |
| Second area, interiors, museum wall, portals | TODO §10 | M10 |
| Real search provider | TODO §10 | M10 |
| Real brain latency/quality tuning on the i5-8400 | PLAN.md next steps | M10 |
| Economy loosening toward real money (human merchant) | TODO §5 | M10+ |
| `readsHim` wager lane | out of scope | — |
| TTS narration (no chat) | optional | M10 |
| Attended boot deployment + RAM/heat check | TODO §11 | M10 |
| Accessibility: remappable keys, reduced motion, zoom | M7/M9 | M7+ |
| LODs, texture streaming, area culling | M10 | M10 |

---

## 14. Implementation log

### 2026-11-16 — WS1, WS2, WS3, WS4 core

Shipped:

- `world/world.json`: one 32 × 32 m area, 14 procedural props, 7 place tags.
- `src/world-manifest.js`, `src/physics.js`: validation, nearest-tag resolution,
  pseudo-targets, offering placement, walkable/collider math, 500-step random
  walk test.
- `src/world-build.js`: area ground, procedural fallbacks, GLB loading with
  fallbacks, labels, distance culling.
- `vendor/three/` with the WebGL build, GLTFLoader and BufferGeometryUtils;
  `index.html` importmap now points at it. `.glb`/`.wasm` MIME types added.
- `src/movement.js` + `src/sim.js`: server body, 10 Hz world step, drift in real
  seconds, goal/arrival, persistence, change-only `motion` SSE, `/api/world`.
- `src/camera.js` + rewritten `src/world.js`: drone camera, pointer lock, drag
  fallback, look-at key, server-body interpolation, manifest rendering.
- Talk removed end to end: UI, CSS, `POST /api/message`, `state.messages`, `say`,
  the extra reply call, `MESSAGE_EFFECTS`, `replyFor`, `replyQuickMs`.
- `world/world.json` is validated against `ACTIONS` at startup; `selfCheck()`
  now actually runs.
- `npm test` / `node --test`: 22 tests, all green.
- Verified in the in-app browser: no console errors, canvas renders, WASD moves
  the camera, `?body=blob` and `?watch=1` work, `/api/message` 404, body moves
  on the server and survives a restart. Measured 144 fps in a 2-second rAF
  sample on the target box.

Deviations from the written plan, all deliberate:

- The template is 32 × 32 m rather than 28 × 28 m so offerings can spawn
  8–20 m away and still find a prop to sit near.
- Offerings are 8–20 m away (not 12–25) for the same reason; the creature's
  sense radius is still 4 m.
- `Q`/`E` and `Space`/`Ctrl` both change height; WASD and the arrow keys fly.
- There is no minimap yet. `L` focuses the camera on the creature.
- The editor and offerings are not built yet; §5 remains the contract.

Open issues found during implementation:

- `selfCheck()`/`validateConfig()` had never run. Fixed by calling both at
  startup.
- The old client `moveToward` would double-move the figure now that the server
  owns position. It was deleted in the world rewrite.
- `data/world.json` keeps a persisted `goal`; hydration clamps it and resets
  `phase` if it is not one of the four known values.

### 2026-11-16 — Mind revamp (after M8)

Replaced the factual memory store with a first-person mind:

- `src/memory.js`: sections `memory|skills|tools`, strength, per-section 24-line
  caps, word/pair caps per section, associative recall, revisions, markdown.
- `src/mind.js`: JSON store + `memory.md`/`skills.md`/`tools.md`, daily log,
  midnight archive, 7-day GC, sleep consolidation with a model call and a
  template fallback.
- The starting mind is empty; there is no seed file. Every line is added by a
  reading, a kept offering or sleep consolidation.
- Offerings now write a relationship memory; readings are distilled as one
  first-person thing he will remember, not a definition.
- Admin: **Sleep now**, per-line Forget, fetch log and brain diagnostics.
- 116 tests pass, including section caps, revisions, associative recall,
  consolidation parsing, wants and markdown.



Shipped:

- `src/offerings.js` + `src/judge.js`: two stores, four states, cookie identity,
  standing tiers, daily caps, server placement, continuous perception, an
  inspect action, a deterministic offline judge and a persona judge call.
- Offering routes: `GET /api/offerings`, `POST /api/offering`,
  `POST /api/admin/offering`; per-connection `offerings` SSE frames.
- Kept offerings write one memory fact, raise standing only when kept, and
  become permanent coloured crystals. The visitor's own waiting offer gets a
  golden arrow.
- Offerings tab: text box, remaining count, standing progress, verdict cards.
- `src/editor.js`: `?edit=1` placement, drag, rotate, scale, delete, inspector,
  save through `/api/admin/world`, atomic write with `.bak`, hot swap.
- `src/clock.js`: one real hour = one in-world day, a light keyframe cycle and
  a 12-hour label in the HUD.
- `src/offering-markers.js`: crystals, rings and the golden arrow.
- Admin routes are loopback-only (and require `PINO_ADMIN_TOKEN` when set).
- Debug overlay behind `?debug=1`: fps, frame ms, draw calls, triangles, phase,
  current action and clock.
- `scripts/smoke.mjs`: starts a real server, leaves two offerings, forces an
  inspect, stops the server, restarts it and checks the verdict and standing
  survived.
- Tests: 42 passing (`node --test`), including offering state machine, caps,
  standing, judge fallback, clock, editor payloads and chat migration.
- Spread the 17 functional props across the 32 × 32 m area and added four
  label-free decorative flowers/stones so the walk between targets is longer
  and the ground is not empty. One functional prop (`crate-1`) uses a real
  CC0 `box.glb` to prove the loader, fallback and `offsetY` path.

Measured on the target box at 1080p: 135–144 fps, 6.9–7.6 ms frames,
~29–38 draw calls, ~2.2–4k triangles, 10 Hz server body, 1 Hz snapshot. The 42
tests and the smoke script both pass.

Deviations:

- The judge is a separate `brain.judge()` call, not a second HTTP client.
- `offer-test` and `inspect-offering` are admin diagnostics used by the smoke
  script; they never run on their own.
- The editor edits fallback assets. Importing a GLB is still "drop it in
  `assets/world/` and add a manifest entry", because Blender is the authoring
  tool.
- Pictures/vision remain M9; the store already carries `kind`/`imageId`.

---

## 15. Open questions (do not block on these)

- Exact offering spawn density: start with 2 waiting per visitor, tune by feel.
- Verdict copy tone: 3–12 words, present tense, no exclamation marks. Tune with
  the fake judge off.
- Whether `inspect` should be offered by tag or by offering id. v1 uses tags for
  the action and the offering id only as the sim's focus, which keeps the
  model's vocabulary small.
- Whether the freecam needs a minimap before the area grows past one screen.
  Defer until there is a second area.
- Whether the `readsHim` lane ever ships. Out of scope; the field stays empty.

---

## 16. 3EYES alignment review (2026-11-16)

The goal is the life 3EYES built, not the audience machinery around it. This is
the gap list after the needs/actions pass, and what was changed now.

| Area | 3EYES | Ours | Verdict |
| --- | --- | --- | --- |
| Body / place | Kiwi in a town, 24/7 | A fixed yard; body was a placeholder | **Fixed now:** rigged Hollow Walker with walk/run clips; donkey/kiwi alternates; the yard is still a template, not a town |
| Needs | Hunger, rest, safety, curiosity | Emotions and energy only | **Fixed now:** hunger, rest, curiosity, with drift and urges |
| Food | Forage, eat, drink, cooldown, cost when not hungry | None | **Fixed now:** forage → berry inventory → eat; drink at the puddle; sleep at night |
| Mood / energy | Asymmetric setbacks (7.5× a win), decay, action fatigue, a repetition guard that only fires when nothing changed | Emotion bars and a fixed repeat penalty on action+target | **Fixed now:** 7.5× setbacks, diminishing reward for a tired action, exact-rut mood penalty after a grace repeat, passive energy recovery; varied targets are never punished |
| Actions | ~12 place tools | 8 movement/act + lookup/inspect/economy | **Fixed now:** added forage, eat, drink, sleep, dance |
| Tool catalog | Finite, preconditions, validate after think | Mostly finite, but gating split | **Partial:** needs and economy are separate offer families; a single `src/tools.js` wrapper is still M10 |
| Memory | Three markdown files, sleep rewrite, finite slots | Fact table | **Fixed:** mind sections, daily log, sleep, revisions, markdown mirrors |
| Offerings / standing | Words/pictures, kept offerings, two lanes | Words, kept offerings, one earned lane | **Aligned**; pictures/vision and the wager lane stay out |
| Autonomy | Server-owned 20 Hz world, separate brain | Server-owned 10 Hz world, local brain | **Aligned**; 10 Hz is enough for the template |
| Movement | Wanders freely; learns the town by seeing it | `walk`/`explore` beelined to named tags | **Fixed now:** `walk`/`explore` pick a free walkable point; targeted travel needs a seen prop; discovery is by sight and shown in the World card |
| Interface | Windows/screens the player arranges | One fixed side panel with tabs | **Fixed now:** slim rail + draggable, closable windows, position persisted |
| Public viewing | Token, wager, Privy, market, live site | Ledger + market + visitor Buy in Now | **Trimmed now:** market moved to Admin; main view is the creature, journal, mind, offerings |
| World size | City, museum, laundrette, bar, interiors | One 32 × 32 m area | **Open:** the manifest/editor are ready; assets and a second area are M10 |
| Weather | Weather tied to the world/token | Newsletters only | **Open:** add a weather state and its effects on light/mood later |
| Interests | Decaying reading-interest profile | Memory + wonder/thread | **Open:** add an explicit interest vector from readings later |
| Skills as gates | Learned skills can unlock tools | Skills are memory lines only | **Open:** tie `skills` memories to tool preconditions later |
| Wager / money | On-chain, human-owned merchant | Fake ledger only | **Deliberately not copied:** the audience money layer is out of scope |

What this pass deliberately does not copy: the token, the wager, Privy/wallet
onboarding, the public market as a main screen, and hosted-model dependence.
Those are audience features, not creature features.

The structural rule stays: the creature cannot invent a tool. Needs, economy and
offerings decide what is *offered*; the model picks from what is there; `commit`
re-validates after the pick.

---

## 17. Look and asset pass (2026-12-22)

Contract and evidence: `PLAN-WORLD-LOOK.md`; credits: `assets/world/CREDITS.md`
and `assets/creature/README.md`. Owner decisions applied: supplied unverified
files are replaced (Q1); the default Quaternius Downtown City MegaKit CC0 subset
was used for the city mass (Q2); the creature was swapped to the Quaternius CC0
Universal Base Character + Universal Animation Library (Q3); optional bloom is
approved (Q4); colliders stay tuned circles (Q7).

Shipped:

- **Licence cleanup.** Removed `cyberpunk/` (Sketchfab Standard market,
  katznboyz/TexturesCom shops and tower, Valve-derived street objects, unused
  alley scene), `box.glb`, `hollow-walker.glb` and `donkey.glb`. Kept the
  CC-BY-4.0 metro cafe (moved to `hero/metro-cafe.glb`, credited).
- **CC0/CC-BY world.** Three Quaternius brick buildings replace 17 shop clones,
  the night market and the towers; Poly Haven street props, PBR ground textures
  (`asphalt_02`, `concrete_floor_worn_001`) and the `shanghai_bund` HDRI were
  added via the new `scripts/pack-glb.mjs`; 78 props, 8 places, 31 tags. The
  one-off layout generator was retired; `world/world.json` is the only source.
- **Rendering.** ACES tone mapping, camera-following gradient sky keyed to the
  day clock, HDRI → PMREM environment, clock-keyed fog/sun/hemi/env/glow, curbs,
  boundary ring, wet ground material, puddles, additive glow billboards, blob
  shadows, instanced/merged fallback geometry (`neon-lamp`, `neon-sign`, `tree`,
  `crosswalk`, `puddle`), six labels, and an optional `?bloom=1` composer.
- **Creature.** `quaternius-walker.glb` + `universal-animation-library.glb`
  (CC0): Idle_Loop, Walk_Loop, Jog_Fwd_Loop, Interact (eat), Sitting_Idle_Loop
  (rest), Dance_Loop; ~14k tris vs 75k; unknown `?body=` falls back to walker.
- **Measured (in-app browser, 1040×890, single tab, night).** Overview before:
  684 calls / 734,458 tris / 89 fps / 11.3 ms. After: **178 calls / 280,229 tris
  / 144 fps / 6.9 ms**. `?bloom=1` adds ~14 calls in sampled views (144 fps
  here). `node --test` 126/126; `npm run smoke` ok with 78 props. The i5-8400 /
  UHD 630 manual pass is still owed (the test machine is not the target box).
- **Known limitations.** The Quaternius base character is a generic CC0 humanoid
  (not the old hollow walker); the brick buildings use baked fake-interior
  window textures that are promoted to emissive at runtime; shopfronts are
  3 towers + 5 brick buildings + 4 procedural kiosks instead of 17 clones.

