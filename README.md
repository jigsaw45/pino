# Wamdarius

An AI-driven creature in a 3D browser world, with a brain that picks what he
wants to do. The body is a rigged CC0 humanoid with idle/walk/run/eat/rest/dance
clips; the emotion, needs and behavior framework is the point. The project
folder is still `pino` for history, but the creature is **Wamdarius**. See
[PLAN.md](./PLAN.md) for the full design and next steps. The world and offering
contract is in [PLAN-WORLD.md](./PLAN-WORLD.md); the current district
("Neon Rain") is designed in [PLAN-WORLD-REDESIGN.md](./PLAN-WORLD-REDESIGN.md)
(the earlier look pass is [PLAN-WORLD-LOOK.md](./PLAN-WORLD-LOOK.md)).

## Run

```powershell
npm start
# public viewer:  http://localhost:8080
# admin + editor: http://localhost:8081  (loopback only)
```

Node 18+ is needed for the local server. The page is plain ES modules; Three.js,
the GLTF and RGBE loaders and the optional bloom passes are vendored under
`vendor/three/`, so it runs offline.

Two listeners are started: `PORT` (default 8080) serves the public site and
public API; `ADMIN_PORT` (default 8081, bound to `127.0.0.1`) adds the admin
routes and the `?edit=1` world editor. The public listener never routes admin
paths, even from loopback. See [RUNBOOK.md](./RUNBOOK.md) for public deployment
and [SECURITY.md](./SECURITY.md) for the exposure checklist.

Run the tests with `node --test` (or `npm test`).

The server runs the creature. `http://localhost:8080` is only a viewer: it
receives snapshots over SSE and draws them. Close every tab and the day
continues; reopen one and it catches up.

Runtime files are created on first run under `data/` (gitignored):

- `world.json` — creature state: emotions, energy, body position and goal,
  reading, locks, wonder, the current action, the current video feed, the
  in-world clock.
- `journal.json` — finished summaries plus the raw window not yet summarized.
- `memory.json` — the mind: first-person memories in three sections, today's
  log, strength, last sleep and forgotten count. Mirrored to `memory.md`,
  `skills.md`, `tools.md` and `days/day-XXXX.md`.
- `offerings.json` — every offering, its coordinates, state, verdict and colour.
- `visitors.json` — cookie identity, kept count and daily count.
- `mail.json` — his address, the permitted recipients (with the time they
  asked) and the letter outbox.
- `outbox/` — one `.eml` file per letter, whether or not a relay is configured.
- `fetch-log.jsonl` — what the creature fetched and whether it worked.
- `created/` — generated SVG art, one file per piece.
- `config.json` — slider overrides.

The world itself is authored, not runtime state: `world/world.json` holds the
areas and props, and `assets/world/` holds the models, ground textures and sky
HDRI. It is validated at startup and served to the browser through
`GET /api/world`, so the renderer and the simulation cannot drift. Every
committed asset is CC0 or CC-BY and recorded in `assets/world/CREDITS.md` (and
`assets/creature/README.md` for the body).

World state is written when it changes, at most every 30 seconds, and once on
shutdown. A hard kill can lose under 30 seconds of mood drift and raw journal
buffer, never a finished summary, a sleep consolidation or a kept memory.

## Controls

Click the scene to look (pointer lock; drag also works). `WASD` flies, `Q`/`E`
change height, `Shift` boosts, the wheel changes base speed, and `L` focuses the
camera on the creature. `?watch=1` starts wider; `?body=blob` swaps the body.
Drag a panel by its title bar to move it; click × to close it; use the rail
buttons on the left to reopen it.

`?edit=1` opens the world editor: left click the ground to place a fallback,
click a prop to select, drag to move, `R` to rotate, `[`/`]` to scale, `Delete`
to remove, then Save. Right-drag looks around. `?debug=1` shows fps, frame time,
draw calls, triangles, phase and the in-world clock. `?overview` lifts the drone
for a layout pass. Bloom is on by default for the neon district (`?bloom=0`
turns it off); it disables itself if the frame rate drops below 52 fps.
`?quality=low` is the integrated-GPU tier: no planar reflection, no zone point
lights, fewer rain streaks and ripples, and no bloom unless requested.

## The Neon Rain district

The current world is **Neon Rain**, a 160 × 160 m rain-soaked cyberpunk quarter
authored by `scripts/world/build-neon-rain.mjs` into `world/world.json`:

