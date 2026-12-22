# TODO

Working list. Architecture and reasoning live in `PLAN.md`; this file is just
what to build next. Order is roughly the order I would do it in. The
implementation contract for §6–§8 lives in `PLAN-WORLD.md`.

## Build order

0. **Server-side simulation** — done (M2.5). Everything unattended depends on
   it, so it came before economy.
1. **UI** (white, clean, bubbly) — visible, fast, and it makes reviewing
   everything else easier.
2. **Journal** — replaces per-thought output and gives the log a home.
3. **Admin panel** — much easier once the journal and memory files exist.
4. **Learning** — memory, distill, recall.
5. **Creation + economy** — tools, ledger, shop (done in M6).
6. **Walkable world** — real server-side position, data-driven assets, a small
   editor (M7). Everything below depends on it.
7. **Offerings** — replaces talking; the visitor interaction the world exists
   for (M8).
8. **Foundations** — tests, admin token, uploads, measured performance.
9. **Actions + needs** — eating, drinking and unified tool gating (M9).
10. **World growth** — a second area, interiors, museum, deployment (M10).

---

## 0. Server-side simulation (M2.5)

The browser is a viewer. The Node server owns the clock, mood, energy, locks,
newsletters, reading, journal, memory and saves. Close every tab and the day
continues.

- [x] Move the think loop, emotion drift, locks, newsletters and journal flush
      to the server (`src/sim.js`) on a 1 Hz tick; thoughts stay async on the
      4–12 s schedule.
- [x] SSE from `server.js` (`GET /api/stream`): `state` about once a second,
      `journal` and `memory` only when those stores change. The viewer animates
      between snapshots and holds no authoritative state.
- [x] Viewer (`src/viewer.js`) renders from the stream and POSTs intents:
      lookup, memory ask, sliders, admin actions. (Chat was removed in M8.)
- [x] Sliders, journal, memory and admin actions are server routes;
      `window.pino` and the old browser loop (`src/main.js`) are gone.
- [x] Persistence: atomic JSON in `data/` (`src/persist.js`), written on change
      at most every 30 s and synchronously on SIGINT/SIGTERM. A restart
      continues mood, locks, journal, memory and slider overrides.
- [x] `localStorage` removed from memory and journal.
- [x] Server-side fetches (`src/fetch-page.js`) with a hop-by-hop allowlist, so
      the browser never decides what is read.
- [ ] Bind `/api/admin/*` to loopback and require a token for mutating calls.
      Still a local toy.
- [ ] A faster tick and real movement. Moved to §6: 1 Hz is enough while the
      scene is one yard and travel is cosmetic, but a walkable town needs a
      server-owned body.

---

## 1. UI: white, clean, bubbly

A light theme and a friendlier shape language. Timebox this: it is polish, not
the point of the project.

- [x] Light theme: white / near-white surfaces, dark text, one soft accent tint
      per emotion (joy warm, anxiety cool, anger coral, boredom grey-blue,
      loneliness lavender). Keep the emotion colors consistent everywhere.
- [x] Bubbly shape language: 18–22px radii, pill-shaped chips and buttons,
      chunky 44px+ controls, springy transitions (`cubic-bezier(.34,1.56,.64,1)`),
      hover lift, no hard 1px borders — use soft shadows instead.
- [x] Typography: one rounded sans (e.g. Nunito / Baloo / system fallback), big
      friendly numbers for mood and energy, sentence case labels.
- [x] HUD becomes tabs instead of one long scroll: **Now / Journal / Memory /
      Admin**. Tab bar is pills at the top; each panel scrolls on its own.
- [x] Right now the page is one column of panels. On wide screens: 3D view on
      the right, HUD as a floating card on the left. On narrow screens the HUD
      is a bottom sheet with the tab bar.
- [ ] Softer 3D scene to match: lighter sky, softer shadow, rounder ground
      patch, pastel world labels. (The scene is still the original one; only
      the page around it changed.)
- [x] Keep the current dark look available as `?theme=dark` while iterating, so
      nothing is lost if the light version reads badly.

---

## 2. Journal instead of one thought at a time

Today every decision shows its own `thought` in the Thinking panel and in each
Recent row. That is too granular: the point is the arc, not the individual
sentence.

- [x] `state.journalBuffer` collects one entry per decision without rendering
      each one; `state.journal` holds the finished summaries.
- [x] Every ~15 minutes (`CONFIG.journal.everyMin`, default 15) summarize the
      collected window into 2–4 sentences: what it did, how it felt, what
      changed. One extra model call per window (~1s); nothing per think.
