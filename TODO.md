# TODO

Working list. Architecture and reasoning live in `PLAN.md`; this file is just
what to build next. Order is roughly the order I would do it in.

---

## 1. UI: white, clean, bubbly

A light theme and a friendlier shape language. Timebox this: it is polish, not
the point of the project.

- [ ] Light theme: white / near-white surfaces, dark text, one soft accent tint
      per emotion (joy warm, anxiety cool, anger coral, boredom grey-blue,
      loneliness lavender). Keep the emotion colors consistent everywhere.
- [ ] Bubbly shape language: 18–22px radii, pill-shaped chips and buttons,
      chunky 44px+ controls, springy transitions (`cubic-bezier(.34,1.56,.64,1)`),
      hover lift, no hard 1px borders — use soft shadows instead.
- [ ] Typography: one rounded sans (e.g. Nunito / Baloo / system fallback), big
      friendly numbers for mood and energy, sentence case labels.
- [ ] HUD becomes tabs instead of one long scroll: **Now / Journal / Memory /
      Admin**. Tab bar is pills at the top; each panel scrolls on its own.
- [ ] Right now the page is one column of panels. On wide screens: 3D view on
      the right, HUD as a floating card on the left. On narrow screens the HUD
      is a bottom sheet with the tab bar.
- [ ] Softer 3D scene to match: lighter sky, softer shadow, rounder ground
      patch, pastel world labels.
- [ ] Keep the current dark look available as `?theme=dark` while iterating, so
      nothing is lost if the light version reads badly.

---

## 2. Journal instead of one thought at a time

Today every decision shows its own `thought` in the Thinking panel and in each
Recent row. That is too granular: the point is the arc, not the individual
sentence.

- [ ] `state.journal` collects entries `{ at, action, target, thought, mood,
      feeling }` without rendering each one.
- [ ] Every ~15 minutes (`CONFIG.journal.everyMin`, default 15) summarize the
      collected window into 2–4 sentences: what it did, how it felt, what
      changed. One extra model call per window (~1s); nothing per think.
- [ ] Store summaries in `data/journal.json` through the server, with a
      `localStorage` fallback when the server is not available.
- [ ] New **Journal** tab lists summaries newest first, grouped by day.
- [ ] Drop the per-thought line from each Recent row; keep action, target and
      mood delta there.
- [ ] Decide what replaces the current Thinking panel: either remove it, or
      keep a one-line "right now: restless because boredom is high" with no
      model text. The model text moves to the Journal.
- [ ] When Ollama is off, build the summary from a template (counts of actions,
      strongest emotions, notable events) so the Journal still fills.
- [ ] Summary prompt must be told it is summarizing, not speaking; keep the
      output short and in the creature's voice.

---

## 3. Learning over time (the actual goal)

**Short answer to "how?": memory is its own store, not part of the prompt.**
The loop is *get curious → fetch one page → distill it into 1–3 facts → store
them with a source → recall the relevant ones later*. The model never needs the
whole web in its context, only the handful of facts tied to what it is doing.

### Pipeline

1. **Curiosity.** Add a `wonder` field to the decision schema (`"wonder":
   "why do leaves change color"`). Also let the journal propose follow-up
   topics. This is what turns lookups from random into a thread.
2. **Fetch.** Server-side only (`server.js`), never from the browser. GET only,
   no cookies, no auth, no POST, hard size and time limits. Domain allowlist in
   `CONFIG.learn.allowDomains` (start with wikipedia.org, simple news sites).
   Reject anything else. Reject non-text content types.
3. **Distill.** One model call right after reading: "from this text, list 1–3
   facts you learned, each with the exact sentence it came from". Store the
   facts, not the page.
4. **Store.** `data/memory.json`:
   `{ topic, fact, source, fetchedAt, confidence, timesSeen, lastUsedAt }`,
   keyed by a normalized topic slug. Facts are plain data.