- **The Mirror** - the flooded plaza at spawn with the lantern spire standing
  in a planar-reflected pool, lantern strings, benches, trees and totems.
- **Electric Lane** - the arcade strip under the rail viaduct: cyber cafe
  (`internet-cafe` anchor), arcade hall, pachinko, karaoke tower, capsule
  hotel, vending machines and stalls.
- **Lantern Row** - the night-market lane with the noodle bar (`restaurant`
  anchor), six stalls, lantern strings and shopfront walls.
- **The Cut** - the sunken canal, quay, three bridges, moored skiff, canal
  bollards and the post office (`post-office` anchor).
- **The Rail** - an elevated tram deck at y 6.0 (level 1) with an automated
  tram, benches, planters, exterior stairs and four stair portals; the
  viaduct crosses Electric Lane on concrete bents.
- **The Hollow** - the quiet garden nook with the berry bush, rain barrel,
  tree, benches and lantern strings.
- Service alleys, 14 authored skyline towers (level 3) and the far backdrop.

The kit is 41 bespoke CC0 GLBs (`assets/world/neon/`, built headless in Blender
by `scripts/blender/build_neon_kit.py` with embedded JPEG textures) plus
Pillow-generated tileable PBR sets and facade/neon/billboard textures
(`scripts/textures/make_textures.py`). CC0 Poly Haven ground textures, street
props and the night HDRI are still used. `src/world-neon.js` adds the rain
streaks, ripple rings, mirror-pool reflection, canal, bridges, rail stairs,
zone lights, tram loop and swaying lanterns. The prompt/grounding text says he
is the only living creature in the district; only machines and the rain move.
See `PLAN-WORLD-REDESIGN.md` §11 for what shipped and §12 for what is next
(interiors, gallery, weather state, more dressing, LODs, audio).

## What you get

- **A walkable, server-owned world.** Node runs a 10 Hz world step (body
  position, heading, goal, collision) and a 1 Hz housekeeping tick (thoughts,
  emotions, locks, newsletters, journal, memory, saves). The browser draws
  interpolated `motion` frames and never writes position. Close every tab and he
  keeps walking.
- **A data-driven district.** `world/world.json` defines convex areas with
  levels, portals, props, tags and affordances; action targets are tags, so a
  new bench needs no code. Every prop has a procedural fallback and an optional
  GLB. The district is Neon Rain: 160 × 160 m with 207 props across the six
  zones above, a planar-reflected mirror pool, rain and ripples, wet PBR
  ground, procedural fallbacks, glow billboards and blob shadows. Every GLB's
  fallback matches its kind.
- **A drone camera.** Freecam controls, clamped to the world, with a look-at key
  and a spectator mode.
- **Free wandering, not a tour of landmarks.** `walk` and `explore` choose a
  random walkable point in any direction, with a clear path check; they do not
  consult a list of props. Targeted travel (a berry bush, a puddle, an offering)
  only works after he has actually seen that prop. Discovery is by sight — near
  things are noticed even behind him, farther things have to be in front — and
  the World card shows how much of the district he has found.
- **An internet cafe and a restaurant.** The cafe is a bespoke cyber-cafe
  building at the north end of Electric Lane: he has to find it, walk there,
  and then the web-reading tool starts when he arrives. The restaurant is the
  noodle bar in Lantern Row; when he is hungry he can walk over and order
  **any food he can name**, which fills him up and lifts his mood.
- **A post office and letters.** A small post office stands on the quay in The
  Cut. Once he has found it he can write to a **permitted recipient**: an
  address an operator added after the person asked to hear from him. The list is
  the allowlist, so a model that invents a destination gets a wasted turn, not a
  send. A letter is only offered when he has one specific thing to ask or tell
  them (for example a judged offering) and that thing has not already been used;
  there is a **one-letter-a-day** cap. The tool also waits until an SMTP relay is
  configured, so it never spends the daily letter on an undelivered outbox file.
  Composing is one short model call with a grounded template fallback; the
  letter is saved under `data/outbox/` and, when a relay is configured,
  delivered. The Mail window shows his address, the consent list and the outbox.
- **Doomscrolling at the internet cafe.** `doomscroll` walks him to the cafe,
  asks YouTube for a short feed seeded by his open question or a random topic,
  and holds him there for a session of five clips. The Videos window plays the
  feed with thumbnails and an embedded player. The session blocks the next
  thought, so it is a real time sink; boredom falls for a moment, anxiety rises,
  and the repetition model makes doing it again cost mood. Fifteen-minute
  cooldown, four sessions a day. TikTok's search page is not usable without its
  app API, so the live source is YouTube.