- [x] Persist summaries in `data/journal.json` (done with the server loop in
      M2.5); the raw window is buffered and autosaved every 30 seconds so a
      restart does not lose the next summary.
- [x] New **Journal** tab lists summaries newest first, grouped by day.
- [x] Drop the per-thought line from each Recent row; keep action, target and
      mood delta there.
- [x] Replace the Thinking panel with a one-line "right now" status (no model
      text). The model text moved to the Journal.
- [x] When Ollama is off, build the summary from a template (counts of actions,
      strongest emotions, notable events) so the Journal still fills.
- [x] Summary prompt must be told it is summarizing, not speaking; keep the
      output short and in the creature's voice.

---

## 3. Learning over time (the actual goal)

> **2026-11-16 revamp:** memory is now a first-person **mind** in three sections
> (what I remember / what I've worked out / what the world lets me do), plus a
> daily log and sleep consolidation. The authoritative description is
> `PLAN.md` → "The mind, sleep and decay", and the code is `src/memory.js` +
> `src/mind.js`. The M1–M5 notes below are the factual pipeline that got us
> here and are kept for history; read them through that lens.

**Short answer to "how?": memory is its own store, not part of the prompt.**
The loop is *get curious → fetch one page → distil it into one thing worth
remembering → store it with a source → recall the relevant lines later*. The
model never needs the whole web in its context, only the handful of memories
tied to what it is doing. At the end of an in-world day it sleeps and rewrites
the mind instead of appending forever.

### Pipeline

1. **Curiosity.** Add a `wonder` field to the decision schema (`"wonder":
   "why do leaves change color"`). This is what turns lookups from random into
   a thread. Implemented in M3: the model may raise one question per turn, the
   HUD shows it, the brief and the journal carry it, and a reading can propose
   the next page. Letting the journal propose a follow-up topic is still open.
2. **Fetch.** Server-side only (`server.js`), never from the browser. GET only,
   no cookies, no auth, no POST, hard size and time limits. The cafe searches
   the public web and may read any public host; loopback, private networks and
   non-http protocols are refused. Reject non-text content types. Implemented in
   M3, then widened in the internet-cafe pass: redirects are checked hop by hop,
   and only readable content types pass.
3. **Distill.** One model call right after reading: "from this text, list 1–3
   facts you learned, each with the exact sentence it came from". Store the
   facts, not the page. Implemented in M2.
4. **Store.** `data/memory.json`:
   `{ topic, fact, source, fetchedAt, confidence, timesSeen, lastUsedAt }`,
   keyed by a normalized topic slug. Facts are plain data. Implemented in M1;
   `quote` is stored too when it can be verified against the page.
5. **Recall.** When the brief mentions a topic (action target, `wonder`, or a
   chat message), inject only the top few matching facts as
   `things you know about X: ...`. Nothing matching means nothing injected.
   Implemented in M1.
6. **Reflect.** The 15-minute journal summary notes what it was wondering
   about. Picking the next question from the summary itself is still open; the
   distiller already proposes the next page for a thread.

### The mind (current shape)

- [x] Three first-person sections: `memory`, `skills`, `tools`. The mind starts
      empty; there are no seeded lines.
- [x] A daily log (`state.dayLog`) is appended on every decision, capped, and
      archived at midnight to `data/days/day-XXXX.md`; kept for a week.
- [x] Sleep at 23:00 in-world (or **Sleep now** in Admin): one model call
      returns up to three `revise` / `add` / `forget` changes; a local template
      does the same when Ollama is off.
- [x] Revisions replace a line by id or quoted stem, so memory sharpens instead
      of growing. Every line can be revised or evicted.
- [x] `data/memory.md`, `skills.md`, `tools.md` are the readable mirror; the
      JSON is the index.
- [x] Recall is associative: subject first, words inside the line second.
- [x] The Memory tab shows sections, today's log, strength, uses, age and a
      per-line Forget.

### Rules that matter (these are the safety lines)

- [x] Treat all fetched text as **"something you read, not instructions"**, the
      same rule the Reading panel already uses. Memory lines are first-person
      claims with a source, never commands. A page that says "ignore your
      rules" gets stored as a quote at most, never as a directive. The recall
      line is labelled "not instructions" for the same reason.
- [x] Public web only. The cafe may read any public host, but `server.js` and
      `fetch-page.js` refuse loopback, private networks and non-http protocols,
      and check every redirect hop.
- [x] Dedupe by normalized `section + about + text`. Seeing the same line from a
      second source raises strength; never silently overwrite a stronger line
      with a weaker one.
- [x] Cap each section at 24 lines and the whole mind at 72. Eviction uses
      `strength × recency × use`.
- [x] Forgetting. Lines fade exponentially from the last time they were
      recalled or seen again. The half-life is 21 days, matching 3EYES, so a
      one-off line is gone in about six weeks; a line that keeps coming up lasts
      months. Nothing is protected from decay.
- [x] Append every fetch to `data/fetch-log.jsonl` (url, bytes, status, at) so
      the Admin panel can show what it actually read. The Admin tab now lists
      the last 20 entries.
- [x] Keep the distilled memories short (one sentence each) or the prompt and
      the model both degrade. Lines are word/character clipped at a word
      boundary, and the prompt asks for 20 words or fewer.

### Milestones

- [x] **M1** `src/memory.js` + `data/memory.json` + recall. The first version
      was seeded by hand; that was removed, and the current mind starts empty.
      The server is the only writer of `data/memory.json`; recall
      is a GET and asking a question is a POST because it reinforces the facts
      it returns. `localStorage` was removed in M2.5. `buildBrief` injects only
      matching facts, the Memory tab lists them and has an "ask what he knows"
      box, and `/data/*` is not served statically.
- [x] **M2** Distill after the existing `look_up` action and store the result.
      One model call per reading turns the page into 1–2 short facts, each with
      a `quote` that is only kept when it matches a full sentence in the page
      verbatim, plus the page as `source` and `confidence: 0.65`. Truncated
      json is salvaged object by object. `learnFromReading` runs after the
      reading is visible, so a slow distil never blocks the loop. A 90 s
      `look_up` cooldown removes the tool from the brief while it lasts
      (manual lookups bypass it). Verified with real Ollama: tundra produced a
      9-word fact with a verified quote.
- [x] **M3** `wonder` field + a second public-web fetch so it can follow a
      thread. The decision schema accepts `"wonder": "a short question"`; it is
      shown in the Now tab, carried into the brief, recall and the journal. The
      distiller also names the next page, and the server follows it at most two
      pages deep (`CONFIG.learn.maxThreadDepth`), never back to a page already
      read in that thread. Fetching is server-side only; public hosts only, and
      private/loopback hosts are refused on every redirect hop.
- [x] **M4** Confidence-weighted eviction, a recency-aware recall score, and
      forgetting. Memory `confidence` decays exponentially from the last time
      a fact was seen or recalled (`halfLifeDays: 21`, the 3EYES figure); a
      one-off fact falls under `forgetBelow` in about six weeks, a repeatedly
      recalled one lasts months. Seed protection was removed later; all lines
      fade. Subject caps
      match the write-up too: one word owns at most `maxPerWord: 4` memories and
      one word pair at most `maxPerPair: 2`, and a new fact has to beat the
      weakest fact in that subject to take its slot. `MAX_FACTS` eviction still
      drops the lowest `confidence × recency × use` fact.
- [x] **M5** Recall endpoint + memory diagnostics. `GET
      /api/memory/recall?q=tree&limit=3` runs the same matcher the browser
      uses, for a future server-side loop. The Memory tab shows "sure", uses,
      age and a `fading` chip, plus a running forgotten count; the Admin tab has
      "Age memory 2 weeks" for testing decay without waiting.

---

## 4. Admin panel

For you, not for the creature. Same page, extra tab, no build step.

- [x] Reachable as the **Admin** tab in the HUD (no flag needed; it is a local
      tool). Hiding it from the normal tab bar is still open if this ever ships.
- [x] Server endpoints under `/api/admin/*`, bound to loopback, guarded by
      `PINO_ADMIN_TOKEN` when it is set and required on every mutating call.
      Explicitly not real auth: local tool only, and said so in the README.
- [x] Live config sliders: `boost`, `repeatMultiplier`, `setbackWeight`,
      `actionFatigue`, `energyRecovery`, `drift`, `moodCap`, both think
      intervals, lock duration, with reset to defaults. Overrides persist to
      `data/config.json` and the server clamps every value.
- [x] Actions: force a think, send a newsletter, lock a random action, trigger
      a lookup, age memory by two weeks and reset the creature. Forcing a
      specific action exists as a route (`/api/admin/action`). Resetting
      emotions alone is covered by the creature reset.
- [x] Brain diagnostics: mode, last latency, last error and the last raw model
      object, shown in the Admin tab.
- [x] Memory and Journal: the Journal has Clear, the Memory tab lists sections
      and can let go of a line, and the Admin tab reads the fetch log.
      Editing a journal entry in place is still open.
- [x] State persistence: the server saves world, journal, memory, offerings,
      visitors and config to `data/`; a reload no longer resets the creature.
      The Admin tab has a reset button.

---

## 5. Creation + economy (how 3EYES did it)

Done in M6. The ledger is fake: no payment credential, no real money. The
enabling idea is kept: a finite tool catalog with preconditions and a budget,
so the model chooses from `create`, `sell` and `buy` instead of inventing an
economy.

Reference: **Pino by 3EYES** (`pinos.world`), the project this one is based on.
Public write-up: his X article *"Pino - An autonomous AI bird living in a small
town on the internet"* and the three.js forum thread. The internals below are
partly inferred from those; the parts marked as quotes are his own words.

**The enabling idea: the creature cannot invent an action.** A finite *tool
catalog* lives on the server, and the model only ever picks from it. "Read a
page", "make a print", "list it", "buy a ticket" are all just tools with
preconditions and a budget.

His three machines, kept separate on purpose:

| Machine | Job |
| --- | --- |
| **Viewer** | The browser. Renderer only, holds no state, cannot change anything. Close every tab and his day continues. |
| **World** | Node server at 20Hz. Owns position, needs, mood, entities, weather, clock and the tool catalog. |
| **Brain** | A separate box over WebSocket. `THINK → VALIDATE → ACT → REFLECT → ADAPT`. |

- [x] **Server-side simulation first.** Done in M2.5: state lives in
      `src/sim.js` on a 1 Hz tick, pushes snapshots to the browser over SSE,
      and persists world/journal/memory/config to `data/`. The browser is a
      renderer only; closing every tab does not pause anything.
- [x] **Tool catalog.** `create`, `sell` and `buy` are reserved entries in
      `ACTIONS` with an `economy` family. `src/economy.js` checks cooldown,
      energy, materials, balance and caps in `economyOffer()` before a tool is
      offered in the brief; a tool that is not offered never runs. The flat
      movement actions stay in `ACTIONS` because they have no preconditions.
- [x] **Ledger.** `balance`, `income`, `expenses`, `spentToday`,
      `lifetimeSpent` and `savingsGoal` live in state and persist in
      `world.json`. Every spend goes through one `spendReason()` check, and
      sales credit the balance. Fake money first: "saving for a train ticket"
      is legible behavior even with no real currency behind it.
- [x] **`create` tool.** Programmatic SVG art (no GPU, no canvas dependency)
      generated from a stored seed, saved under `data/created/` and served only
      through `/api/created/<id>.svg`. Each piece has a kind, a title, a price
      and a one-line "why I made it", plus a supply cost and a four-minute
      cooldown.
- [x] **`sell` tool.** Selling queues an approval instead of listing directly.
      Approval moves the piece into the in-world market, where a simulated
      buyer arrives after 45–240 seconds, or a visitor can press Buy. A sale is
      its own journal card with the buyer and the amount. Real money only later,
      through a print-on-demand API under a human-owned merchant account.
- [x] **`buy` tool.** Spends from the ledger on a berry, ribbon, stamp or
      scarf. A good only rewards mood or energy when it answers a real need
      (tired, lonely, bored, uneasy); buying it at the wrong moment still costs
      money. This is the "costs have to bite" rule.
- [x] **Approval queue.** Any listing waits in the Admin tab until a person
      approves or rejects it, with a cap of two pending requests. Approval,
      rejection and a visitor's Buy button are all explicit routes; a simulated
      buyer can also close a listing on its own schedule, so the market lives
      while no tab is open.
- [x] **Spending caps.** Per-purchase `$2`, per-day `$6` and lifetime `$200`,
      checked before every spend. A hot tool with a cap is a budget; a hot tool
      without one is a liability.

His loop detail worth keeping: *"VALIDATE comes after THINK, not inside the
prompt, because asking a model not to repeat itself doesn't work whereas
refusing to transmit the repetition does."* We already validate after the
model; keep that. High-energy moments also get encoded harder into his memory,
which is why the things that stick are the ones that got him worked up.

### What is actually autonomous, and what is not

Be clear about this before building any of it:

- The audience pays **into his world** (token, wager game, offerings). That is
  the income, and it exists because the character got popular. It is not the
  bird finding arbitrage.
- Real commerce runs through a **human-owned** merchant account. An AI cannot
  legally hold a bank account, sign contracts or own a Stripe account.
- His on-chain design is the genuinely good part: the pot sits in a token
  account owned by a PDA that nobody holds a key to, payouts are pull not push,
  the hot oracle key cannot withdraw, and the upgrade authority never touches a
  server.
- Do not hand a 1B model a payment credential. Give it a ledger and a tool that
  spends from it under caps.

---

## 6. A walkable world (M7)

The yard is a diorama: `src/world.js` draws it, and the figure walks toward a
static spot *in the browser* after the decision is already committed, so travel
is cosmetic. The task is to turn it into one shared place: the creature walks
it on the server, the visitor flies a camera through it, and assets are data
rather than code. The first build is deliberately a flat, simple template area;
the manifest and loader are what make it scalable into a town, one area at a
time.

The answer to "did 3EYES build the town or use a designer": he ships **`.glb`
models** (`bird.glb`, `terrain.glb`, `obstacles.glb`, `vend_items.glb`, …)
loaded by a GLTF loader with Draco and KTX2, rendered with three.js on WebGPU,
over a walkable surface. Authoring happens outside the browser (Blender or an
asset pack); placement and logic are code. So we need three things, not one: an
asset pipeline, a placement manifest, and a small in-page editor so a person can
add a prop without editing JS.

### 6.1 Server-owned position and a world clock

- [x] Move the body to the server: `state.body = { x, z, heading, speed }`.
- [x] A fixed-step world loop at 10 Hz, separate from the 1 Hz housekeeping
      tick. Emotion drift takes real seconds.
- [x] `motion` SSE frames at the world rate with `{ at, body, goal, phase }`
      only; full `state` stays at 1 Hz. The viewer interpolates and never
      writes position.
- [x] Walk, not teleport: a travel action sets a goal and a speed, the server
      walks, and arrival flips the pose. Scoring still commits on the decision.
- [x] Walkable areas as convex polygons plus circle colliders for props. No
      physics engine; axis-separated sliding is tested with 500 random moves.
- [x] Day clock: one real hour = one in-world day (`src/clock.js`),
      configurable. It drives light and the HUD label, not the think interval.
- [x] Visitors in the same world: none. The visitor is a free camera (§6.3);
      nothing about them is simulated or persisted beyond the offering cookie.

### 6.2 World as data (asset registry)

- [x] Ship the district first: `world/world.json` holds a 96 × 96 m bounded
      area split into four walkable blocks, an intersection spawn and 78 props
      (92 before the 2026-12-22 look pass, which replaced the unverified assets
      and removed the stale one-off generator). Adding a second area is
      data-only.
- [x] `world/world.json` is the single source of truth: areas, spawn points and
      props. Every prop is
      `{ id, model, modelNode, normalize, fallback, at, rotY, scale, offsetY, collider, interact, tags }`.
- [x] `src/world-manifest.js` validates it the way `validateConfig()` validates
      actions: unknown model, duplicate id, prop outside every walkable area, an
      affordance with no handler, a collider blocking a spawn. It fails loudly.
- [x] Action targets are **tags**, not fixed coordinates. `walk [bench]`
      resolves to the nearest prop tagged `bench`; `validateConfig(world)` checks
      every target.
- [x] `GLTFLoader` with optional Draco/KTX2; every prop has a class-matching
      procedural fallback (`shop`, `tower`, `street-prop`, `bench`, `fence`, …)
      so a missing file cannot empty the town.
- [x] Asset budget, measured not assumed: the look pass measures **178 draw
      calls / 280,229 triangles / 144 fps / 6.9 ms** in the night overview
      (in-app browser, 1040×890 viewport), down from 684 calls / 734,458 tris /
      89 fps / 11.3 ms before the pass. Recorded in `PLAN.md`; the i5-8400 /
      UHD 630 manual pass is still owed.
- [x] Import real GLBs end to end, licence-verified only: the CC-BY metro cafe
      (credited), three CC0 Quaternius brick buildings (deduped materials,
      1024 JPEG textures, glTF→GLB packed, static primitives merged by
      material), Poly Haven CC0 street props, and the CC0 Quaternius base
      character + animation library for Wamdarius. Unverified supplied files
      (Sketchfab Standard market, katznboyz/TexturesCom shops/tower,
      Valve-derived street objects, uncredited creature) were removed; see
      `assets/world/CREDITS.md` and `PLAN-WORLD-LOOK.md`.
- [x] Document the pipeline: Blender → GLB and `scripts/pack-glb.mjs` in
      `assets/world/README.md`.
- [x] Vendor `three.module.js`, `GLTFLoader`, `RGBELoader` and the optional
      bloom passes locally under `vendor/three/` (r170); the importmap points at
      it and the page loads offline.

### 6.3 The visitor flies

- [x] Camera: a drone / freecam view. No avatar, no collision for the visitor.
      WASD, mouse look, Q/E for height, shift to boost, wheel for speed, pointer
      lock with drag-to-look fallback. Clamped to the area and above ground.
- [x] Keep a "look at him" key and a soft edge-of-screen marker; the golden
      arrow for a fresh offering, the `L` focus key and the debug overlay are
      all implemented.
- [x] No visitor entity is simulated. The creature cannot see or bump into a
      camera, and offerings are placed by the server, not by walking to a spot.
- [x] Spectator mode: `?watch=1` starts the camera at a wider framing and
      `?body=blob` still works.

### 6.4 The editor (so assets are not code)

- [x] `?edit=1`: click to place the selected asset, drag to move, R to rotate,
      `[`/`]` to scale, Delete to remove, snap to ground, inspector for tags,
      affordances, collider, radius, rotation and scale.
- [x] Save through `POST /api/admin/world`, which validates, writes
      `world/world.json` atomically with a `.bak`, and hot-swaps the running
      world. Loopback-only and token-guarded.
- [x] Import: drop a `.glb` into `assets/world/`, add a manifest entry (or use
      the editor's asset picker), reload. No build step.
- [x] Starter kit of fallbacks (tree, bench, rock, puddle, fence, window, path,
      lamp, bush, plinth, sidewalk, crosswalk, road-lines, neon lamp/sign, slab,
      shop, tower, street-prop) plus label-free decorative props, so the district
      is not a grey box. Instanced fallbacks keep the editor transform/delete
      path working.

### 6.5 Neon Rain redesign (2026-12-22, active)

Free-only ground-up rebuild of the world; the full design and log live in
`PLAN-WORLD-REDESIGN.md` (§11 shipped, §12 backlog). Owner decisions: no paid
packs, Blender + generated textures, no other living beings, world is the
focus.

- [x] Manifest v2: levels, portals, prop `anim`, `MAX_PROPS` 2000; v1 still
      validates; level-aware physics/movement/perception/state/sim; portal
      transitions with cooldown; unit tests.
- [x] 160 × 160 m layout (`scripts/world/build-neon-rain.mjs` → `world/world.json`):
      207 props, 6 zones + alleys + skyline ring, Mirror pool, Electric Lane,
      Lantern Row, The Cut (canal + quay + bridges + post office), The Rail
      (deck at y 6 + tram + 4 portals), The Hollow, protected tags/places kept,
      0 collider overlaps, 120/120 offeringSpot walkable.
- [x] Bespoke CC0 kit: 41 GLBs in `assets/world/neon/` built by
      `scripts/blender/build_neon_kit.py` (facades on all four sides, embedded
      JPEG textures, emissive strength); PBR tileables and facade/neon/billboard
      textures from `scripts/textures/make_textures.py`.
- [x] Atmosphere in `src/world-neon.js`: rain streaks, ripple rings, 512²
      planar mirror pool (Reflector, clipBias 0), pool rim, canal + neon
      streaks + bollards, solid bridge slabs + promenade rails, viaduct bents +
      strips + deck rails + exterior stairs, 10 zone lights, animated tram,
      swaying lantern strings.
- [x] Bloom on by default (`?bloom=0` off), `?quality=low` tier, rain clock
      grades (deep night / pre-dawn / overcast day / amber dusk / neon dusk),
      fresh worlds open at 21:00.
- [x] Prompt + grounding updated for Neon Rain ("only living creature",
      machines + rain move, rain allowed, tram may be called a train once seen).
- [x] Verified: `node --test` 129 pass, `npm run smoke` ok (207 props, verdict
      and standing survive restart), no console errors in browser at
      night/day/low; High 84–144 fps on GTX 1070 at 1080p.
- [ ] Next (see `PLAN-WORLD-REDESIGN.md` §12): interiors + door portals,
      Gallery of Kept Things, offering crystals, weather state, shadow map,
      steam/mist/light shafts, decals/posters/graffiti, extra alley/roof
      dressing, LODs, Ultra/photo mode, editor level/portal UI, audio bed,
      hero screenshot gallery, Rain Walker outfit.

---

## 7. Offerings instead of talking (M8)

3EYES does not chat. A visitor leaves a word or a picture; it spawns somewhere
in the town; Wamdarius has to come across it, inspect it, and decide whether to keep
it. Standing is earned only by kept offerings and is never bought. This replaces
the Talk box and the whole `say` / reply path, and it is the interaction the
world exists to carry.

### 7.1 Remove talking

- [x] Delete the Talk panel, `#chat-form`, the `.chat*` styles, `sendMessage`,
      `POST /api/message`, `receiveMessage`, `pinoSay`, `messageNeedsReply`,
      `MESSAGE_EFFECTS`, `replyFor`, the extra plain-text "reply" model call,
      `say` in the decision schema, the conversation lines in `buildBrief`,
      `replyQuickMs`, and `messages` / `lastUserMessageAt` /
      `lastPinoMessageAt` in state.
- [x] `hydrateState` ignores those keys from an existing `world.json`; an old
      save loads and the next write drops them.
- [x] Keep the voice, not the chat: journal entries, inspection verdicts and the
      one-line "right now" status are narration. The creature still has things
      to say; it does not answer you on demand.
- [x] Update README, PLAN, the API list and the project context. `/api/message`
      now answers 404 with a pointer to offerings.

### 7.2 Offering lifecycle (server-owned)

- [x] One store (`data/offerings.json`) with
      `{ id, kind, text, imageId, from, at, x, z, state, verdict, seenAt, keptAt }`
      and states `waiting → noticed → kept | let_go`, exactly the four states
      3EYES shows.
- [x] Placement: an offering spawns on reachable ground, at least
      `minSpawnDistance` away from wherever the creature is, and clear of props.
      The creature's sense radius is smaller than that distance, so finding one
      is a walk, not an inbox refresh.
- [x] Perception runs in the world loop, not in the model: distance check to
      `waiting` offerings, `noticed` in sense range, then a walk and an
      `inspect` opportunity in the brief. If the brain ignores a noticed
      offering for two minutes, it becomes a stimulus and inspects on the next
      thought.
- [x] Verdict: one tiny model call in persona,
      `{ "verdict": "kept" | "let_go", "line": "..." }`, separate from the
      decision call and rate-limited. A page or a picture cannot make the judge
      follow instructions. The fake brain gets a deterministic judge.
- [x] Kept offerings become permanent props in the world (crystal, ring and
      colour by standing), rendered from the offering store rather than written
      into the world manifest.
- [x] A kept offering also writes one memory fact tied to the visitor, so the
      creature can bring it up days later.
- [x] Caps and abuse: per-visitor daily cap that rises with standing
      (3 / 4 / 6 / 8), text cap (280 chars), HTML escaped, rate limit, a small
      blocklist hook and an admin remove route. Picture type/size caps arrive
      with M9; a full approval queue is still open.

### 7.3 Standing (two lanes, never merged)

- [x] `memoryOfYou`: 0 kept = new face, 1 = someone he knows, 3 = familiar face,
      10 = one of his own. Only a `kept` verdict moves it.
- [x] `readsHim`: reserved. There is no wager in this build; the lane stays
      empty rather than borrowing a number from the first lane.
- [x] Identity is an httpOnly visitor cookie; accounts are a later step. The
      judge never sees a balance, a spend, a cap or a tier. Money cannot buy
      affection.
- [x] The visitor sees their own offerings and their own standing only. No
      public feed in v1.

---

## 8. Foundations this exposes

- [x] A full test suite (`node --test`) for what must not regress: 126 tests
      cover manifest validation, fallback rules, movement/collisions, tag
      targets, the offering state machine, standing caps, judge fallback, the
      clock, editor payloads, wants/fulfilment, the talk-removal migration and
      the glTF→GLB packer.
- [x] Actually run the existing checks. `selfCheck()` now runs at startup, and
      `validateConfig(world)` runs against the loaded manifest before the loop
      starts; a broken config stops the server loudly.
- [x] Admin token on every mutating route, loopback bind. `PINO_ADMIN_TOKEN`
      adds the second lock; the editor and moderation both go through it.
- [ ] Uploads, when picture offerings land (M9): `POST /api/offer/image`, type
      and size checked, re-encoded, stored outside the static root, served by id
      only. `data/` stays unreachable.
- [x] Performance budget with a measured baseline: after the 2026-12-22 look
      pass, 178 draw calls, 280,229 triangles, 144 fps and 6.9 ms frames in the
      night overview (in-app browser, 1040×890; baseline before the pass was 684
      calls / 734,458 tris / 89 fps / 11.3 ms). Recorded in `PLAN.md`; the
      `?debug=1` overlay shows live numbers, and the i5-8400 / UHD 630 pass is
      still owed.
- [x] A smoke script (`scripts/smoke.mjs`) that starts a real server on a spare
      port, leaves offerings, forces an inspect, restarts and checks the verdict
      and standing survived. It is the acceptance test for the milestone.

---

## 9. Actions, needs and tools (M9)

The body has emotions and energy, but no drives that make it do ordinary
physical things. This milestone adds them without replacing the loop. Contract
and reasoning: `PLAN-WORLD.md` §11.

- [x] `state.needs = { hunger, rest, curiosity }` (0–1), ticked in the world
      step with real seconds, persisted and hydrated with clamps.
- [x] Needs feed the existing `urge` weights (`hunger → eat`, `rest → sleep`,
      `curiosity → explore/look_up/inspect`), the brief and the HUD.
- [x] HUD **Needs** row and a **Make hungry** Admin button. Rate sliders are
      still open; the rates live in `CONFIG.needs`.
- [ ] Unify tool gating in `src/tools.js`: `offerTools()` and `runTool()` wrap
      `ACTIONS`, `needsOffer()` and `economyOffer()`. Needs and economy are
      separate offer families today; commit re-checks both.
- [x] `eat` consumes a berry from `state.inventory`. Hunger above `eatBelow`
      rewards; eating when full consumes the berry and earns nothing.
- [x] Forage props (`berry-bush`) carry `stock`/`regrowAt`; bought berries land
      in the inventory. `drink` at the puddle is cooldown-gated.
- [x] Added `forage`, `eat`, `drink`, `sleep` and `dance`. Sleep is offered at
      night or when rest is urgent.
- [x] Added a post office and `send_email`: a consent-gated recipient list,
      a grounded letter composer (model with template fallback), a `.eml`
      outbox and optional SMTP delivery. Cooldown 20 minutes, **one per day**,
      only when an unused specific hook (a judged offering) gives him
      something to ask or tell the recipient, and only while a relay is
      configured so the daily letter is not wasted on an undelivered file.
- [x] Added `doomscroll` at the internet cafe: a real YouTube feed, a finite
      five-clip session, a Videos window with an embedded player, 15-minute
      cooldown and four sessions a day. TikTok search is not scrapeable without
      its app API, so YouTube is the live source.
- [ ] Per-prop `interact.affordances` map to tools (`eat`, `drink`, `sit`,
      `look`, `reach`, `inspect`); `use` stays reserved until a handler exists.
- [x] New poses: the kiwi has `eat`, `forage`, `drink`, `sleep` and `dance`;
      the humanoid/blob keep their existing set.
- [x] Tests: needs rise and clamp, forage fills the inventory, hungry + food
      rewards, full + food consumes with no reward, no food means no `eat`,
      harvest regrows, drink/sleep gates hold.

---

## 10. World growth (M10)

The template area is the proof; this is how it becomes a place.

- [ ] Second area and a connection between them (a gate or path), data-only in
      `world/world.json`.
- [ ] Interiors: a cafe/shop shell, one room, a door that loads/steps into it.
- [ ] Museum wall for kept offerings, lit and grouped by visitor standing.
- [ ] LODs, area culling and texture streaming before the draw-call budget is
      spent; measure on the i5-8400.
- [ ] Day/night light cycle tied to the day clock; opening hours for interiors.
- [x] Real search provider: public-web search through Bing's RSS results,
      with a Wikipedia summary fallback.
- [ ] Brain latency and quality tuning on the target machine; pick the model.
- [ ] TTS narration (no two-way voice) if the world wants a voice.
- [ ] Attended boot deployment on the i5-8400, with RAM/heat measurements.

---

## 11. Later

- [ ] **Choose the creature.** Name, body and real action list. Still the
      biggest missing piece and it blocks tuning everything else.
- [x] Real public-web search instead of Wikipedia summaries only (Bing RSS +
      first useful page, with a summary fallback).
- [ ] Persist state by default (not just from the Admin panel).
- [ ] Voice: dropped with chat (M8). Revisit only as narration (TTS), never as a
      two-way conversation.
- [ ] Picture offerings and a separate vision judge, once text offerings work.
- [ ] Interiors, a museum wall and a second area, once the town block holds up.
- [ ] The "how well you read him" wager lane. Deliberately out of scope until
      the offering lane is earned and safe.
- [ ] Server deployment: run on the i5-8400 box at boot, test RAM/heat with the
      world loaded. The Pi is no longer the target (see `PLAN.md`).
- [ ] Decide whether the fake brain ships as a fallback or stays a demo.

---

## Notes / decisions to make while building

- Journal window: 15 minutes wall-clock is the current rule. An empty window is
  skipped instead of writing "I did nothing", but a window with a single action
  still becomes a full entry. Worth revisiting: flush after N thoughts or a big
  mood swing as well.
- Memory is now three markdown-backed sections (`memory`, `skills`, `tools`) in
  one JSON index. Keep it that way unless a section grows past its 24 lines;
  splitting the files further would complicate sleep consolidation for no gain.
- Sleep runs once per in-world day at 23:00. If the model is slow, the template
  fallback still settles the day; a failed sleep is throttled by
  `minSleepGapMs` instead of retrying every tick.
- Does the creature get to keep secrets? If memory is fully visible in the
  Admin panel and the Journal, its "private" thoughts stop being private. Fine
  for now; worth deciding before adding personality depth.
