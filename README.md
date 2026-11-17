# Pino

A small autonomous creature in a 3D browser world, with an AI brain that picks
what it wants to do. The body is a placeholder; the emotion and behavior
framework is the point. See [PLAN.md](./PLAN.md) for the full design and next
steps.

## Run

```powershell
npm start
# open http://localhost:8080
```

Node 18+ is needed for the local server. The page itself is plain ES modules
and loads Three.js from a CDN.

The server runs the creature. `http://localhost:8080` is only a viewer: it
receives snapshots over SSE and draws them. Close every tab and the day
continues; reopen one and it catches up.

Runtime files are created on first run under `data/` (gitignored):

- `world.json` — position-free state: emotions, energy, messages, reading,
  locks, wonder, the current action.
- `journal.json` — finished summaries plus the raw window not yet summarized.
- `memory.json` — every fact, plus the decay sweep time and forgotten count.
- `created/` — generated SVG art, one file per piece.
- `config.json` — slider overrides.

World state is written when it changes, at most every 30 seconds, and once on
shutdown. A hard kill can lose under 30 seconds of mood drift and raw journal
buffer, never a finished summary or a fact.

## What you get

- **A server-owned simulation.** Node ticks once a second, schedules thoughts
  (every 4–12 seconds depending on excitement), drifts emotions, expires locks,
  sends newsletters, flushes the journal, decays memory and saves to disk. The
  browser cannot pause it and holds no authoritative state.
- A fake brain that is weighted by the creature's emotions, so it works with no
  AI installed.
- An optional Ollama brain with output validation and fake fallback. The mode
  comes from `PINO_BRAIN=fake|auto|ollama` at startup, or the chip in the HUD
  (`POST /api/admin/brain`). By default the server probes Ollama once.
- Emotion, mood, energy, repetition penalty, action lockouts, newsletters, and
  a live HUD split into **Now / Journal / Memory / Admin** tabs.
- A **Journal** that keeps the per-decision detail out of sight and writes one
  summary every 15 minutes (written by the model, or from a template when the
  model is off), with stats and a mood sparkline. Stored in
  `data/journal.json`.
- **Memory** as its own store: facts with a topic, source, confidence, uses and
  age, kept in `data/memory.json`. It starts with a dozen hand-written facts
  about the yard. Only facts matching what the creature is doing, wondering
  about or what you just said are injected into the brief, labelled as memory
  and not instructions. The Memory tab lists them, shows how sure it is and when
  it last used them, and can answer "what do you know about X?".
- **Forgetting.** Facts fade exponentially when they are not seen again or
  recalled: the half-life is 21 days, so a fact read once is gone in about six
  weeks, while one that keeps coming up lasts months. The hand-written yard
  facts are the baseline and never fade. A subject holds only so much: one word
  owns at most four facts and a word pair at most two, and a new fact has to
  beat the weakest one to take its slot. The Admin tab has an "Age memory 2
  weeks" button for testing this without waiting.
- Web lookups performed by the server, fed back as "something you read, not
  instructions". After each reading one extra model call distils it into one or
  two short facts, which are stored with the page as their source. A `quote` is
  kept only when it matches a full sentence in the page word for word. The tool
  has a 90-second cooldown, so a lookup is a decision rather than a habit. The
  distiller can name one follow-up page; a thread stops at three pages and never
  revisits.
- **Creation and a fake economy.** The creature can `create` a small SVG piece,
  `sell` it (which queues an approval in the Admin tab) and `buy` a berry,
  ribbon, stamp or scarf. A ledger with per-purchase, per-day and lifetime caps
  backs every spend. Prices are simulated: there is no payment credential in
  the server. A listed piece can be bought by a visitor in the Now tab or by a
  simulated buyer, and a sale becomes its own journal card.
- Swappable 3D bodies: `?body=humanoid` (default) or `?body=blob`.
- A **Talk** box for sending messages to the creature, and a one-line "right
  now" status instead of one thought per decision.
- A light, soft-game UI by default; `?theme=dark` keeps the original dark look.

## API

The viewer uses these; they are also the debug surface (there is no
`window.pino`):

- `GET /api/stream` — SSE: `state` about once a second, `journal` and `memory`
  when those stores change.
- `GET /api/state` — first-paint snapshot plus journal and memory.
- `GET /api/journal`, `GET /api/memory`.
- `POST /api/message` `{text}` — talk to the creature.
- `POST /api/memory/ask` `{q}` — recall and reinforce matching facts.
- `GET /api/memory/recall?q=…&limit=3`.
- `POST /api/world/lookup` `{topic}` — read a page now.
- `GET /api/created/<id>.svg` — the generated art for one creation.
- `POST /api/market/buy` `{id}` — a visitor buys one listed piece (fake money).
- `POST /api/admin/approval` `{id, decision}` — `approve` or `reject` a listing.
- `GET|POST /api/config` — read or patch the live sliders.
- `POST /api/admin/action` `{action}` — `think`, `flush-journal`, `news`,
  `lock`, `age-memory`, `clear-journal`, `reset-tuning`, `act`. `act` takes
  `{act, target}`, so `create` / `sell` / `buy` can be forced for testing.
- `POST /api/admin/brain` `{mode}`.

## Files

- `src/config.js` — creature, actions, emotions, tuning, spots. Start here.
- `src/scoring.js` — mood and repetition math, plus a load-time self-check.
- `src/state.js` — state, drift, locks, newsletters, reading, curiosity.
- `src/brain.js` — fake brain, Ollama client, prompt builder, validator.
- `src/journal.js` — journal buffer, stats, sparkline, summary prompt and
  template fallback.
- `src/memory.js` — fact store, dedupe, topic matching, recall, decay and caps.
- `src/memory-seed.js` — the hand-written starting facts about the yard.
- `src/economy.js` — ledger, goods, creations, approvals, fake market and SVG
  art.
- `src/sim.js` — the server-owned loop: tick, think, read, learn, journal,
  decay, autosave, snapshot.
- `src/persist.js` — atomic JSON files under `data/`.
- `src/fetch-page.js` — allowlisted page fetching for lookups.
- `src/tuning.js` — slider metadata, clamping and defaults.
- `src/world.js` — Three.js world and body builders.
- `src/viewer.js` — render-only HUD, SSE client, POST controls.
- `server.js` — static files, SSE and the HTTP API.
- `PLAN.md` — design, architecture, next steps.
- `TODO.md` — the working backlog: UI, journal, learning, admin panel.

## Ollama

```powershell
ollama pull llama3.2:1b
$env:OLLAMA_ORIGINS = "http://localhost:8080,http://127.0.0.1:8080"
$env:OLLAMA_MODELS = "D:\Ollama\models"   # optional, keeps models off C:
ollama serve
```

Then start the server; it probes `127.0.0.1:11434` once and switches to `auto`
when Ollama answers. Set `CONFIG.brain.model` to your model. Without Ollama the
server runs on the fake brain. `PINO_BRAIN=fake` forces fake, and the HUD chip
cycles fake / auto / ollama at runtime.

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
