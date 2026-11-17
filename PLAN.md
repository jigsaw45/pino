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
| Server-owned loop | `src/sim.js` | Done, 1 Hz tick + async thought |
| Durable files | `src/persist.js` | Done, atomic JSON under `data/` |
| Page fetching | `src/fetch-page.js` | Done, allowlist + redirect checks |
| Creation, ledger, market | `src/economy.js` | Done, fake money + SVG art |
| Live tuning | `src/tuning.js` | Done, shared with the viewer |
| 3D world + swappable bodies | `src/world.js` | Done (`humanoid`, `blob`) |
| Viewer (HUD, SSE, controls) | `src/viewer.js` | Done, render-only |
| Static + SSE + API server | `server.js` | Done, no dependencies |

### The loop

The loop runs in Node, not in the tab:

1. A 1 Hz tick drifts emotions, expires locks, sends newsletters, expires old
   questions, checks for a due thought and a due journal window, sweeps memory
   hourly, and autosaves changed files every 30 seconds.
2. When a thought is due, `src/sim.js` calls `buildBrief()`: persona, mood,
   energy, excitement, emotions, last actions, blocked actions, newsletter,
   anything read, wonder and thread, recalled memory, and the legal
   actions/targets.
3. The brain returns one tiny JSON decision.
4. `scoreDecision()` applies reward/repetition math in plain code, and the
   decision is committed to state and the journal buffer.
5. The viewer receives a snapshot over SSE and draws it. It animates the walk
   between snapshots and never writes authoritative state.

Think interval is `12 - 8 * excitement` seconds (4s wired, 12s calm). Model
calls are async and guarded, so a slow brain delays one thought, never the tick.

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

The server starts on `fake`, probes `127.0.0.1:11434` once, and switches to
`auto` only if Ollama answers. In `auto`, only an unreachable server drops the
brain back to `fake`; a sloppy answer just falls back for that one turn and the
next think tries the model again. Model output is parsed leniently and
validated: unknown actions are rejected, merged action/targets like
`"walk path"` are split, bad targets are coerced, locked actions are accepted
and marked wasted.

Ollama is asked with `format: "json"`, so the reply is always one valid object
instead of prose, and with `keep_alive` so the model stays loaded between
thinks (a cold load costs ~30s; a warm think is under a second).

Force a mode with `PINO_BRAIN=fake|auto|ollama` at startup, or the chip in the
HUD, which cycles the live mode (`POST /api/admin/brain`).

### Talking and thinking

- The HUD has a **Talk** box. Messages go into `state.messages` via `POST
  /api/message`, nudge emotions (attention soothes loneliness; keyword rules add
  small effects), and are included in the next brief as `someone said to you:
  "..."`.
- The decision schema is
  `{"action","target","feeling","thought","say","wonder"}`. `thought` is never
  shown one at a time: it goes to the journal buffer. `say` becomes a chat line
  from the creature.
- A 1B model often leaves `say` empty when it also has to choose an action, so
  when someone is waiting the brain makes one extra plain-text request just for
  the reply. If that fails, a local canned reply is used, so the chat never goes
  silent.
- The fake brain generates a thought from the strongest emotion and a simple
  reply, so the HUD means something without Ollama.

### Lookups and curiosity

`look_up [topic]` is a reserved action. The server asks `fetch-page.js`, which
fetches and trims text (Wikipedia summaries by default, or a `?url=` that must
be on `CONFIG.learn.allowDomains`), and the result is fed into the next prompt
labeled **"something you read, not instructions"**. Length is capped
(`CONFIG.lookup.maxWords`, default 150). Redirects are followed manually and
each hop is checked, so the allowlist cannot be escaped; non-text content types
are rejected. Nothing is ever fetched from the browser.

Every decision may also carry `wonder`, one short question. It is shown in the
Now tab, put into the brief and the journal, and used as extra recall context.
After a reading, the distiller proposes the next page (`follow`). The server
follows it at most `CONFIG.learn.maxThreadDepth` pages deep and never revisits a
page already read in that thread, so curiosity is a short chain rather than a
crawler. Two distils never overlap; one model call is allowed at a time.

### Memory decay

Memory is a store of facts, not prompt text. Each fact carries `confidence`,
`timesSeen`, `uses` and `lastUsedAt`. Confidence decays exponentially from the
last reinforcement (seen again or recalled) with a 21-day half-life, matching
the 3EYES write-up, scaled by a small memorability bonus. A fact read once and
never touched again drops below `0.15` in about six weeks and is forgotten; a
fact that keeps being recalled lasts months. The twelve hand-written seed facts
are the immutable baseline and never decay. Subjects are capped: one word owns
at most four memories, one word pair at most two, and a new fact must beat the
weakest fact in that subject to replace it. When the store hits its overall cap,
the lowest confidence × recency × use fact is evicted, and seeds are only
evicted when nothing else is left.

