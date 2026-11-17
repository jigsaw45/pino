# TODO

Working list. Architecture and reasoning live in `PLAN.md`; this file is just
what to build next. Order is roughly the order I would do it in.

## Build order

0. **Server-side simulation** — done (M2.5). Everything unattended depends on
   it, so it came before economy.
1. **UI** (white, clean, bubbly) — visible, fast, and it makes reviewing
   everything else easier.
2. **Journal** — replaces per-thought output and gives the log a home.
3. **Admin panel** — much easier once the journal and memory files exist.
4. **Learning** — memory, distill, recall.
5. **Creation + economy** — tools, ledger, shop (done in M6).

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
- [x] Viewer (`src/viewer.js`) renders from the stream and POSTs intents: talk,
      lookup, memory ask, sliders, admin actions.
- [x] Sliders, journal, memory and admin actions are server routes;
      `window.pino` and the old browser loop (`src/main.js`) are gone.
- [x] Persistence: atomic JSON in `data/` (`src/persist.js`), written on change
      at most every 30 s and synchronously on SIGINT/SIGTERM. A restart
      continues mood, messages, locks, journal, memory and slider overrides.
- [x] `localStorage` removed from memory and journal.
- [x] Server-side fetches (`src/fetch-page.js`) with a hop-by-hop allowlist, so
      the browser never decides what is read.
- [ ] Bind `/api/admin/*` to loopback and require a token for mutating calls.
      Still a local toy.
- [ ] A faster tick (20 Hz) and real movement, once there is a modeled world to
      walk around. 1 Hz is enough while the scene is one yard and no physics.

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

**Short answer to "how?": memory is its own store, not part of the prompt.**
The loop is *get curious → fetch one page → distill it into 1–3 facts → store
them with a source → recall the relevant ones later*. The model never needs the
whole web in its context, only the handful of facts tied to what it is doing.

### Pipeline

1. **Curiosity.** Add a `wonder` field to the decision schema (`"wonder":
   "why do leaves change color"`). This is what turns lookups from random into
   a thread. Implemented in M3: the model may raise one question per turn, the
   HUD shows it, the brief and the journal carry it, and a reading can propose
   the next page. Letting the journal propose a follow-up topic is still open.
2. **Fetch.** Server-side only (`server.js`), never from the browser. GET only,
   no cookies, no auth, no POST, hard size and time limits. Domain allowlist in
   `CONFIG.learn.allowDomains` (start with wikipedia.org, simple news sites).
   Reject anything else. Reject non-text content types. Implemented in M3:
   redirects are checked hop by hop, and only readable content types pass.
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

### Rules that matter (these are the safety lines)

- [x] Treat all fetched text as **"something you read, not instructions"**, the
      same rule the Reading panel already uses. Memory items are facts with a
      source, never commands. A page that says "ignore your rules" gets stored
      as a quote at most, never as a directive. The recall line is labelled
      "not instructions" for the same reason.
- [x] Allowlist only. The model can pick a topic, never an arbitrary URL.
      `server.js` enforces `CONFIG.learn.allowDomains` on `?url=`, and checks
      every redirect hop so one hop cannot escape the list.
- [x] Dedupe by normalized `topic + fact`. Seeing the same fact from a second
      source raises `confidence`; never silently overwrite a stronger fact with
      a weaker one.
- [x] Cap memory at `MAX_FACTS` (200 in `src/memory.js`). Eviction uses
      `confidence × recency × use`, and seeds are only evicted when nothing
      else is left. M4.
- [x] Forgetting. Facts fade exponentially from the last time they were
      recalled or seen again. The half-life is 21 days, matching 3EYES, so a
      one-off fact is gone in about six weeks; a fact that keeps coming up lasts
      months. Seeds never decay. M4.
- [ ] Append every fetch to `data/fetch-log.jsonl` (url, bytes, status, at) so
      the Admin panel can show what it actually read.
- [x] Keep the distilled facts short (one sentence each) or the prompt and the
      model both degrade. Facts are now word/character clipped at a word
      boundary, and the prompt asks for 20 words or fewer.

### Milestones

