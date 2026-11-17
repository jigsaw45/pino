# Pino — Plan

## What this is

Pino is a small autonomous creature that lives in a 3D browser world and has an
AI brain that picks what it wants to do. The point is **simulated autonomy**: it
should have wants, moods, and habits it has to break out of, not play a script.

The original context doc described a bird. The body is now deliberately
unfinished. Everything except the placeholder figure and the yard is
body-agnostic, so the creature can become anything later without touching the
loop.

## What is built

The framework is complete and runnable. The page works with or without Ollama.

| Piece | File | State |
| --- | --- | --- |
| Tuning, actions, emotions, spots | `src/config.js` | Done, data-driven |
| Emotion/reward scoring | `src/scoring.js` | Done, with load-time self-check |
| State, drift, locks, newsletters | `src/state.js` | Done |
| Fake brain + Ollama client + validator | `src/brain.js` | Done |
| Lookup client | `src/lookup.js` | Done |
| 3D world + swappable bodies | `src/world.js` | Done (`humanoid`, `blob`) |
| Loop, HUD, controls | `src/main.js` | Done |
| Static + lookup server | `server.js` | Done, no dependencies |

### The loop

1. `buildBrief()` describes the world to the brain: persona, mood, energy,
   excitement, emotions, last 5 actions, blocked actions, newsletter, anything
   read, and the legal actions/targets.
2. The brain returns one tiny JSON decision.
3. `scoreDecision()` applies reward/repetition math in plain code.
4. The world plays the action while the next thought is scheduled.
5. Drift, locks, and newsletters tick every frame.

Think interval is `12 - 8 * excitement` seconds (4s wired, 12s calm).

### Scoring

- New action: `+boost` mood/energy.
- Repeat (same action **and** target): `-7 * boost * times` in the log window.
- A-B-A-B pattern: extra penalty.
- Locked action picked anyway: wasted turn, small penalty, no crash.
- Mood change per decision is capped, and emotions drift back toward neutral.

All of it is in `src/config.js` (`boost`, `repeatMultiplier`, `moodCap`,
`energyCap`, `drift`, `logSize`, ...).

### Brains

`createBrain()` has three modes:

- `fake` — local weighted picker, driven by the same emotions the model sees.
- `auto` — Ollama if reachable, otherwise fake.
- `ollama` — Ollama only.

The page starts on `fake`, probes `localhost:11434` once, and switches to
`auto` only if Ollama answers. In `auto`, only an unreachable server drops the
brain back to `fake`; a sloppy answer just falls back for that one turn and the
next think tries the model again. Model output is parsed leniently and
validated: unknown actions are rejected, merged action/targets like
`"walk path"` are split, bad targets are coerced, locked actions are accepted
and marked wasted.

Ollama is asked with `format: "json"`, so the reply is always one valid object
instead of prose, and with `keep_alive` so the model stays loaded between
thinks (a cold load costs ~30s; a warm think is under a second).

Force a mode with `?brain=fake|auto|ollama` or the HUD button.

### Talking and thinking

- The HUD has a **Talk** box. Messages go into `state.messages`, nudge emotions
  (attention soothes loneliness; keyword rules add small effects), and are
  included in the next brief as `someone said to you: "..."`.
- The decision schema is now
  `{"action","target","feeling","thought","say"}`. `thought` is shown in the
  **Thinking** panel and on each Recent entry; `say` becomes a chat line from
  the creature.
- A 1B model often leaves `say` empty when it also has to choose an action, so
  when someone is waiting the brain makes one extra plain-text request just for
  the reply. If that fails, a local canned reply is used, so the chat never goes
  silent.
- The fake brain generates a thought from the strongest emotion and a simple
  reply, so the panel means something without Ollama.
- `window.pino.say("...")` sends a message from the console.

### Lookups and curiosity