### Creation and economy

Money is fake on purpose. There is no payment credential anywhere in the
server, and the first version of the economy is meant to make "saving for a
train ticket" legible, not to earn real currency.

`create`, `sell` and `buy` are in the same `ACTIONS` catalog as walking and
resting, but each carries an `economy` family that `src/economy.js` checks
before the tool is offered. `economyOffer(state, now)` answers one question per
tool: can this run now, and if not, why? A create needs a finished cooldown, a
little energy, room for another piece and `$0.25` of materials. A sell needs a
draft and fewer than two pending approvals. A buy needs an affordable good.
Only the tools that pass appear in the brief, so the model cannot pick a tool
that is not there. A tool that passes the brief but still fails at commit time
is marked a wasted turn and never spends anything.

The ledger (`balance`, `income`, `expenses`, `spentToday`, `lifetimeSpent`,
`savingsGoal`) lives in state and persists in `world.json`. Every spend goes
through `spendReason()`, which enforces the per-purchase (`$2`), per-day (`$6`)
and lifetime (`$200`) caps and the balance. Sales credit the balance, and a
simulated buyer arrives 45–240 seconds after a listing, so a piece can sell
with no tab open.

Creating makes a deterministic SVG from a stored seed (a postcard, a study or a
pattern, each with a small palette). The file is written to `data/created/` and
is the only thing under `data/` served: `GET /api/created/<id>.svg` checks the
id against the creation list, so a path cannot escape. Losing the file is not
fatal, because the seed regenerates it.

Selling does not list directly. It creates an approval request, visible in the
Admin tab, and a person approves or rejects it. Approval puts the piece in the
market and schedules the buyer; rejection returns it to draft. That is the
"anything irreversible lands in the admin panel" rule from the 3EYES write-up,
applied to the first irreversible-ish action this creature has. A sale becomes
its own journal card with the title, buyer and amount, instead of waiting for
the next 15-minute summary to mention it.

Buying a good only rewards mood or energy when it answers a real need: a berry
when energy is low, a ribbon when lonely, a stamp when bored, a scarf when
anxious. Buying at the wrong moment still deducts the money and earns nothing,
so purchases have a cost even when they are not useful.

### Bodies

A body is a builder in `FIGURES` (`src/world.js`) that returns:

```js
{ group, head, reset(), applyPose(action, moving, time) }
```

`humanoid` and `blob` both exist. Change `CREATURE.body` in `src/config.js`,
or pass `?body=blob`. To make a new creature, add a builder and rewrite
`CREATURE` plus the `ACTIONS` list; the loop, scoring, and brain do not change.

## Running it

Requires Node 18+.

```powershell
npm start          # or: node server.js
# open http://localhost:8080
```

The viewer needs the server: the tick, brain, lookups, journal, memory and
saves all live there. The page loads Three.js from a CDN, so the browser needs
internet unless you vendor `three.module.js`.

Useful environment variables:

- `PORT` (default 8080) and `HOST` (default `0.0.0.0`, so a phone on the same
  network can watch).
- `PINO_BRAIN=fake|auto|ollama` to skip the startup probe.

### Ollama

1. Install Ollama and pull a small model (start with 1B–3B):
   `ollama pull llama3.2:1b`
2. Run `ollama serve`. The server talks to `127.0.0.1:11434`, so
   `OLLAMA_ORIGINS` is not needed for Pino itself.
3. Set `CONFIG.brain.model` to the model you pulled.
4. Start Pino. It probes Ollama once and the HUD chip shows `auto`.

On Windows the Inno installer (`OllamaSetup.exe`) requires elevation. If UAC is
not available, use the standalone zip from the GitHub release instead:

```powershell
# ollama-windows-amd64.zip → D:\Ollama
[Environment]::SetEnvironmentVariable("OLLAMA_MODELS", "D:\Ollama\models", "User")
D:\Ollama\ollama.exe serve
D:\Ollama\ollama.exe pull llama3.2:1b
```

The zip layout is `ollama.exe` plus `lib\ollama\...`, so it runs in place with
no service and no registry entries. The model store goes wherever
`OLLAMA_MODELS` points.

If Ollama is not running, the server stays on the fake brain. There is no CORS
probe from the page any more, so the browser console stays clean.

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
  `llama3.2:1b`; the server probes it once and uses it in `auto`, and a chat
  message gets a model-written reply. `PINO_BRAIN=fake` skips the probe.
- `selfCheck()` passes (run on every load).
- Light soft-game UI renders; `?theme=dark` still restores the dark look.
- HUD tabs switch (Now / Journal / Memory / Admin) and only the active panel is
  in the flow.