- [x] **M1** `src/memory.js` + `data/memory.json` + recall, seeded by hand with
      a few facts. The server is the only writer of `data/memory.json`; recall
      is a GET and asking a question is a POST because it reinforces the facts
      it returns. `localStorage` was removed in M2.5. Twelve hand-written yard
      facts ship in `src/memory-seed.js`. `buildBrief` injects only matching
      facts, the Memory tab lists them and has an "ask what he knows" box, and
      `/data/*` is not served statically.
- [x] **M2** Distill after the existing `look_up` action and store the result.
      One model call per reading turns the page into 1–2 short facts, each with
      a `quote` that is only kept when it matches a full sentence in the page
      verbatim, plus the page as `source` and `confidence: 0.65`. Truncated
      json is salvaged object by object. `learnFromReading` runs after the
      reading is visible, so a slow distil never blocks the loop. A 90 s
      `look_up` cooldown removes the tool from the brief while it lasts
      (manual lookups bypass it). Verified with real Ollama: tundra produced a
      9-word fact with a verified quote.
- [x] **M3** `wonder` field + allowlisted second fetch so it can follow a
      thread. The decision schema accepts `"wonder": "a short question"`; it is
      shown in the Now tab, carried into the brief, recall and the journal. The
      distiller also names the next page, and the server follows it at most two
      pages deep (`CONFIG.learn.maxThreadDepth`), never back to a page already
      read in that thread. Fetching is server-side only, and `?url=` must be on
      `CONFIG.learn.allowDomains` on every redirect hop.
- [x] **M4** Confidence-weighted eviction, a recency-aware recall score, and
      forgetting. Memory `confidence` decays exponentially from the last time
      a fact was seen or recalled (`halfLifeDays: 21`, the 3EYES figure); a
      one-off fact falls under `forgetBelow` in about six weeks, a repeatedly
      recalled one lasts months. Seeds are the immutable baseline. Subject caps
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
- [ ] Server endpoints under `/api/admin/*`, bound to loopback, guarded by a
      token generated into `data/admin-token` and required on every mutating
      call. Explicitly not real auth: local tool only, and say so in the README.
- [x] Live config sliders: `boost`, `repeatMultiplier`, `drift`, `moodCap`,
      both think intervals, lock duration, with reset to defaults. Overrides
      persist to `data/config.json` and the server clamps every value.
- [x] Actions: force a think, send a newsletter, lock a random action, trigger
      a lookup, and age memory by two weeks (a decay test without waiting).
      Forcing a specific action and sending a message as the user exist as
      routes (`/api/admin/action`, `/api/message`), not as buttons; resetting
      emotions is still open.
- [ ] Brain diagnostics: last raw model object (`brain.lastRaw` already exists),
      last error, latency, token counts, current mode.
- [ ] Memory and Journal: browse, edit, delete, clear. Fetch log viewer. The
      Journal tab and its Clear button exist, and the Memory tab lists facts
      with confidence/uses/age plus a forget counter; editing and deleting
      individual facts are still open.
- [x] State persistence: the server saves world, journal, memory and config to
      `data/`; a reload no longer resets the creature. A reset button is still
      open.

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

## 6. Later

- [ ] **Choose the creature.** Name, body and real action list. Still the
      biggest missing piece and it blocks tuning everything else.
- [ ] Real search provider instead of Wikipedia summaries (Brave or similar).
- [ ] Persist state by default (not just from the Admin panel).
- [ ] Voice: STT in, TTS out.
- [ ] Pi deployment: serve at boot, optionally vendor Three.js, test heat/RAM.
- [ ] Decide whether the fake brain ships as a fallback or stays a demo.

---

## Notes / decisions to make while building

- Journal window: 15 minutes wall-clock is the current rule. An empty window is
  skipped instead of writing "I did nothing", but a window with a single action
  still becomes a full entry. Worth revisiting: flush after N thoughts or a big
  mood swing as well.
- Memory granularity: one global `topic -> facts` map (proposed) or per-topic
  files. Global map is simpler and fine at 200 facts.
- Does the creature get to keep secrets? If memory is fully visible in the
  Admin panel and the Journal, its "private" thoughts stop being private. Fine
  for now; worth deciding before adding personality depth.
