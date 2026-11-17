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

Memory is written to `data/memory.json`, which is created on first run and
ignored by git. The browser keeps a `localStorage` copy so recall still works
when the server is not running.

## What you get

- A fake brain that is weighted by the creature's emotions, so it works with no
  AI installed.
- An optional Ollama brain (`?brain=auto`) with output validation and fake
  fallback. An explicit `?brain=fake` or `?brain=ollama` is respected.
- Emotion, mood, energy, repetition penalty, action lockouts, newsletters, and
  a live HUD split into **Now / Journal / Memory / Admin** tabs.
- A **Journal** that keeps the per-decision detail out of sight and writes one
  summary every 15 minutes (written by the model, or from a template when the
  model is off), with stats and a mood sparkline. Stored in `localStorage` for
  now.
- **Memory** as its own store: facts with a topic, source, confidence, uses and
  age, kept in `data/memory.json` and mirrored to `localStorage`. It starts with
  a dozen hand-written facts about the yard. Only facts matching what the
  creature is doing, wondering about or what you just said are injected into the
  brief, labelled as memory and not instructions. The Memory tab lists them,
  shows how sure it is and when it last used them, and can answer "what do you
  know about X?".
- **Forgetting.** Facts fade exponentially when they are not seen again or
  recalled: a fact read once is gone in about two weeks, while one that keeps
  coming up lasts months. The hand-written yard facts are the baseline and never
  fade. The Admin tab has an "Age memory 2 weeks" button for testing this
  without waiting.
- Web lookups through `server.js`, fed back as "something you read, not
  instructions". After each reading one extra model call distils it into one or
  two short facts, which are stored with the page as their source. A `quote` is
  kept only when it matches a full sentence in the page word for word. The tool
  has a 90-second cooldown, so a lookup is a decision rather than a habit.
- Swappable 3D bodies: `?body=humanoid` (default) or `?body=blob`.
- A **Talk** box for sending messages to the creature, and a one-line "right
  now" status instead of one thought per decision.
- A light, soft-game UI by default; `?theme=dark` keeps the original dark look.

## Files

- `src/config.js` — creature, actions, emotions, tuning, spots. Start here.
- `src/scoring.js` — mood and repetition math, plus a load-time self-check.
- `src/state.js` — state, drift, locks, newsletters, reading.
- `src/brain.js` — fake brain, Ollama client, prompt builder, validator.
- `src/journal.js` — journal buffer, stats, sparkline, summary prompt and
  template fallback.
- `src/memory.js` — fact store, dedupe, topic matching, recall, server sync.
- `src/memory-seed.js` — the hand-written starting facts about the yard.
- `src/world.js` — Three.js world and body builders.
- `src/main.js` — the loop, tabs and HUD.
- `server.js` — static files plus `/api/lookup`, `/api/memory` and
  `/api/memory/recall`.
- `PLAN.md` — design, architecture, next steps.
- `TODO.md` — the working backlog: UI, journal, learning, admin panel.

## Ollama

```powershell
ollama pull llama3.2:1b
$env:OLLAMA_ORIGINS = "http://localhost:8080,http://127.0.0.1:8080"
$env:OLLAMA_MODELS = "D:\Ollama\models"   # optional, keeps models off C:
ollama serve
```

Then open `http://localhost:8080/?brain=auto` and set `CONFIG.brain.model` to
your model. Without Ollama the page runs on the fake brain.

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

The page stays on the fake brain if it is not running, and the HUD switches to
`· ollama` once it is.