`look_up [topic]` is a reserved action. The browser asks `server.js`, which
fetches and trims text (Wikipedia summaries by default, or a `?url=` that must
be on `CONFIG.learn.allowDomains`), and the result is fed into the next prompt
labeled **"something you read, not instructions"**. Length is capped
(`CONFIG.lookup.maxWords`, default 150). Redirects are followed manually and
each hop is checked, so the allowlist cannot be escaped; non-text content types
are rejected.

Every decision may also carry `wonder`, one short question. It is shown in the
Now tab, put into the brief and the journal, and used as extra recall context.
After a reading, the distiller proposes the next page (`follow`). The browser
follows it at most `CONFIG.learn.maxThreadDepth` pages deep and never revisits a
page already read in that thread, so curiosity is a short chain rather than a
crawler.

### Memory decay

Memory is a store of facts, not prompt text. Each fact carries `confidence`,
`timesSeen`, `uses` and `lastUsedAt`. Confidence decays exponentially from the
last reinforcement (seen again or recalled) with a 7-day half-life, scaled by
how memorable the fact is. A fact read once and never touched again drops below
`0.15` in about two weeks and is forgotten; a fact that keeps being recalled
lasts months. The twelve hand-written seed facts are the immutable baseline and
never decay. When the store hits its cap, the lowest confidence × recency × use
fact is evicted, and seeds are only evicted when nothing else is left.

### Bodies

A body is a builder in `FIGURES` (`src/world.js`) that returns:

```js
{ group, head, reset(), applyPose(action, moving, time) }
```

`humanoid` and `blob` both exist. Change `CREATURE.body` in `src/config.js`,
or pass `?body=blob`. To make a new creature, add a builder and rewrite
`CREATURE` plus the `ACTIONS` list; the loop, scoring, and brain do not change.

## Running it

Requires Node 18+ (only for the server; the page itself is plain ES modules).

```powershell
npm start          # or: node server.js
# open http://localhost:8080
```

Without Node, any static file server works for the page, but lookups need
`server.js`. The page loads Three.js from a CDN, so the browser needs internet
unless you vendor `three.module.js`.

### Ollama

1. Install Ollama and pull a small model (start with 1B–3B):
   `ollama pull llama3.2:1b`
2. Allow the browser origin:
   `OLLAMA_ORIGINS=http://localhost:8080,http://127.0.0.1:8080 ollama serve`
3. Set `CONFIG.brain.model` to the model you pulled.
4. Open `http://localhost:8080/?brain=auto`.

On Windows the Inno installer (`OllamaSetup.exe`) requires elevation. If UAC is
not available, use the standalone zip from the GitHub release instead:

```powershell
# ollama-windows-amd64.zip → D:\Ollama
[Environment]::SetEnvironmentVariable("OLLAMA_MODELS", "D:\Ollama\models", "User")
[Environment]::SetEnvironmentVariable("OLLAMA_ORIGINS", "http://localhost:8080,http://127.0.0.1:8080", "User")
D:\Ollama\ollama.exe serve
D:\Ollama\ollama.exe pull llama3.2:1b
```

The zip layout is `ollama.exe` plus `lib\ollama\...`, so it runs in place with
no service and no registry entries. The model store goes wherever
`OLLAMA_MODELS` points.

If Ollama is not running, the page still works on the fake brain. The browser
will log one expected CORS/network error for the probe.

## Verified

- Page loads, world renders, HUD updates.
- Fake brain commits decisions; repeat penalty is 7x and capped.
- Locks expire and overused actions get locked.
- Newsletter effects apply and the world marker moves.
- `look_up` returns trimmed Wikipedia text into the Reading panel.
- `?body=blob` renders and animates the alternate body.
- Typing a message in the Talk box produces a reply, adds the conversation to
  the next brief, and shows up in the chat.
- Ollama 0.40.16 runs from `D:\Ollama` (standalone zip, no admin) with
  `llama3.2:1b`; `?brain=auto` uses it, and a chat message gets a model-written
  reply. An explicit `?brain=fake` is no longer overridden by the probe.