- **Grounded thinking.** Every thought gets a live observation: the time, the
  Neon Rain zones, and what is actually visible with distance and direction.
  The prompt says outright that he is the only living creature in the district
  and that only machines (the unmanned tram, vending machines, lights, signs)
  and the rain move. A post-think grounding pass then refuses invented
  creatures, people, weather or machines unless they appear in the world, a
  reading or a memory. Rain is always allowed (it is the district's weather)
  and the tram may be called a train once he has seen it.
- A fake brain that is weighted by the creature's emotions, so it works with no
  AI installed. It mixes travel with in-place actions (`think`, `listen`,
  `wait`, `dance`, `stretch`), reads the web, forages and sleeps; after a move
  it deliberately favours staying put for a turn.
- **Movable windows instead of a fixed side panel.** The left side is now a slim
  rail: **Now**, **Offerings**, **Journal**, **Writings**, **Library**, **Mail**,
  **Videos**, **Memory**, **Preferences** and **Admin** open as floating windows
  you can drag by the header and close with the ×. Their position and open/closed
  state survive a reload, and the rail buttons reopen them. The world gets the
  rest of the screen.
- **One new want per real day, stacked.** Unresolved wants stay on the shelf, so
  more than one can be active at once. Each has a specific request, a short
  reason, and a **Mark resolved** box: write what you did to solve it, and the
  note goes with the want into the **Library**.
- **A Library.** Completed wants and compressed spans of his life share one
  archive window and `/library` page. Each completed want keeps the note that
  resolved it; every 24 in-world days become one compressed entry.
- **Compacted journal.** At the end of each in-world day the journal is reduced
  to one daily summary. After 24 of those daily summaries, they are compressed
  into a single 24-day archive entry in the same Library.
- An optional Ollama brain with output validation and fake fallback. The mode
  comes from `PINO_BRAIN=fake|auto|ollama` at startup, or the chip in the HUD
  (`POST /api/admin/brain`). By default the server probes Ollama once. Auto stays
  auto: a busy or unreachable model falls back for that think, then retries after
  a 30-second cooldown instead of latching onto the fake brain.
- **A Pino-style felt model.** A new move gives a small lift; a setback weighs
  7.5× more. Repeating the *same exact thing* with nothing changed earns
  nothing, then turns into a rut and lowers mood. Looking at different things,
  walking in different directions, or doing the same thing after the world has
  changed is variety, not repetition: it may tire the action a little but never
  takes mood away. Energy fades toward a baseline instead of only draining.
- Emotion, mood, energy, action lockouts, newsletters, and a live HUD in movable
  windows for **Now**, **Offerings**, **Journal**, **Memory**,
  **Preferences** and **Admin**.
- **Preferences, earned not assigned.** The Preferences window ranks the
  memories he holds most strongly and returns to most often, plus the actions he
  actually chooses most. Both lists start empty and fill only as he lives.
- **A narrator's summary.** The top of the Now window reads like a short dispatch:
  **right now**, **why he is there**, **where things stand**, **what he means to
  do** and **what changed lately**. It is built from live state and the last
  journal window, so it updates as he moves rather than being a technical status
  line.
- A **Journal** that keeps the per-decision detail out of sight and writes one
  summary every 15 minutes (written by the model, or from a template when the
  model is off), with stats and a mood sparkline. Stored in
  `data/journal.json`.
- **A mind, not a fact table.** Three sections of first-person memory:
  **what I remember** (opinions, things that mattered, people), **what I've
  worked out** (skills) and **what the world lets me do** (tools). He starts
  with **no memory at all**: every line has to be made from what he does, reads,
  keeps and sorts out while asleep. The Memory window shows the sections, today's log,
  strength, uses and age.
- **Sleep and rewriting.** Every in-world day he logs what happened. At 23:00
  in-world he sleeps: the model reads the day and his current mind and returns
  at most three changes — sharpen a line, add one, or let something go. With
  Ollama off, a local template does the same from the day's pattern. The
  markdown files under `data/` are the readable version of the same store.
- **Forgetting.** Strength halves every 21 days without reinforcement; a line
  read once is gone in about six weeks, while a recalled one lasts months. A
  section holds 24 lines, one word owns at most four and a word pair at most
  two, and a new line has to beat the weakest one. Nothing is protected: every
  line is learned and every line can fade. Admin has **Sleep now** and
  **Age memory 2 weeks**.
- Web readings are turned into **one first-person thing he will remember**,
  not an encyclopedia definition. At the internet cafe he searches the public web
  (Bing's RSS result page), reads the first useful page, and falls back to a
  snippet or Wikipedia summary if a page will not open. A `quote` is kept only
  when it matches the page word for word, as provenance. The tool has a
  90-second cooldown, so a reading is a decision rather than a habit; the
  distiller can name one follow-up page and a thread stops at three.
- **Writing.** A `write` action produces a short piece (note, story, poem or
  essay), grounded in what he can see, remember and wonder about. It is saved as
  a markdown document under `data/writings/` with his own 0–1 “love” score. The
  pieces he likes most are posted to `/writings` and shown in the **Writings**
  window; the rest stay in the notebook as drafts.
- **Creation and a fake economy.** The creature can `create` a small SVG piece,
  `sell` it (which queues an approval in the Admin tab) and `buy` a berry,
  ribbon, stamp or scarf. A ledger with per-purchase, per-day and lifetime caps
  backs every spend. Prices are simulated: there is no payment credential in
  the server. A listed piece can be bought by the simulated buyer, or by you
  from the Admin window for testing, and a sale becomes its own journal card. The
  market is deliberately not part of the main viewing experience.
- **A rigged CC0 humanoid body by default** (`assets/creature/quaternius-walker.glb`)
  with the Quaternius Universal Animation Library
  (`assets/creature/universal-animation-library.glb`): `Idle_Loop`, `Walk_Loop`,
  `Jog_Fwd_Loop`, `Interact` (eat/forage/drink), `Sitting_Idle_Loop` (rest) and
  `Dance_Loop`. Both are CC0; see `assets/creature/README.md`. `?body=kiwi`,
  `?body=humanoid` and `?body=blob` remain procedural alternates. The loader
  prefers the clip names in `CREATURE.model.clips` (`src/config.js`); an unknown
  `?body=` logs a warning and falls back to the default walker.
- **Needs and food.** Hunger, rest and curiosity rise with real time and drive
  the choice. Forage a berry bush, carry berries in the inventory, eat when
  hungry (eating when full still consumes the berry), drink at the puddle, and
  sleep at night. Needs, inventory and harvest state survive a restart.
- **Offerings instead of chat.** A visitor leaves one sentence, it spawns on
  reachable ground 8–20 m away, and the creature has to come across it. When he
  finds it he walks over, inspects it and returns a verdict: kept or let go.
  Kept offerings become permanent coloured crystals; standing (new face,
  someone he knows, a familiar face, one of his own) is earned only by kept
  offerings and can never be bought. Daily caps rise with standing.
- **A day clock with rain grades.** One real hour is one in-world day. A fresh
  district opens at 21:00 in deep-night rain and cycles through pre-dawn
  drizzle, an overcast grey-blue day, amber smog dusk and neon dusk. Light,
  sky gradient, fog, environment strength, neon glow and the HUD clock follow
  it; the think interval does not.
- **An in-page world editor.** `?edit=1` places, moves, rotates and scales
  props, edits tags/affordances/colliders, and saves `world/world.json` through
  a loopback-only admin route.
- **No two-way chat.** The Talk box and `/api/message` were removed in M8;
  the page narrates (journal entries, verdicts, the "right now" line) and the
  interaction is the offering.
- A light, soft-game UI by default; `?theme=dark` keeps the original dark look.

## API

The viewer uses these; they are also the debug surface (there is no
`window.pino`):

- `GET /api/stream` — SSE: `state` about once a second, `motion` at the world
  rate only while moving, `offerings` per connection, `journal`, `memory`,
  `writings`, `library` and `videos` when those stores change.
- `GET /api/state` — first-paint snapshot plus journal and memory.
- `GET /api/world` — the validated world manifest (areas with levels, portals, props, tags).
- `GET /api/offerings` — your offerings, standing, caps and world markers; sets
  the visitor cookie on first visit.
- `POST /api/offering` `{text}` — leave an offering (rate-limited by standing).
- `GET /api/journal`, `GET /api/memory` — the mind, sections and today's log.
- `GET /api/writings` — drafts and posted pieces; `GET /writings` is the public
  reading page.
- `GET /api/library` — completed wants and 24-day archive entries;
  `GET /library` is the public archive page.
- `POST /api/wants/resolve` `{id, note}` — mark a want resolved with the note
  describing what was done.
- `POST /api/message` — **removed in M8**; returns 404. Use offerings instead.
- `POST /api/memory/ask` `{q}` — recall and reinforce matching memories.
- `GET /api/memory/recall?q=…&limit=3` — the same matcher, diagnostic.
- `POST /api/world/lookup` `{topic}` — read a page now (admin listener only).
- `GET /api/created/<id>.svg` — the generated art for one creation.
- `POST /api/market/buy` `{id}` — a visitor buys one listed piece (fake money).
- `POST /api/admin/approval` `{id, decision}` — `approve` or `reject` a listing.
- `GET /api/config` — read the live sliders. `POST /api/config` is admin-only
  (admin listener, loopback).
- `POST /api/admin/action` `{action}` — `think`, `flush-journal`, `news`,
  `lock`, `age-memory`, `clear-journal`, `reset-tuning`, `act`, `save`,
  `reset`, `sleep`, `hungry`, `time`, `offer-test`, `inspect-offering`. `act`
  takes `{act, target}`; `time` takes `{minutes}`.
- `POST /api/admin/offering` `{id}` — remove an offering.
- `POST /api/admin/world` `{world}` — validate, write and hot-swap the manifest.
- `POST /api/admin/memory` `{id}` — let go of one memory.
- `GET /api/admin/fetch-log?limit=20` — what the creature has fetched.
- `GET /api/admin/mail` — his address, the permitted recipients and the outbox.
- `POST /api/admin/mail/recipient` `{name,address,note,consent:true}` — allow one
  person to receive letters.
- `POST /api/admin/mail/remove` `{id}` — remove a permitted recipient.
- `POST /api/admin/mail/clear` — clear the outbox index (the `.eml` files stay).
- `POST /api/admin/brain` `{mode}`.

Admin routes are loopback-only; set `PINO_ADMIN_TOKEN` to require the
`X-Pino-Token` header as a second lock. They are a local authoring surface, not
real authentication.

## Files

- `src/config.js` — creature, actions, emotions, tuning. Start here.
- `src/scoring.js` — mood and repetition math, plus a load-time self-check.
- `src/state.js` — state, body, drift, locks, newsletters, reading, curiosity.
- `src/brain.js` — fake brain, Ollama client, prompt builder, validator.
- `src/journal.js` — journal buffer, stats, sparkline, summary prompt and
  template fallback.
- `src/memory.js` — memory entries, sections, caps, decay, recall and markdown.
- `src/mind.js` — the store, daily log, sleep consolidation and markdown files.
- `src/writings.js` — writing prompts, parsing, love scores and markdown docs.
- `src/mail.js` — the post-office tool: consent list, letter prompt/parser,
  outbox `.eml` files and optional SMTP delivery.
- `src/videos.js` — the doomscroll tool: YouTube result parsing, feed query,
  session offer/caps and saved-feed normalization.
- `src/library.js` — completed wants and 24-day archive entries.
- `src/economy.js` — ledger, goods, creations, approvals, fake market and SVG
  art.
- `src/sim.js` — the server-owned loop: world step, tick, think, read, learn,
  journal, decay, autosave, snapshot.
- `src/movement.js` — free-wander goal planning and the 10 Hz body step.
- `src/perception.js` — what he has seen: sight range, cone, discovery and seen-prop targeting.
- `src/needs.js` — hunger/rest/curiosity, forage/eat/drink/sleep and harvest.
- `src/physics.js` — pure walkable/collision math shared by server and client.
- `src/world-manifest.js` — manifest validation, tag resolution, offering spots.
- `src/world-build.js` — manifest → three.js scene, fallbacks and GLB loading.
- `src/camera.js` — drone/freecam controller.
- `src/clock.js` — one real hour = one in-world day.
- `src/narrative.js` — the narrator's five-part summary (right now, why, where
  things stand, what he means to do, what changed lately).
- `src/offerings.js` — offering store, perception, standing and caps.
- `src/judge.js` — the separate offering verdict call.
- `src/offering-ui.js`, `src/offering-markers.js` — the Offerings window and the
  crystals/golden arrow in the world.
- `src/editor.js` — `?edit=1` placement editor.
- `scripts/smoke.mjs` — real-server offering/restart smoke test.
- `scripts/pack-glb.mjs` — Node-stdlib helper that packs `.gltf` + buffers/images into one `.glb` (optional extension strip).
- `scripts/inspect-glb.mjs` — dependency-free GLB bounds, triangle and clip inspector.
- `src/persist.js` — atomic JSON files under `data/`.
- `src/fetch-page.js` - public-web page fetching and search for lookups; private hosts are refused.
- `src/tuning.js` — slider metadata, clamping and defaults.
- `src/world.js` — Three.js world and body builders.
- `src/viewer.js` — render-only HUD, SSE client, POST controls.
- `server.js` — static files, SSE and the HTTP API.
- `PLAN.md` — design, architecture, next steps.
- `PLAN-WORLD.md` — M7/M8 contract: walkable world, assets, freecam, offerings.
- `PLAN-WORLD-LOOK.md` — look/asset pass: audit, art direction, sourcing, phases, measured results.
- `assets/world/CREDITS.md` — licence, source and author for every world asset.
- `TODO.md` — the working backlog: UI, journal, learning, admin panel.

## Mail and consent

He can only write to addresses in `data/mail.json`. Add a person in the **Mail**
window only after they have asked to receive letters; the form records that
consent. The list is the allowlist, so the model never chooses an arbitrary
destination, and a removed recipient is refused at delivery time.

A letter is not a mood report. The tool is offered only while there is an unused
specific hook: a judged offering he wants to tell the recipient about. The hook
is turned into one direct question, the daily cap is one, and the model is told
to write only about that one thing. A generic "checking in" line is rejected
rather than sent.

The tool is also paused when no relay is configured. Otherwise the one daily
letter would be spent on a file in `data/outbox/` that never reaches anyone. The
Mail window says **no mail relay is configured** in that case. If a letter is
marked **saved to outbox**, it was recorded locally, not delivered. Set a relay
and restart the server:

```powershell
$env:PINO_MAIL_FROM = "wamdarius@your-domain.example"
$env:PINO_SMTP_HOST = "smtp.your-domain.example"
$env:PINO_SMTP_PORT = "465"          # implicit TLS
$env:PINO_SMTP_SECURE = "1"
$env:PINO_SMTP_USER = "wamdarius@your-domain.example"
$env:PINO_SMTP_PASS = "…"
```

Implicit TLS (usually port 465) is supported. STARTTLS on a plaintext port is
not implemented, and the server refuses to send a username and password over an
unencrypted socket unless `PINO_SMTP_INSECURE=1` is set for a local relay.

## Ollama

```powershell
ollama pull llama3.2:1b
$env:OLLAMA_ORIGINS = "http://localhost:8080,http://127.0.0.1:8080"
$env:OLLAMA_MODELS = "D:\Ollama\models"   # optional, keeps models off C:
ollama serve
```

Then start the server; it probes `127.0.0.1:11434` once and switches to `auto`
when Ollama answers. Set `CONFIG.brain.model` to your model. Without Ollama the
server starts on the fake brain. `PINO_BRAIN=fake` forces fake, and the HUD chip
cycles fake / auto / ollama at runtime. Once auto is selected it stays selected:
if a model call fails, that turn uses the fake brain and the next model attempt
is made after a short cooldown.

On Windows the `OllamaSetup.exe` installer needs admin rights. This machine runs
Ollama from the standalone zip instead, no elevation needed:

```
D:\Ollama\ollama.exe          # extracted from ollama-windows-amd64.zip
D:\Ollama\models\             # OLLAMA_MODELS
```

Both `OLLAMA_ORIGINS` and `OLLAMA_MODELS` are set as user environment
variables, and `D:\Ollama` is on the user PATH.

Because it is not a service, `ollama serve` has to be running before the page
can use it. Start it in a terminal and leave it open:

```powershell
ollama serve
```

The server stays on the fake brain if Ollama is not running, and the HUD chip
shows `auto` or `ollama` once it is. The browser never calls Ollama directly,
so `OLLAMA_ORIGINS` is only needed if you also want to poke the API from dev
tools.

### What the fake brain does and does not learn

Fake mode is a real simulation, not a frozen demo: he still acts, forages,
sleeps, keeps or lets go of offerings, and the template sleep pass still turns
a repeated day into a memory and a skill. But the parts that need a language
model are off: web pages are fetched without being distilled into a memory, and
sleep does not ask a model to rewrite his mind. Turn the brain to `auto` with
Ollama running and those two paths start writing new first-person memories.
Nothing is lost by turning it off in between; the state is saved either way.
