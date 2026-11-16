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

## What you get

- A fake brain that is weighted by the creature's emotions, so it works with no
  AI installed.
- An optional Ollama brain (`?brain=auto`) with output validation and fake
  fallback.
- Emotion, mood, energy, repetition penalty, action lockouts, newsletters, and
  a live HUD.
- Web lookups through `server.js`, fed back as "something you read, not
  instructions".
- Swappable 3D bodies: `?body=humanoid` (default) or `?body=blob`.
- A **Talk** box for sending messages to the creature, and a **Thinking** panel
  that shows the current thought and why.

## Files

- `src/config.js` — creature, actions, emotions, tuning, spots. Start here.
- `src/scoring.js` — mood and repetition math, plus a load-time self-check.
- `src/state.js` — state, drift, locks, newsletters, reading.
- `src/brain.js` — fake brain, Ollama client, prompt builder, validator.
- `src/world.js` — Three.js world and body builders.
- `src/main.js` — the loop and HUD.
- `server.js` — static files plus `/api/lookup`.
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