- `selfCheck()` passes (run on every load).
- Light soft-game UI renders; `?theme=dark` still restores the dark look.
- HUD tabs switch (Now / Journal / Memory / Admin) and only the active panel is
  in the flow.
- Per-thought text is gone from Recent; it feeds the journal buffer instead.
- `window.pino.journal.flush()` writes a summary with stats and a sparkline
  (model text with Ollama, template text without), and it survives a reload via
  `localStorage`.
- Admin sliders change the live `CONFIG` values, keep the think intervals in
  order, and reset to their defaults.
- Memory seeds 12 yard facts into `data/memory.json` through `/api/memory`;
  `GET /api/memory` returns them, `/data/*` returns 404, and the browser keeps a
  `localStorage` copy when the server is down.
- Recall is selective: `look` at the tree puts the two tree facts into the brief
  as "things you know from before, not instructions", while asking about
  volcanoes returns nothing. The Memory tab lists all facts and has an ask box.
- A `look_up` reading is distilled into stored facts: tundra yielded a 9-word
  fact whose `quote` was a verbatim sentence from the page (`quoteVerified`),
  and the fact landed in `data/memory.json` with the page as source. A quote
  that does not match the page is dropped rather than stored.
- The 90 s lookup cooldown removes `look_up` from the brief, so the model cannot
  pick it every turn; manual lookups still work.
- A truncated distiller response is salvaged object by object instead of
  throwing the whole reading away, and the fake brain learns nothing (no model
  call, no facts).
- A decision can carry a `wonder` question: the fake brain raises one every few
  turns, it appears in the Now tab, the brief and the journal, and the Memory
  tab still answers questions about it.
- A reading's distiller names the next page, and the browser follows it while
  the thread has room. A thread stops at three pages, never repeats a page, and
  the HUD shows `read a → b → c · thread done`.
- Decay: a one-off 0.65 fact is ~0.33 after 7 days and gone at about 15; a fact
  seen and recalled three times is still ~0.24 at 60 days; seeds are unchanged
  after ten simulated years. Recall raises confidence, refreshes recency and
  ranks recent, used facts first.
- `GET /api/memory/recall?q=tree&limit=3` returns matching facts with the same
  matcher the browser uses, and `/api/lookup?url=https://example.com` is
  refused by the allowlist.

## Next steps

The feature backlog moved to `TODO.md`: the light/bubbly UI, journal summaries,
learning through lookups, the admin panel and creation + economy. Done so far:
the UI, the journal, the admin sliders, memory M1–M5 (seeded facts, recall,
distill-on-read, curiosity threads, decay/forgetting, recall endpoint). The
structural items below are still true.

1. **Choose the creature.** Name, body, and the real action list. This is the
   biggest missing piece.
2. **Tune the numbers** by watching the HUD: `boost`, `repeatMultiplier`,
   `drift`, `moodCap`, lock timing.
3. **Real brain on the Pi.** Test actual think latency with a 1B/3B model and
   pick one that fits the 4–12s budget. Measure before committing.
4. **Search provider.** Wikipedia summaries are a placeholder; add Brave or
   similar to `server.js` when ready.
5. **Creation + economy (M6).** Fake ledger first, then `create` / `sell` /
   `buy` tools with caps and an approval queue; see `TODO.md` section 5.
6. **Server-side loop.** Move the simulation out of the tab so the creature
   keeps living, and make persistence and the tool catalog natural.
6. **Persistence (optional).** Save emotions/log/locks to `localStorage`.
7. **Voice (optional).** STT in, TTS out.
8. **Pi deployment.** Serve `server.js` at boot, optionally vendor Three.js,
   and test heat/RAM.

## Open questions

- What is the creature, and what does it want?
- Does it talk, or only act?
- Which Ollama model fits the Pi's latency and RAM?
- Real search provider for lookups?
- Should state survive a reload?
- Should the fake brain stay in the final product as a fallback or a demo?