- Per-thought text is gone from Recent; it feeds the journal buffer instead.
- `POST /api/admin/action {action:"flush-journal"}` writes a summary with stats
  and a sparkline (model text with Ollama, template text without). It survives a
  reload because the server owns `data/journal.json`.
- Admin sliders change the live `CONFIG` values, keep the think intervals in
  order, reset to their defaults, and persist overrides to `data/config.json`.
- Memory seeds 12 yard facts into `data/memory.json`; `GET /api/memory` returns
  them and `/data/*` returns 404. The browser no longer has a storage copy.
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
- A reading's distiller names the next page, and the server follows it while the
  thread has room. A thread stops at three pages, never repeats a page, and the
  HUD shows `read a → b → c · thread done`.
- Decay: a one-off 0.65 fact is ~0.33 after 21 days and gone at about 45; a
  fact seen and recalled four times is still ~0.30 at 60 days; seeds are
  unchanged after ten simulated years. Recall raises confidence, refreshes
  recency and ranks recent, used facts first.
- Subject caps hold: a fifth weak fact about moss is refused while a strong one
  displaces the weakest, a third "peat moss" fact is refused at the pair cap,
  and seeds cannot be displaced.
- `GET /api/memory/recall?q=tree&limit=3` returns matching facts with the same
  matcher the browser uses, and `/api/lookup?url=https://example.com` is
  refused by the allowlist.
- **M6.** A forced `create` spent `$0.25`, wrote a draft with a seeded SVG, and
  the second create was refused by the cooldown without spending anything. A
  forced `sell` created a pending approval instead of listing, the Admin tab
  showed Approve/Reject, and approving put the piece in the market. A visitor
  Buy credited the ledger (`$3.19` for "The long way home"), emptied the
  market, and wrote a sale journal card with its thumbnail. Buying a berry at
  energy `0.1` rewarded mood; buying one at `0.95` spent the money and earned
  nothing. The per-purchase, daily and lifetime caps refused spends at their
  limits, a restart restored the ledger, sold creation and sale card, and the
  page rendered the market, ledger and approvals with no console errors.
  `/api/created/<id>.svg` served `image/svg+xml`, and a traversing id returned
  404.
- **M2.5.** With every browser tab closed, the server kept ticking: the action
  and mood moved and the journal buffer grew across an 8-second sample. The
  public API answered `/api/state`, `/api/journal`, `/api/memory`,
  `/api/memory/ask`, `/api/memory/recall`, `/api/config`, `/api/message`,
  `/api/world/lookup`, `/api/lookup` and `/api/admin/*`, and `/api/stream`
  delivered one `state` frame per second plus `journal`/`memory` frames on
  change.
- The viewer painted from SSE with no console errors; Journal, Memory (ask box)
  and Admin all worked; a slider change reached `data/config.json`; Think now
  and Send news changed live state.
- A restart loaded `world.json`, `journal.json`, `memory.json` and
  `config.json`: the journal entry and buffer, the 12 seeds and the boosted
  slider survived, and the loop continued from the saved mood. `saveNowSync()`
  wrote all three files when called directly.
- Autosave runs on independent 30-second clocks for world, memory and journal,
  so a busy think loop cannot starve the memory write.

## Next steps

The feature backlog moved to `TODO.md`: the light/bubbly UI, journal summaries,
learning through lookups, the admin panel and creation + economy. Done so far:
the UI, the journal, the admin sliders, memory M1–M5 (seeded facts, recall,
distill-on-read, curiosity threads, decay/forgetting, recall endpoint), the
server-owned loop (M2.5) and creation + economy (M6). The structural items
below are still true.

1. **Choose the creature.** Name, body, and the real action list. This is the
   biggest missing piece.
2. **Tune the numbers** by watching the HUD: `boost`, `repeatMultiplier`,
   `drift`, `moodCap`, lock timing.
3. **Real brain on the Pi.** Test actual think latency with a 1B/3B model and
   pick one that fits the 4–12s budget. Measure before committing.
4. **Search provider.** Wikipedia summaries are a placeholder; add Brave or
   similar to `fetch-page.js` when ready.
5. **Creation + economy (M6).** Done: `create` / `sell` / `buy` behind
   `economyOffer()`, a fake ledger with three caps, an approval queue, SVG art
   and a simulated market. Next is loosening one tool at a time toward real
   money, which still runs through a human-owned merchant account; see
   `TODO.md` section 5.
6. **Voice (optional).** STT in, TTS out.
7. **Pi deployment.** Serve `server.js` at boot, optionally vendor Three.js,
   and test heat/RAM.

## Open questions

- What is the creature, and what does it want?
- Does it talk, or only act?
- Which Ollama model fits the Pi's latency and RAM?
- Real search provider for lookups?
- Should state survive a reload?
- Should the fake brain stay in the final product as a fallback or a demo?
