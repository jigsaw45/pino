// The world loop lives here, on the server. The browser is only a viewer: it
// receives a snapshot over SSE and draws it. Closing every tab does not pause
// anything in this file.
//
// What runs on a 1 Hz tick: emotion drift, locks, newsletters, curiosity
// expiry, the next thought, the 15-minute journal window, memory decay and a
// 30-second autosave. The model calls themselves are async and guarded so a
// slow brain never stacks up turns.
import { ACTIONS, CONFIG, clamp01 } from "./config.js";
import { buildBrief, createBrain, fakeDecide, validateDecision } from "./brain.js";
import { excitementOf, scoreDecision, thinkInterval } from "./scoring.js";
import {
  activeLocks,
  applyNewsletter,
  applyReading,
  canFollow,
  createState,
  followThread,
  isLocked,
  lockRandom,
  makeNewsletter,
  pinoSay,
  receiveMessage,
  setWonder,
  startThread,
  threadHasRead,
  tickDrift,
  tickLocks,
  tickNewsletter,
  tickWonder,
} from "./state.js";
import {
  addFact,
  decayFacts,
  normalizeFact,
  recall,
  seedFacts,
} from "./memory.js";
import {
  addSummary,
  addSaleEntry,
  buildSummaryPrompt,
  makeWindow,
  recordEntry,
  templateSummary,
} from "./journal.js";
import { lookupTopic } from "./fetch-page.js";
import { readJson, writeJson, writeJsonSync } from "./persist.js";
import { applyTuning, resetTuning, tuningValues } from "./tuning.js";
import {
  applyApproval,
  applyEconomyIntent,
  creationArt,
  economySnapshot,
  hydrateEconomyState,
  isEconomyAction,
  saveCreationArt,
  sellListing,
  tickMarket,
} from "./economy.js";

const DAY_MS = 86400000;
const TICK_MS = 1000;
const AUTOSAVE_MS = 30000;
const MAX_MESSAGES = 12;

function isJournalEntry(entry) {
  return (
    entry &&
    typeof entry === "object" &&
    typeof entry.at === "number" &&
    typeof entry.text === "string"
  );
}