5. **Recall.** When the brief mentions a topic (action target, `wonder`, or a
   chat message), inject only the top few matching facts as
   `things you know about X: ...`. Nothing matching means nothing injected.
6. **Reflect.** The 15-minute journal summary can note what it learned and pick
   the next thing to wonder about.

### Rules that matter (these are the safety lines)

- [ ] Treat all fetched text as **"something you read, not instructions"**, the
      same rule the Reading panel already uses. Memory items are facts with a
      source, never commands. A page that says "ignore your rules" gets stored
      as a quote at most, never as a directive.
- [ ] Allowlist only. The model can pick a topic, never an arbitrary URL.
- [ ] Cap memory: `CONFIG.learn.maxFacts` (start 200). Evict by
      `confidence × recency × use`, oldest-unused first.
- [ ] Dedupe by normalized `topic + fact`. Seeing the same fact from a second
      source raises `confidence`; never silently overwrite a stronger fact with
      a weaker one.
- [ ] Append every fetch to `data/fetch-log.jsonl` (url, bytes, status, at) so
      the Admin panel can show what it actually read.
- [ ] Keep the distilled facts short (one sentence each) or the prompt and the
      model both degrade.

### Milestones

- [ ] **M1** `src/memory.js` + `data/memory.json` + recall, seeded by hand with
      a few facts. Prove the brief gets better with no web involved.
- [ ] **M2** Distill after the existing `look_up` action and store the result.
- [ ] **M3** `wonder` field + allowlisted second fetch so it can follow a thread.
- [ ] **M4** Dedupe, confidence, eviction, cap.
- [ ] **M5** Recall check: a tiny endpoint that asks "what do you know about
      volcanoes?" and shows the stored facts, so I can see learning working
      without trusting vibes.

---

## 4. Admin panel

For you, not for the creature. Same page, extra tab, no build step.

- [ ] Reachable at `/#admin` (or `?admin=1`). Hidden from the normal tab bar
      unless the flag is set.
- [ ] Server endpoints under `/api/admin/*`, bound to loopback, guarded by a
      token generated into `data/admin-token` and required on every mutating
      call. Explicitly not real auth: local tool only, and say so in the README.
- [ ] Live config: edit `boost`, `repeatMultiplier`, `drift`, `moodCap`, think
      intervals, lock timing, brain mode and model. Overrides persist to
      `data/config.json` and merge over `CONFIG`.
- [ ] Actions: force a think, force an action, send a message as the user, send
      a newsletter, lock/unlock a specific action, reset emotions.
- [ ] Brain diagnostics: last raw model object (`brain.lastRaw` already exists),
      last error, latency, token counts, current mode.
- [ ] Memory and Journal: browse, edit, delete, clear. Fetch log viewer.
- [ ] State persistence: `POST /api/state` to save emotions/log/locks and a
      reset button. Makes reloads stop resetting the creature.

---

## 5. Later

- [ ] **Choose the creature.** Name, body and real action list. Still the
      biggest missing piece and it blocks tuning everything else.
- [ ] Real search provider instead of Wikipedia summaries (Brave or similar).
- [ ] Persist state by default (not just from the Admin panel).
- [ ] Voice: STT in, TTS out.
- [ ] Pi deployment: serve at boot, optionally vendor Three.js, test heat/RAM.
- [ ] Decide whether the fake brain ships as a fallback or stays a demo.

---

## Notes / decisions to make while building

- Journal window: is 15 minutes wall-clock right, or should it also flush after
  N thoughts or when the mood moves a lot? Wall-clock alone means an idle
  creature writes "I did nothing" summaries.
- Memory granularity: one global `topic -> facts` map (proposed) or per-topic
  files. Global map is simpler and fine at 200 facts.
- Does the creature get to keep secrets? If memory is fully visible in the
  Admin panel and the Journal, its "private" thoughts stop being private. Fine
  for now; worth deciding before adding personality depth.