function finite(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

// A saved snapshot is plain JSON: trust the shape, not the types. Anything
// missing or wrong falls back to a fresh field instead of producing NaN mood.
function hydrateState(saved, now) {
  const base = createState(now);
  if (!saved || typeof saved !== "object") return base;

  const emotions = { ...base.emotions };
  for (const name of Object.keys(emotions)) {
    emotions[name] = clamp01(finite(saved.emotions?.[name], emotions[name]));
  }

  return {
    ...base,
    emotions,
    energy: clamp01(finite(saved.energy, base.energy)),
    log: Array.isArray(saved.log) ? saved.log.slice(-CONFIG.logSize) : [],
    locks: Array.isArray(saved.locks) ? saved.locks : [],
    newsletter:
      saved.newsletter && typeof saved.newsletter === "object"
        ? saved.newsletter
        : null,
    reading:
      saved.reading && typeof saved.reading === "object" ? saved.reading : null,
    wonder: saved.wonder && typeof saved.wonder === "object" ? saved.wonder : null,
    thread: saved.thread && typeof saved.thread === "object" ? saved.thread : null,
    messages: Array.isArray(saved.messages)
      ? saved.messages.slice(-MAX_MESSAGES)
      : [],
    lastUserMessageAt: finite(saved.lastUserMessageAt, 0),
    lastPinoMessageAt: finite(saved.lastPinoMessageAt, 0),
    lastLookupAt: finite(saved.lastLookupAt, 0),
    current: saved.current && typeof saved.current === "object" ? saved.current : null,
    brief: typeof saved.brief === "string" ? saved.brief : "",
    nextLockAt: finite(saved.nextLockAt, base.nextLockAt),
    nextNewsAt: finite(saved.nextNewsAt, base.nextNewsAt),
    thinkDue: finite(saved.thinkDue, now),
    intervalSec: Math.max(1, finite(saved.intervalSec, base.intervalSec)),
    ...hydrateEconomyState(saved, now),
  };
}

async function loadMemoryStore(now) {
  const raw = await readJson("memory.json", null);
  const list = Array.isArray(raw) ? raw : raw?.facts;
  const parsed = Array.isArray(list)
    ? list.map(normalizeFact).filter(Boolean)
    : [];
  const facts = parsed.length ? parsed : seedFacts(now);
  return {
    facts,
    sweepAt: finite(raw?.sweepAt, 0),
    forgotten: Math.max(0, Math.floor(finite(raw?.forgotten, 0))),
  };
}

async function loadJournalStore(now) {
  const raw = await readJson("journal.json", null);
  const entries = Array.isArray(raw?.entries)
    ? raw.entries.filter(isJournalEntry)
    : [];
  const buffer = Array.isArray(raw?.buffer) ? raw.buffer : [];
  return {
    entries: entries.slice(-CONFIG.journal.maxEntries),
    buffer: buffer.slice(-CONFIG.journal.bufferMax),
    nextAt: finite(raw?.nextAt, now + CONFIG.journal.everyMin * 60000),
  };
}

export function createSim({ now = Date.now(), onEvent = () => {}, log = console } = {}) {
  const brain = createBrain(CONFIG);
  const state = createState(now);
  const journal = { entries: [], buffer: [], nextAt: 0 };
  const memory = { facts: [], sweepAt: 0, forgotten: 0 };

  let ready = false;
  let started = false;
  let timer = null;
  let ticking = false;

  let thinking = false;
  let queuedThink = false;
  let lookupBusy = false;
  let learning = false;
  let flushing = false;

  // Three files, three timestamps. Sharing one timestamp made the memory save
  // skip itself on the same tick the world saved, so memory could go unwritten
  // for as long as a think kept marking the world dirty.
  let dirty = false;
  let savedAt = 0;
  let memoryDirty = false;
  let memorySavedAt = 0;
  let journalDirty = false;
  let journalSavedAt = 0;

  function notify(type) {
    try {
      onEvent(type);
    } catch (error) {
      log.warn?.("sim notify failed:", error?.message || error);
    }
  }

  function memoryStats() {
    const facts = state.memory || [];
    return {
      count: facts.length,
      fading: facts.filter((fact) => !fact.seed && fact.confidence < 0.3).length,
      forgotten: memory.forgotten,
      sweepAt: memory.sweepAt,
      seeded: facts.length > 0 && facts.every((fact) => fact.seed),
    };
  }

  function snapshot() {
    return {
      at: Date.now(),
      mode: brain.mode,
      lastError: brain.lastError ? String(brain.lastError.message || brain.lastError) : "",
      emotions: { ...state.emotions },
      energy: state.energy,
      current: state.current,
      brief: state.brief,
      locks: activeLocks(state, Date.now()),
      newsletter: state.newsletter,
      reading: state.reading,
      wonder: state.wonder,
      thread: state.thread,
      messages: state.messages.slice(-MAX_MESSAGES),
      log: state.log.slice(-CONFIG.logSize),
      intervalSec: state.intervalSec,
      thinkDue: state.thinkDue,
      journal: {
        count: state.journal.length,
        buffered: state.journalBuffer.length,
        nextAt: journal.nextAt,
        lastAt: state.journal.at(-1)?.at || 0,
      },
      memory: memoryStats(),
      economy: economySnapshot(state),
      config: tuningValues(),
    };
  }

  function saveWorld() {
    dirty = false;
    savedAt = Date.now();
    const { journal: _journal, journalBuffer: _buffer, memory: _memory, ...rest } =
      state;
    return writeJson("world.json", { savedAt, state: rest }).catch((error) => {
      log.warn?.("could not save world:", error?.message || error);
    });
  }

  function saveMemory() {
    memoryDirty = false;
    memorySavedAt = Date.now();
    return writeJson("memory.json", {
      facts: state.memory,
      sweepAt: memory.sweepAt,
      forgotten: memory.forgotten,
    }).catch((error) => {
      log.warn?.("could not save memory:", error?.message || error);
    });
  }

  function saveJournal() {
    journalDirty = false;
    journalSavedAt = Date.now();
    return writeJson("journal.json", {
      entries: state.journal,
      buffer: state.journalBuffer,
      nextAt: journal.nextAt,
    }).catch((error) => {
      log.warn?.("could not save journal:", error?.message || error);
    });
  }

  function markDirty() {
    dirty = true;
  }

  function commit(decision, at) {
    // Economy tools check and mutate before scoring: an unavailable tool must
    // never spend money, and a successful purchase can hand the scorer a
    // conditional reward (a berry helps when tired, not when it is not).
    let economyResult = null;
    if (isEconomyAction(decision.action) && !decision.wasted) {
      economyResult = applyEconomyIntent(state, decision, at);
      if (!economyResult.ok) {
        decision.wasted = true;
        decision.blockedReason =
          economyResult.reason || "that tool is not available";
      } else if (economyResult.reward === false) {
        decision.reward = false;
      } else if (economyResult.effects) {
        decision.effects = economyResult.effects;
        decision.energyBonus = economyResult.energyBonus || 0;
      }
      if (economyResult.creation) {
        saveCreationArt(economyResult.creation, economyResult.svg).catch((error) => {
          log.warn?.("could not save creation art:", error?.message || error);
        });
      }
    }

    const scored = scoreDecision(state, decision, at);
    state.emotions = scored.emotions;
    state.energy = scored.energy;
    state.log = scored.log;
    state.current = {
      action: decision.action,
      target: decision.target,
      feeling: decision.feeling,
      thought: decision.thought || "",
      wasted: decision.wasted,
      blocked: decision.blockedReason || "",
      repeat: scored.entry.repeat,
      pattern: scored.entry.pattern,
      rawMoodDelta: scored.entry.rawMoodDelta,
      moodDelta: scored.entry.moodDelta,
      source: decision.source || "unknown",
      fallback: Boolean(decision.fallback),
      needed:
        economyResult && typeof economyResult.needed === "boolean"
          ? economyResult.needed
          : null,
      product: economyResult?.good || "",
      approval: economyResult?.approval?.title || "",
    };
    // A new question replaces the open one. A plain think leaves it in the HUD;
    // a reading is what actually follows up on it.
    if (decision.wonder) {
      setWonder(state, { text: decision.wonder, source: "thinking" }, Date.now());
    }
    recordEntry(state, {
      at,
      action: decision.action,
      target: decision.target,
      feeling: decision.feeling,
      thought: decision.thought || "",
      wasted: decision.wasted,
      repeat: scored.entry.repeat,
      pattern: scored.entry.pattern,
      moodDelta: scored.entry.moodDelta,
      wonder: decision.wonder || "",
    });
    const excitement = excitementOf(state.emotions, state.energy);
    state.intervalSec = thinkInterval(excitement);
    state.thinkDue = at + state.intervalSec * 1000;
    journalDirty = true;
    markDirty();
  }

  async function think() {
    if (!ready) return false;
    if (thinking) {
      queuedThink = true;
      return false;
    }
    thinking = true;
    const at = Date.now();
    try {
      // The brief is built from the live state, including recall from memory.
      // That is why it must happen right before the model call.
      const brief = buildBrief(state, at);
      state.brief = brief;
      const decision = await brain.decide(state, at, brief);
      decision.wasted = isLocked(state, decision.action, at);
      commit(decision, at);
      if (decision.say) pinoSay(state, decision.say, Date.now());
      if (ACTIONS[decision.action]?.lookup && !decision.wasted) {
        startLookup(decision.target);
      }
      notify("state");
      return true;
    } catch (error) {
      // Last-resort guard: a broken brain must never stop the loop.
      const failedAt = Date.now();
      const decision = {
        ...fakeDecide(state, failedAt),
        source: "fake",
        wasted: false,
      };
      decision.wasted = isLocked(state, decision.action, failedAt);
      commit(decision, failedAt);
      notify("state");
      return false;
    } finally {
      thinking = false;
      if (queuedThink) {
        queuedThink = false;
        setTimeout(() => {
          think();
        }, 0);
      }
    }
  }

  function startLookup(topic, { force = false, follow = false } = {}) {
    if (!ready || lookupBusy) return { ok: false, error: "already reading" };
    const clean = String(topic || "").trim().slice(0, 80);
    if (!clean) return { ok: false, error: "name something to look up" };

    const at = Date.now();
    if (follow) {
      // A follow-up is not the look_up tool: it is the rest of a thread it is
      // already in. Depth and repeat checks keep that thread finite.
      if (!state.thread) {
        startThread(state, clean, at);
      } else if (!canFollow(state, at) || threadHasRead(state, clean)) {
        return { ok: false, error: "that thread is done" };
      } else {
        followThread(state, clean, at);
      }
    } else {
      if (!force && at - (state.lastLookupAt || 0) < CONFIG.lookup.cooldownMs) {
        // The brief stops offering look_up during cooldown; this is the
        // backstop for a model that emits it anyway.
        return { ok: false, error: "still cooling down" };
      }
      startThread(state, clean, at);
    }

    state.lastLookupAt = at;
    lookupBusy = true;
    markDirty();

    lookupTopic(clean, CONFIG.lookup.maxWords)
      .then((result) => {
        const reading = { ...result, topic: clean };
        applyReading(state, reading, Date.now());
        notify("state");
        // The fetch is done, so the next read (including a follow-up) may start
        // while the model distills this one. `learning` keeps two distills from
        // overlapping.
        learnFromReading(clean, reading)
          .then((learned) => followUp(learned?.follow, learned?.wonder))
          .catch(() => {});
      })
      .catch((error) => {
        applyReading(
          state,
          {
            text: `you tried to look up "${clean}" but it didn't work.`,
            source: "",
            topic: clean,
            error: String(error?.message || error),
          },
          Date.now(),
        );
        notify("state");
      })
      .finally(() => {
        lookupBusy = false;
        markDirty();
      });

    return { ok: true, topic: clean };
  }

  // Quote marks are style, not content: the page may use straight quotes and
  // the model curly ones. Strip them from both sides before deciding whether a
  // sentence is really on the page.
  function normalizeQuote(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/[“”‘’"']/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  // One extra model call after reading. The page is data; the output is facts
  // with the supporting sentence and the page as source, plus one question the
  // text raised. Failure means no learning this time, never a broken loop.
  async function learnFromReading(topic, reading) {
    const cleanTopic = String(topic || "").trim().slice(0, 80);
    const text = String(reading?.text || "").trim();
    const empty = { facts: [], wonder: "", follow: "", added: 0 };
    if (learning || !cleanTopic || reading?.error || !reading?.source) return empty;
    if (text.length < CONFIG.lookup.minLearnChars) return empty;

    learning = true;
    try {
      const distilled = await brain.distill(cleanTopic, text);
      let facts = state.memory;
      let added = 0;
      const haystack = normalizeQuote(text);
      for (const item of distilled.facts) {
        // A quote is only kept when it is a verbatim full sentence from the
        // page. A 1B model often returns a fragment or a paraphrase; a wrong
        // quote is worse than no quote, so it is dropped rather than stored.
        const quote = String(item.quote || "").trim();
        const verified =
          quote.length >= 15 &&
          /[.!?]["'”)]*$/.test(quote) &&
          haystack.includes(normalizeQuote(quote))
            ? quote
            : "";
        const result = addFact(facts, {
          topic: cleanTopic,
          fact: item.fact,
          quote: verified,
          source: reading.source,
          confidence: 0.65,
        });
        facts = result.facts;
        if (result.added) added += 1;
      }
      state.memory = facts;
      memory.facts = facts;
      if (distilled.facts.length) {
        if (added && state.reading) state.reading.learned = added;
        await saveMemory();
        notify("memory");
      }
      // The question is kept even when no facts survived: "this made me wonder
      // about X" is still a real thing to have learned.
      if (distilled.wonder) {
        setWonder(
          state,
          {
            text: distilled.wonder,
            follow: distilled.follow,
            source: "reading",
          },
          Date.now(),
        );
      }
      markDirty();
      notify("state");
      return { ...distilled, added };
    } catch {
      return empty;
    } finally {
      learning = false;
    }
  }

  // Follow the question the reading raised, at most maxThreadDepth pages deep
  // and never back to a page already read in this thread.
  function followUp(follow, wonder) {
    if (!follow) return false;
    const at = Date.now();
    if (!canFollow(state, at) || threadHasRead(state, follow)) return false;
    if (wonder) {
      setWonder(state, { text: wonder, follow, source: "reading" }, at);
    }
    startLookup(follow, { follow: true });
    return true;
  }

  // Decay is continuous, so a sweep only rewrites the numbers. `ageDays` lets
  // the admin (and tests) simulate time without waiting six weeks.
  function sweepMemory({ ageDays = 0 } = {}) {
    const at = Date.now() + ageDays * DAY_MS;
    const result = decayFacts(state.memory, { now: at });
    state.memory = result.facts;
    memory.facts = result.facts;
    memory.sweepAt = Date.now();
    memory.forgotten += result.forgotten.length;
    if (result.decayed.length || result.forgotten.length) {
      saveMemory();
      notify("memory");
      markDirty();
      notify("state");
    }
    return result;
  }

  function maybeSweep(at) {
    if (at - (memory.sweepAt || 0) < CONFIG.memory.sweepEveryMin * 60000) return;
    sweepMemory();
  }

  // A sale is its own journal card, saved immediately. A browser purchase and
  // a simulated buyer both come through here, so the two paths cannot drift.
  function recordSale(sale) {
    if (!sale?.ok) return false;
    addSaleEntry(state, sale);
    journalDirty = true;
    markDirty();
    saveJournal();
    saveWorld();
    notify("journal");
    notify("state");
    return true;
  }

  async function flushJournal({ force = false } = {}) {
    if (!ready || flushing) return false;
    const at = Date.now();
    if (!force && at < journal.nextAt) return false;
    journal.nextAt = at + CONFIG.journal.everyMin * 60000;
    state.journalNextAt = journal.nextAt;

    const entries = state.journalBuffer;
    state.journalBuffer = [];
    if (!entries.length) {
      await saveJournal();
      notify("journal");
      return false;
    }

    flushing = true;
    try {
      const span = makeWindow(entries, at);
      // A question raised by a reading is not tied to a single decision, so
      // fall back to the question that is open right now.
      if (!span.wonder) span.wonder = state.wonder?.text || "";
      let text = "";
      let source = "template";
      text = await brain.summarize(buildSummaryPrompt(state, span));
      if (text) {
        source = "ollama";
      } else {
        text = templateSummary(state, span);
      }
      addSummary(state, { ...span, text, source });
      journal.entries = state.journal;
      await saveJournal();
      // Recall mutates lastUsedAt/uses; persisting once per window keeps decay
      // honest without a write every think.
      await saveMemory();
      markDirty();
      notify("journal");
      notify("memory");
      notify("state");
      return true;
    } finally {
      flushing = false;
    }
  }

  function tick() {
    if (!ready || ticking) return;
    ticking = true;
    try {
      const at = Date.now();
      tickDrift(state, 1);
      tickLocks(state, at);
      tickNewsletter(state, at);
      tickWonder(state, at);
      const sale = tickMarket(state, at);
      if (sale) recordSale(sale);
      maybeSweep(at);
      if (at >= state.thinkDue && !thinking) think();
      if (at >= journal.nextAt) flushJournal();
      if (dirty && at - savedAt > AUTOSAVE_MS) saveWorld();
      if (memoryDirty && at - memorySavedAt > AUTOSAVE_MS) saveMemory();
      if (journalDirty && at - journalSavedAt > AUTOSAVE_MS) saveJournal();
      notify("state");
    } finally {
      ticking = false;
    }
  }

  async function init() {
    const at = Date.now();
    const savedConfig = await readJson("config.json", null);
    if (savedConfig) applyTuning(savedConfig);

    const savedWorld = await readJson("world.json", null);
    Object.assign(state, hydrateState(savedWorld?.state, at));

    const savedJournal = await loadJournalStore(at);
    journal.entries = savedJournal.entries;
    journal.buffer = savedJournal.buffer;
    journal.nextAt = savedJournal.nextAt;
    state.journal = journal.entries;
    state.journalBuffer = journal.buffer;
    state.journalNextAt = journal.nextAt;

    const savedMemory = await loadMemoryStore(at);
    memory.facts = savedMemory.facts;
    memory.sweepAt = savedMemory.sweepAt;
    memory.forgotten = savedMemory.forgotten;
    state.memory = memory.facts;

    // Catch up on time that passed while the process was down.
    if (Date.now() - memory.sweepAt >= CONFIG.memory.sweepEveryMin * 60000) {
      sweepMemory();
    }
    if (Date.now() > journal.nextAt) {
      journal.nextAt = Date.now() + 3000;
      state.journalNextAt = journal.nextAt;
    }

    ready = true;

    const forced = String(process.env.PINO_BRAIN || "").trim().toLowerCase();
    if (["fake", "auto", "ollama"].includes(forced)) {
      brain.setMode(forced);
    } else {
      await brain.probe();
    }

    await saveWorld();
    await saveMemory();
    await saveJournal();
    notify("state");
    notify("journal");
    notify("memory");
    return { state, journal, memory };
  }

  function start() {
    if (started) return;
    started = true;
    timer = setInterval(tick, TICK_MS);
    // Do not wait a full second for the first snapshot or the first thought.
    if (Date.now() >= state.thinkDue) setTimeout(() => think(), 0);
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    started = false;
    ready = false;
  }

  // Synchronous final write for SIGINT/SIGTERM. The async save may not get a
  // chance to finish once the process is on its way out.
  function saveNowSync() {
    const { journal: _journal, journalBuffer: _buffer, memory: _memory, ...rest } =
      state;
    writeJsonSync("world.json", { savedAt: Date.now(), state: rest });
    writeJsonSync("memory.json", {
      facts: state.memory,
      sweepAt: memory.sweepAt,
      forgotten: memory.forgotten,
    });
    writeJsonSync("journal.json", {
      entries: state.journal,
      buffer: state.journalBuffer,
      nextAt: journal.nextAt,
    });
  }

  /* ------------------------------------------------------------- controls -- */

  function sendMessage(text) {
    const clean = String(text || "").trim();
    if (!clean) return { ok: false, error: "say something first" };
    receiveMessage(state, clean, Date.now());
    // Answer soon instead of waiting out the current think timer.
    state.thinkDue = Date.now() + CONFIG.replyQuickMs;
    markDirty();
    notify("state");
    if (!thinking) setTimeout(() => think(), 0);
    return { ok: true };
  }

  function act(action, target) {
    if (!ACTIONS[action]) return { ok: false, error: "unknown action" };
    const at = Date.now();
    const decision = validateDecision(
      { action, target, feeling: "calm", thought: "you told me to." },
      state,
      at,
    );
    decision.source = "manual";
    decision.wasted = isLocked(state, action, at);
    commit(decision, at);
    if (ACTIONS[action].lookup && !decision.wasted) {
      startLookup(decision.target, { force: true });
    }
    notify("state");
    return { ok: true, action: decision.action, target: decision.target };
  }

  function newsletter() {
    applyNewsletter(state, makeNewsletter(), Date.now());
    markDirty();
    notify("state");
    return state.newsletter;
  }

  function lock() {
    const action = lockRandom(state, Date.now());
    markDirty();
    notify("state");
    return action;
  }

  function clearJournal() {
    state.journal = [];
    state.journalBuffer = [];
    journal.entries = state.journal;
    journal.buffer = state.journalBuffer;
    saveJournal();
    notify("journal");
    notify("state");
    return { ok: true };
  }

  function setTuning(patch) {
    const applied = applyTuning(patch);
    writeJson("config.json", tuningValues()).catch(() => {});
    markDirty();
    notify("state");
    return applied;
  }

  function resetTuningValues() {
    const values = resetTuning();
    writeJson("config.json", values).catch(() => {});
    markDirty();
    notify("state");
    return values;
  }

  function setBrainMode(mode) {
    brain.setMode(mode);
    notify("state");
    return brain.mode;
  }

  async function ask(query) {
    const hits = recall(state.memory, String(query || ""), { limit: 5 });
    if (hits.length) {
      memoryDirty = true;
      notify("memory");
    }
    return hits;
  }

  function decideApproval(id, decision) {
    const result = applyApproval(
      state,
      String(id || "").trim().toLowerCase(),
      String(decision || "").trim().toLowerCase(),
      Date.now(),
    );
    if (result.ok) {
      markDirty();
      saveWorld();
      notify("state");
    }
    return result;
  }

  function buyFromMarket(id) {
    const sale = sellListing(state, String(id || "").trim().toLowerCase(), {
      buyer: "a visitor",
      at: Date.now(),
    });
    if (!sale.ok) return sale;
    recordSale(sale);
    return sale;
  }

  async function artFor(id) {
    const creation = state.creations.find(
      (entry) => entry.id === String(id || "").trim().toLowerCase(),
    );
    if (!creation) return null;
    return creationArt(creation);
  }

  return {
    init,
    start,
    stop,
    snapshot,
    think,
    startLookup,
    flushJournal,
    sweepMemory,
    sendMessage,
    act,
    newsletter,
    lock,
    clearJournal,
    setTuning,
    resetTuning: resetTuningValues,
    setBrainMode,
    ask,
    decideApproval,
    buyFromMarket,
    artFor,
    saveNowSync,
    get state() {
      return state;
    },
    get journal() {
      return journal;
    },
    get memory() {
      return memory;
    },
    get ready() {
      return ready;
    },
  };
}
