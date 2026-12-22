// The world loop lives here, on the server. The browser is only a viewer: it
// receives a snapshot over SSE and draws it. Closing every tab does not pause
// anything in this file.
//
// What runs on a 1 Hz tick: emotion drift, locks, newsletters, curiosity
// expiry, the next thought, the 15-minute journal window, memory decay and a
// 30-second autosave. The model calls themselves are async and guarded so a
// slow brain never stacks up turns.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ACTIONS, CONFIG, clamp01, validateConfig } from "./config.js";
import { buildBrief, createBrain, fakeDecide, feelingFrom, validateDecision } from "./brain.js";
import {
  driftEnergy,
  excitementOf,
  scoreDecision,
  selfCheck,
  thinkInterval,
} from "./scoring.js";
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
  setWonder,
  startThread,
  threadHasRead,
  tickDrift,
  tickLocks,
  tickNewsletter,
  tickWonder,
} from "./state.js";
import {
  addMemory,
  decayMemories,
  forgetMemoryById,
  recallMemories,
} from "./memory.js";
import {
  appendDayEntry,
  archiveDay,
  consolidateMind,
  emptyMind,
  loadMind,
  mindStats,
  saveMind,
} from "./mind.js";
import {
  addSummary,
  addSaleEntry,
  buildSummaryPrompt,
  makeWindow,
  recordEntry,
  templateSummary,
} from "./journal.js";
import { lookupTopic } from "./fetch-page.js";
import { ROOT, appendText, readJson, readText, writeJson, writeJsonSync, writeText } from "./persist.js";
import { areaAt, clampToWorld } from "./physics.js";
import { advanceClock, formatClock } from "./clock.js";
import {
  beginTravel,
  motionFrame,
  motionKey,
  stepBody,
  stepPortals,
  wanderPoint,
} from "./movement.js";
import { markSeen, pruneSeen } from "./perception.js";
import {
  placesOf,
  spawnPoint,
  validateWorld,
} from "./world-manifest.js";
import {
  applyVerdict,
  createOffering as makeOffering,
  focusOffering,
  inspectTags,
  loadStores,
  noticeNearby,
  offeringDistance,
  offeringsFor,
  removeOffering,
  saveStores,
  standingFor,
} from "./offerings.js";
import { judgeOffering } from "./judge.js";
import {
  NEED_ACTIONS,
  applyNeedAction,
  ensureHarvest,
  needsLine,
  needsOffer,
  tickNeeds,
} from "./needs.js";
import { addWant, canAddWant, completeWant, normalizeWant, tickWants, wantFor } from "./wants.js";
import { buildNarrative } from "./narrative.js";
import { groundDecision } from "./grounding.js";
import {
  buildWritingPrompt,
  canWrite,
  makeWriting,
  normalizeWriting,
  parseWriting,
  publishWriting,
  templateWriting,
  wordCount,
  writingMarkdown,
} from "./writings.js";
import {
  libraryMarkdown,
  makeLibraryEntry,
  normalizeLibraryEntry,
} from "./library.js";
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
import {
  addRecipient,
  buildMailPrompt,
  createMailStore,
  effectiveMailAddress,
  emlFor,
  mailAdminPayload,
  mailIntentLine,
  mailOffer,
  mailSnapshot,
  mailTransportMode,
  makeMailHook,
  normalizeMailHook,
  normalizeMailStore,
  parseLetter,
  prepareLetter,
  recipientFor,
  removeRecipient,
  rollMailDay,
  sendLetter,
  templateLetter,
} from "./mail.js";
import {
  normalizeVideoFeed,
  rollVideoDay,
  searchVideos,
  videoOffer,
  videoQuery,
} from "./videos.js";

const DAY_MS = 86400000;
const TICK_MS = 1000;
const AUTOSAVE_MS = 30000;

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
function hydrateState(saved, now, world) {
  const base = createState(now);
  if (!saved || typeof saved !== "object") {
    const spawn = spawnPoint(world);
    return {
      ...base,
      body: { ...base.body, x: spawn.x, z: spawn.z },
    };
  }

  const emotions = { ...base.emotions };
  for (const name of Object.keys(emotions)) {
    emotions[name] = clamp01(finite(saved.emotions?.[name], emotions[name]));
  }

  const spawn = spawnPoint(world);
  const rawBody = saved.body && typeof saved.body === "object" ? saved.body : null;
  let savedLevel = Math.max(0, Math.floor(finite(rawBody?.level, 0)));
  if (!areaAt(world, finite(rawBody?.x, spawn.x), finite(rawBody?.z, spawn.z), savedLevel)) {
    savedLevel = 0;
  }
  const body = {
    x: finite(rawBody?.x, spawn.x),
    z: finite(rawBody?.z, spawn.z),
    heading: finite(rawBody?.heading, 0),
    speed: 0,
    stuck: 0,
    level: savedLevel,
  };
  const spot = clampToWorld(world, body.x, body.z, 0.08, body.level);
  body.x = spot.x;
  body.z = spot.z;

  let goal = null;
  if (saved.goal && typeof saved.goal === "object") {
    const x = Number(saved.goal.x);
    const z = Number(saved.goal.z);
    if (Number.isFinite(x) && Number.isFinite(z)) {
      const clamped = clampToWorld(world, x, z);
      goal = {
        ...saved.goal,
        x: clamped.x,
        z: clamped.z,
        gap: Math.max(0, finite(saved.goal.gap, 0)),
        speed: Math.max(0.1, finite(saved.goal.speed, CONFIG.world.walkSpeed)),
      };
    }
  }

  const wantsVersion = Number(saved.wantVersion) || 0;
  const savedWants =
    wantsVersion >= 2
      ? (() => {
          const raw = Array.isArray(saved.wants)
            ? saved.wants
            : saved.want && typeof saved.want === "object"
              ? [saved.want]
              : [];
          return raw
            .map((want) => normalizeWant(want, now))
            .filter(Boolean)
            .sort((a, b) => (a.at || 0) - (b.at || 0))
            .slice(-CONFIG.want.maxActive);
        })()
      : [];

  return {
    ...base,
    emotions,
    energy: clamp01(finite(saved.energy, base.energy)),
    needs: {
      hunger: clamp01(finite(saved.needs?.hunger, base.needs.hunger)),
      rest: clamp01(finite(saved.needs?.rest, base.needs.rest)),
      curiosity: clamp01(finite(saved.needs?.curiosity, base.needs.curiosity)),
    },
    inventory: {
      berry: Math.max(0, Math.floor(finite(saved.inventory?.berry, 0))),
    },
    harvest:
      saved.harvest && typeof saved.harvest === "object"
        ? { ...saved.harvest }
        : {},
    seen:
      saved.seen && typeof saved.seen === "object" && !Array.isArray(saved.seen)
        ? { ...saved.seen }
        : {},
    knownTags:
      saved.knownTags &&
      typeof saved.knownTags === "object" &&
      !Array.isArray(saved.knownTags)
        ? { ...saved.knownTags }
        : {},
    actionCounts:
      saved.actionCounts &&
      typeof saved.actionCounts === "object" &&
      !Array.isArray(saved.actionCounts)
        ? { ...saved.actionCounts }
        : {},
    lastForageAt: finite(saved.lastForageAt, 0),
    lastDrinkAt: finite(saved.lastDrinkAt, 0),
    lastOrderAt: finite(saved.lastOrderAt, 0),
    pendingMeal:
      saved.pendingMeal && typeof saved.pendingMeal === "object"
        ? saved.pendingMeal
        : null,
    pendingMail:
      saved.pendingMail && typeof saved.pendingMail === "object" && saved.goal
        ? saved.pendingMail
        : null,
    mailOffer: null,
    mailTargets: [],
    mailHook: normalizeMailHook(saved.mailHook, now),
    videoFeed: normalizeVideoFeed(saved.videoFeed),
    videoOffer: null,
    pendingScroll:
      saved.pendingScroll && typeof saved.pendingScroll === "object" && saved.goal
        ? saved.pendingScroll
        : null,
    doomscrollUntil: finite(saved.doomscrollUntil, 0),
    lastScrollAt: finite(saved.lastScrollAt, 0),
    scrollToday: Math.max(0, Math.floor(finite(saved.scrollToday, 0))),
    scrollDay: typeof saved.scrollDay === "string" ? saved.scrollDay : "",
    wants: savedWants,
    lastWantAt: wantsVersion >= 2 ? finite(saved.lastWantAt, 0) : 0,
    wantVersion: 2,
    wantHistory:
      wantsVersion >= 2 && Array.isArray(saved.wantHistory)
        ? saved.wantHistory
            .filter((item) => item && typeof item === "object" && item.text)
            .slice(-CONFIG.want.maxHistory)
        : [],
    body,
    goal,
    phase: goal
      ? "moving"
      : saved.phase === "inspecting"
        ? "inspecting"
        : "acting",
    arrivedAt: finite(saved.arrivedAt, 0),
    clockMinutes:
      ((finite(saved.clockMinutes, base.clockMinutes) % 1440) + 1440) % 1440,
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
    lastLookupAt: finite(saved.lastLookupAt, 0),
    lastWriteAt: finite(saved.lastWriteAt, 0),
    pendingLookup:
      saved.pendingLookup && typeof saved.pendingLookup === "object"
        ? saved.pendingLookup
        : null,
    current: saved.current && typeof saved.current === "object" ? saved.current : null,
    brief: typeof saved.brief === "string" ? saved.brief : "",
    nextLockAt: finite(saved.nextLockAt, base.nextLockAt),
    nextNewsAt: finite(saved.nextNewsAt, base.nextNewsAt),
    thinkDue: finite(saved.thinkDue, now),
    intervalSec: Math.max(1, finite(saved.intervalSec, base.intervalSec)),
    ...hydrateEconomyState(saved, now),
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
    days: Array.isArray(raw?.days) ? raw.days.slice(-48) : [],
    cycles: Math.max(0, Math.floor(finite(raw?.cycles, 0))),
  };
}

async function loadWritingStore(now) {
  const raw = await readJson("writings.json", null);
  const pieces = Array.isArray(raw?.pieces) ? raw.pieces : [];
  return {
    pieces: pieces
      .map((piece) => normalizeWriting(piece, now))
      .filter(Boolean)
      .slice(-CONFIG.writing.maxPieces),
  };
}

async function loadLibraryStore(now) {
  const raw = await readJson("library.json", null);
  const entries = Array.isArray(raw?.entries) ? raw.entries : [];
  return {
    entries: entries
      .map((entry) => normalizeLibraryEntry(entry, now))
      .filter(Boolean)
      .slice(-CONFIG.library.maxEntries),
  };
}

// The manifest is authored source, not runtime state. A missing or invalid
// file stops startup loudly: silently running against an empty world would
// offer the model actions whose targets do not exist.
async function loadWorldManifest() {
  const file = join(ROOT, "world", "world.json");
  const raw = await readFile(file, "utf8");
  const world = validateWorld(JSON.parse(raw));
  validateConfig(world);
  return world;
}

export function createSim({ now = Date.now(), onEvent = () => {}, log = console } = {}) {
  const brain = createBrain(CONFIG);
  const state = createState(now);
  const journal = {
    entries: [],
    buffer: [],
    nextAt: 0,
    days: [],
    cycles: 0,
  };
  let mind = emptyMind(now);
  let sleeping = false;
  let world = null;
  let worldTimer = null;
  let motionSeq = 0;
  let lastMotionKey = "";
  let offeringStores = { offerings: [], visitors: {} };
  let offeringDirty = false;
  let offeringsSavedAt = 0;
  let judging = false;

  let ready = false;
  let started = false;
  let timer = null;
  let ticking = false;
  let lastTickAt = 0;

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
  let writings = [];
  let writingBusy = false;
  let writingsDirty = false;
  let writingsSavedAt = 0;
  let mailStore = createMailStore(now);
  let mailBusy = false;
  let mailDirty = false;
  let mailSavedAt = 0;
  let videoBusy = false;
  let library = [];
  let libraryDirty = false;
  let librarySavedAt = 0;
  let summarizingDay = false;

  function notify(type) {
    try {
      onEvent(type);
    } catch (error) {
      log.warn?.("sim notify failed:", error?.message || error);
    }
  }

  function memoryStats() {
    return mindStats(mind);
  }

  function snapshot() {
    return {
      at: Date.now(),
      mode: brain.mode,
      lastError: brain.lastError ? String(brain.lastError.message || brain.lastError) : "",
      brain: {
        latencyMs: brain.lastLatency || 0,
        raw: brain.lastRaw ? JSON.stringify(brain.lastRaw).slice(0, 800) : "",
      },
      emotions: { ...state.emotions },
      energy: state.energy,
      needs: { ...state.needs },
      inventory: { ...state.inventory },
      seen: Object.keys(state.seen || {}).length,
      seenTotal: (world?.props || []).length,
      want: state.wants[0] || null,
      wants: state.wants,
      wantNextAt: (state.lastWantAt || 0) + CONFIG.want.everyMs,
      wantHistory: state.wantHistory.slice(-5),
      narrative: buildNarrative({
        state,
        world,
        journal,
        now: Date.now(),
      }),
      // What he reaches for most. Memories are ranked by how strongly they are
      // held and how often he has recalled them, not by a hand-written label.
      preferences: {
        memories: [...mind.memories]
          .map((memory) => ({
            id: memory.id,
            text: memory.text,
            about: memory.about,
            strength: memory.strength,
            uses: memory.uses,
            timesSeen: memory.timesSeen,
            score:
              memory.strength +
              Math.min(6, memory.uses || 0) * 0.04 +
              Math.max(0, (memory.timesSeen || 1) - 1) * 0.02,
          }))
          .sort((a, b) => b.score - a.score)
          .slice(0, 5)
          .map(({ score: _score, ...memory }) => memory),
        activities: Object.entries(state.actionCounts || {})
          .filter(([, count]) => Number(count) > 0)
          .sort((a, b) => Number(b[1]) - Number(a[1]))
          .slice(0, 5)
          .map(([action, count]) => ({ action, count: Number(count) })),
      },
      body: {
        x: state.body.x,
        z: state.body.z,
        heading: state.body.heading,
        speed: state.body.speed,
        level: Number(state.body.level) || 0,
      },
      goal: state.goal
        ? { x: state.goal.x, z: state.goal.z, action: state.goal.action }
        : null,
      phase: state.phase,
      clock: state.clockMinutes,
      current: state.current,
      brief: state.brief,
      locks: activeLocks(state, Date.now()),
      newsletter: state.newsletter,
      reading: state.reading,
      wonder: state.wonder,
      thread: state.thread,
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
      offerings: {
        waiting: offeringStores.offerings.filter((item) => item.state === "waiting").length,
        noticed: offeringStores.offerings.filter((item) => item.state === "noticed").length,
        kept: offeringStores.offerings.filter((item) => item.state === "kept").length,
      },
      economy: economySnapshot(state),
      mail: mailSnapshot(mailStore, state, world, Date.now()),
      video: {
        feed: state.videoFeed,
        scrolling:
          videoBusy || (Number(state.doomscrollUntil) || 0) > Date.now(),
        offer: videoOffer(state, world, Date.now(), { busy: videoBusy }),
      },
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
    state.memory = mind.memories;
    return saveMind(mind).catch((error) => {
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
      days: journal.days,
      cycles: journal.cycles,
    }).catch((error) => {
      log.warn?.("could not save journal:", error?.message || error);
    });
  }

  function saveWritings() {
    writingsDirty = false;
    writingsSavedAt = Date.now();
    const docs = writings.map((piece) =>
      writeText(`writings/${piece.id}.md`, writingMarkdown(piece)).catch(
        () => {},
      ),
    );
    return Promise.all([
      writeJson("writings.json", { version: 1, pieces: writings }),
      ...docs,
    ]).catch((error) => {
      log.warn?.("could not save writings:", error?.message || error);
    });
  }

  function saveLibrary() {
    libraryDirty = false;
    librarySavedAt = Date.now();
    const docs = library.map((entry) =>
      writeText(`library/${entry.id}.md`, libraryMarkdown(entry)).catch(
        () => {},
      ),
    );
    return Promise.all([
      writeJson("library.json", { version: 1, entries: library }),
      ...docs,
    ]).catch((error) => {
      log.warn?.("could not save library:", error?.message || error);
    });
  }

  function saveMail() {
    mailDirty = false;
    mailSavedAt = Date.now();
    return writeJson("mail.json", mailStore).catch((error) => {
      log.warn?.("could not save mail:", error?.message || error);
    });
  }

  function saveOfferings() {
    offeringDirty = false;
    offeringsSavedAt = Date.now();
    return saveStores(offeringStores).catch((error) => {
      log.warn?.("could not save offerings:", error?.message || error);
    });
  }

  function markDirty() {
    dirty = true;
  }

  async function saveAll() {
    await Promise.all([
      saveWorld(),
      saveMemory(),
      saveJournal(),
      saveOfferings(),
      saveWritings(),
      saveLibrary(),
      saveMail(),
    ]);
    return { ok: true };
  }

  function commit(decision, at) {
    state.pendingLookup = null;
    if (decision.action !== "order_food") state.pendingMeal = null;
    if (decision.action !== "send_email") state.pendingMail = null;
    if (decision.action !== "doomscroll") state.pendingScroll = null;
    // An inspect without a noticed offering is a stale action from a model that
    // saw an older brief. Count it as wasted rather than walking to a prop that
    // has nothing to do with the offer.
    if (decision.action === "inspect" && !decision.wasted) {
      if (!focusOffering(state, offeringStores)) {
        decision.wasted = true;
        decision.blockedReason = "there is nothing to inspect now";
      }
    }
    if (
      decision.action === "write" &&
      !decision.wasted &&
      !canWrite(state, at, writingBusy)
    ) {
      decision.wasted = true;
      decision.blockedReason = "not ready to write again yet";
    }
    // Body tools (food, water, sleep) mutate the inventory and needs before
    // scoring so a stale offer is a wasted turn and an eat when full still
    // consumes the berry without earning a reward.
    let needResult = null;
    if (
      NEED_ACTIONS.includes(decision.action) &&
      decision.action !== "order_food" &&
      !decision.wasted
    ) {
      needResult = applyNeedAction(state, world, decision, at);
      if (!needResult.ok) {
        decision.wasted = true;
        decision.blockedReason =
          needResult.reason || "that body action is not available";
      } else if (needResult.reward === false) {
        decision.reward = false;
        decision.effects = {};
      } else {
        decision.effects = needResult.effects || {};
        decision.energyBonus = needResult.energyBonus || 0;
      }
    }
    // Economy tools check and mutate before scoring: an unavailable tool must
    // never spend money, and a successful purchase can hand the scorer a
    // conditional reward (a berry helps when tired, not when it is not).
    let economyResult = null;
    if (!needResult && isEconomyAction(decision.action) && !decision.wasted) {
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

    // A letter re-checks the same consent and cooldown the brief saw. A stale
    // decision is a wasted turn, never a delivery to an address that was
    // removed or is not permitted.
    let mailResult = null;
    if (
      !needResult &&
      !economyResult &&
      ACTIONS[decision.action]?.mail &&
      !decision.wasted
    ) {
      mailResult = prepareLetter(state, world, mailStore, decision, at);
      if (!mailResult.ok) {
        decision.wasted = true;
        decision.blockedReason = mailResult.reason || "there is no one to write to";
      } else {
        const specific = mailIntentLine({
          mail: decision.mail,
          hook: mailResult.hook || state.mailHook,
        });
        if (!specific) {
          decision.wasted = true;
          decision.blockedReason = "you have nothing specific to say";
        } else {
          decision.mail = specific;
          decision.target = mailResult.recipient.id;
          decision.rutKey = `send_email|${mailResult.recipient.id}`;
        }
      }
    }

    // A doomscroll session re-checks the screen, the cooldown and the daily cap
    // before it counts. The feed itself is fetched after arrival, so a slow
    // network never blocks the decision loop.
    let videoResult = null;
    if (
      !needResult &&
      !economyResult &&
      !mailResult &&
      ACTIONS[decision.action]?.video &&
      !decision.wasted
    ) {
      videoResult = videoOffer(state, world, at, { busy: videoBusy });
      if (!videoResult.ok) {
        decision.wasted = true;
        decision.blockedReason = videoResult.reason || "the screen is not available";
      } else {
        decision.target = "feed";
        decision.rutKey = "doomscroll|feed";
        rollVideoDay(state, at);
        state.lastScrollAt = at;
        state.scrollToday = Math.max(0, Number(state.scrollToday) || 0) + 1;
        // The first scrolls are a relief. By the third and fourth session in a
        // day the screen has stopped helping: the boredom relief shrinks and the
        // anxiety is what is left.
        if (state.scrollToday > 2) {
          decision.effects = { boredom: -0.03, joy: -0.02, anxiety: 0.12 };
        }
      }
    }

    // A wander has no named target, so its repetition key comes from the
    // destination, not the word "somewhere". That way ten walks in ten
    // directions are variety, while circling the same spot is a rut.
    let plannedPoint = null;
    const actionSpec = ACTIONS[decision.action];
    if (decision.action === "order_food" && !decision.food) {
      decision.food = "something good";
    }
    if (actionSpec?.wander && !decision.wasted) {
      plannedPoint = wanderPoint(world, state.body, {
        action: decision.action,
      });
      if (plannedPoint) {
        decision.rutKey = `${decision.action}|${Math.round(
          plannedPoint.x / 2,
        )},${Math.round(plannedPoint.z / 2)}`;
      }
    }

    const scored = scoreDecision(state, decision, at);
    state.emotions = scored.emotions;
    state.energy = scored.energy;
    state.log = scored.log;
    const needEffects = ACTIONS[decision.action]?.needEffects;
    if (!decision.wasted && decision.reward !== false && needEffects) {
      for (const [name, amount] of Object.entries(needEffects)) {
        if (!(name in state.needs)) continue;
        state.needs[name] = clamp01(state.needs[name] + amount);
      }
    }
    if (!decision.wasted) {
      state.actionCounts[decision.action] =
        Math.max(0, Number(state.actionCounts[decision.action]) || 0) + 1;
    }
    state.current = {
      action: decision.action,
      target: decision.target,
      food: decision.food || "",
      feeling: decision.feeling,
      thought: decision.thought || "",
      at,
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
      mailTo: mailResult?.recipient?.name || "",
    };
    // A new non-inspect decision cancels a pending inspection. The focus
    // remains so the offer can be taken again, but the judge must not fire from
    // a goal that is no longer the offering.
    if (decision.action !== "inspect") state.inspecting = null;
    // The body only starts walking after the decision is committed. A wasted
    // turn or a non-travel action clears any previous goal so the pose and the
    // next thought agree about where he is.
    let goal = null;
    if (decision.action === "inspect" && !decision.wasted) {
      const focus = focusOffering(state, offeringStores);
      if (focus) {
        state.inspecting = { id: focus.id, startedAt: at };
        goal = beginTravel(state, world, decision, {
          x: focus.x,
          z: focus.z,
          gap: 0.8,
          kind: "offering",
          id: focus.id,
        });
        if (!goal) state.inspecting = null;
      }
    } else {
      goal = beginTravel(state, world, decision, plannedPoint);
    }
    if (!goal) {
      state.goal = null;
      state.phase = "acting";
      state.arrivedAt = at;
      state.body.speed = 0;
      state.body.stuck = 0;
    }
    const lookupSpec = ACTIONS[decision.action];
    if (lookupSpec?.lookup && !decision.wasted) {
      if (lookupSpec.place && goal) {
        // Walk to the internet cafe first. The reading starts on arrival.
        state.pendingLookup = { topic: decision.target, at };
      } else {
        startLookup(decision.target);
      }
    }
    if (decision.action === "order_food" && !decision.wasted && !state.pendingMeal) {
      if (goal) {
        state.pendingMeal = { food: decision.food || "", at };
      } else {
        const meal = applyNeedAction(state, world, decision, at);
        if (meal.ok) {
          state.energy = clamp01(state.energy + (meal.energyBonus || 0));
        }
      }
    }
    if (decision.action === "write" && !decision.wasted) {
      startWriting(at);
    }
    if (decision.action === "send_email" && !decision.wasted && mailResult?.ok) {
      // The cooldown starts when the decision is committed, not when the model
      // finishes the letter, so a slow compose cannot offer the tool again.
      mailStore.lastSentAt = at;
      mailDirty = true;
      const letter = {
        id: mailId(at),
        recipient: mailResult.recipient,
        mail: decision.mail || mailResult.hookLine || "",
        hook: state.mailHook ? { ...state.mailHook } : null,
        at,
      };
      if (goal) state.pendingMail = letter;
      else composeAndSend(letter);
    }
    if (decision.action === "doomscroll" && !decision.wasted && videoResult?.ok) {
      if (goal) state.pendingScroll = { at };
      else startDoomscroll(at);
    }
    // Wants are requests, not actions. A thought may add one new specific
    // want to the list; repeating an existing one refreshes it.
    const requested = Array.isArray(decision.wants)
      ? decision.wants
      : decision.want
        ? [{ text: decision.want }]
        : [];
    let wantsAdded = 0;
    for (const request of requested) {
      const added = addWant(
        state,
        { ...request, origin: request.origin || "thinking" },
        at,
      );
      if (added) wantsAdded += 1;
    }
    // If the model leaves today's one want empty or malformed, fall back to a
    // concrete need. One choice per day is the point; it should not be skipped
    // because of a bad JSON habit.
    if (
      !wantsAdded &&
      !state.wants.length &&
      canAddWant(state, at)
    ) {
      const fallback = wantFor(state);
      if (fallback) addWant(state, { ...fallback, origin: "need" }, at);
    }
    // A new question replaces the open one. A plain think leaves it in the HUD;
    // a reading is what actually follows up on it.
    if (decision.wonder) {
      setWonder(state, { text: decision.wonder, source: "thinking" }, Date.now());
    }
    recordEntry(state, {
      at,
      action: decision.action,
      target: decision.target,
      food: decision.food || "",
      feeling: decision.feeling,
      thought: decision.thought || "",
      wasted: decision.wasted,
      repeat: scored.entry.repeat,
      pattern: scored.entry.pattern,
      moodDelta: scored.entry.moodDelta,
      wonder: decision.wonder || "",
    });
    appendDayEntry(mind, {
      at,
      clock: formatClock(state.clockMinutes),
      action: decision.action,
      target: decision.target,
      feeling: decision.feeling,
      thought: decision.thought || "",
      moodDelta: scored.entry.moodDelta,
      kind: "action",
    });
    memoryDirty = true;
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
      const focus = focusOffering(state, offeringStores);
      const forceInspect =
        focus &&
        focus.state === "noticed" &&
        !state.inspecting &&
        state.phase !== "moving" &&
        at - (state.focusOffering?.at || 0) > CONFIG.offering.overrideAfterMs;
      if (forceInspect) {
        // The world intrudes: he noticed it, ignored it for two minutes, and
        // now curiosity wins. This is the physical equivalent of a newsletter.
        const decision = {
          action: "inspect",
          target: inspectTags(world)[0] || "",
          feeling: feelingFrom(state.emotions, state.energy),
          thought: "something was left for me, so I went to look.",
          source: "stimulus",
        };
        decision.wasted = isLocked(state, "inspect", at);
        commit(decision, at);
        notify("state");
        return true;
      }
      // The brief is built from the live state, including recall from memory.
      // That is why it must happen right before the model call.
      state.toolOffers = needsOffer(state, world, at);
      state.mailOffer = mailOffer(state, world, mailStore, at, {
        busy: mailBusy,
      });
      state.mailTargets = state.mailOffer.targets;
      state.videoOffer = videoOffer(state, world, at, { busy: videoBusy });
      const brief = buildBrief(state, at, world);
      state.brief = brief;
      const decision = groundDecision(
        await brain.decide(state, at, brief),
        state,
        world,
      );
      decision.wasted = isLocked(state, decision.action, at);
      commit(decision, at);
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

  function libraryPayload() {
    return {
      ok: true,
      entries: library
        .slice()
        .sort((a, b) => b.at - a.at)
        .map((entry) => ({ ...entry })),
    };
  }

  function archiveWant(want, { note, by, at = Date.now(), memory = true } = {}) {
    if (!want) return null;
    const resolution =
      String(note || "").replace(/\s+/g, " ").trim().slice(0, 500) ||
      want.resolution ||
      "It got done.";
    const entry = makeLibraryEntry(
      {
        kind: "want",
        title: want.text,
        summary: resolution,
        body: want.why || "",
        at,
        meta: {
          wantKind: want.kind || "anything",
          askedAt: want.at || 0,
          resolvedBy: by || want.fulfilledBy || "a visitor",
        },
      },
      at,
    );
    if (!entry) return null;
    library = [entry, ...library].slice(-CONFIG.library.maxEntries);
    libraryDirty = true;
    saveLibrary();
    if (memory && state.memory) {
      const result = addMemory(state.memory, {
        section: "memory",
        about: "wants",
        text: `I wanted ${want.text
          .replace(/^I want\s+/i, "")
          .replace(/[.!?]+$/, "")}. ${resolution}`,
        source: `want:${want.id}`,
        strength: 0.85,
      });
      state.memory = result.memories;
      mind.memories = result.memories;
      memoryDirty = true;
      saveMemory();
    }
    notify("library");
    notify("state");
    if (memory) notify("memory");
    return entry;
  }

  function resolveWant(id, note, by = "a visitor", at = Date.now()) {
    const completed = completeWant(state, { id, note, by }, at);
    if (!completed) return { ok: false, error: "no such want" };
    const entry = archiveWant(completed, { note, by, at });
    appendDayEntry(mind, {
      at,
      clock: formatClock(state.clockMinutes),
      action: "want",
      target: "resolved",
      feeling: "satisfied",
      thought: `I wanted ${completed.text
        .replace(/^I want\s+/i, "")
        .replace(/[.!?]+$/, "")}. ${String(note || "").slice(0, 200)}`,
      kind: "want",
    });
    markDirty();
    saveWorld();
    notify("state");
    return { ok: true, want: completed, entry };
  }

  function writingsPayload() {
    return {
      ok: true,
      pieces: writings
        .slice()
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((piece) => ({ ...piece })),
    };
  }

  function publishedWritings() {
    return writings
      .filter((piece) => piece.status === "published")
      .slice()
      .sort((a, b) => b.publishedAt - a.publishedAt);
  }

  function mailPayload() {
    return {
      ok: true,
      ...mailSnapshot(mailStore, state, world, Date.now()),
    };
  }

  function mailAdmin() {
    return {
      ok: true,
      ...mailAdminPayload(mailStore),
      hook: state.mailHook,
      offer: mailOffer(state, world, mailStore, Date.now(), {
        busy: mailBusy,
      }),
    };
  }

  function addMailRecipient(input) {
    if (input?.consent !== true) {
      return { ok: false, error: "record their consent before adding them" };
    }
    const result = addRecipient(mailStore, input, Date.now());
    if (result.ok) {
      mailDirty = true;
      saveMail();
      notify("mail");
      notify("state");
    }
    return result;
  }

  function removeMailRecipient(id) {
    const result = removeRecipient(mailStore, id);
    if (result.ok) {
      mailDirty = true;
      saveMail();
      notify("mail");
      notify("state");
    }
    return result;
  }

  function clearMailOutbox() {
    mailStore.outbox = [];
    mailStore.lastError = "";
    mailDirty = true;
    saveMail();
    notify("mail");
    notify("state");
    return { ok: true };
  }

  async function startWriting(at = Date.now()) {
    if (!ready) return { ok: false, error: "not ready" };
    if (writingBusy) return { ok: false, error: "already writing" };
    if (!canWrite(state, at, writingBusy)) {
      return { ok: false, error: "not ready to write yet" };
    }
    writingBusy = true;
    state.lastWriteAt = at;
    markDirty();
    notify("state");
    try {
      const prompt = buildWritingPrompt(state, world);
      const raw = await brain.write(prompt);
      let piece = parseWriting(raw, state, at);
      if (!piece && raw && wordCount(raw) >= 30) {
        piece = makeWriting(
          {
            title: "A note from the district",
            body: raw.replace(/```[\s\S]*?```/g, "").trim(),
            kind: "note",
            love: 0.58,
            source: "ollama",
          },
          at,
        );
      }
      if (!piece) {
        piece = templateWriting(state, at);
      }
      if (!piece) return { ok: false, error: "nothing came out" };
      piece.status = "draft";
      if (piece.love >= CONFIG.writing.publishAbove) {
        publishWriting(piece, at);
      }
      writings = [piece, ...writings]
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, CONFIG.writing.maxPieces);
      writingsDirty = true;
      await saveWritings();
      appendDayEntry(mind, {
        at,
        clock: formatClock(state.clockMinutes),
        action: "write",
        target: piece.title,
        feeling: piece.love >= CONFIG.writing.publishAbove ? "proud" : "quiet",
        thought:
          piece.love >= CONFIG.writing.publishAbove
            ? `I wrote ${piece.title} and liked it enough to post it.`
            : `I wrote ${piece.title}. It stays in the notebook for now.`,
        kind: "writing",
      });
      notify("writings");
      notify("state");
      return { ok: true, piece };
    } catch (error) {
      log.warn?.("writing failed:", error?.message || error);
      return { ok: false, error: String(error?.message || error) };
    } finally {
      writingBusy = false;
      markDirty();
      notify("state");
    }
  }

  function mailId(at) {
    return `letter-${Number(at).toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;
  }

  // Composing is one asynchronous model call, like `write`. With no model the
  // grounded template is already in hand, so a letter is never blocked by a
  // missing brain. Delivery is checked again against the consent list.
  async function composeAndSend(letter) {
    if (mailBusy) return false;
    mailBusy = true;
    try {
      const at = Date.now();
      const fallback = templateLetter(state, letter.recipient, at, letter.mail);
      let draft = fallback;
      try {
        const raw = await brain.write(
          buildMailPrompt(state, letter.recipient, at, letter.mail),
        );
        draft = parseLetter(raw, fallback);
      } catch (error) {
        log.warn?.("could not compose letter:", error?.message || error);
        draft = fallback;
      }
      deliverLetter({
        ...letter,
        at: Date.now(),
        subject: draft.subject,
        body: draft.body,
      });
      return true;
    } catch (error) {
      log.warn?.("could not finish the letter:", error?.message || error);
      mailBusy = false;
      mailDirty = true;
      saveMail();
      notify("state");
      return false;
    }
  }

  function deliverLetter(letter) {
    const at = Date.now();
    const recipient = recipientFor(mailStore, letter.recipient?.id);
    if (!recipient) {
      mailBusy = false;
      mailDirty = true;
      saveMail();
      notify("mail");
      notify("state");
      return false;
    }
    const record = {
      id:
        String(letter.id || "")
          .replace(/[^a-z0-9-]/gi, "")
          .slice(0, 60) || mailId(at),
      at,
      to: {
        id: recipient.id,
        name: recipient.name,
        address: recipient.address,
      },
      from: effectiveMailAddress(mailStore),
      subject:
        String(letter.subject || "").replace(/\s+/g, " ").trim().slice(0, CONFIG.mail.maxSubject) ||
        "A note from the district",
      body: String(letter.body || "").slice(0, CONFIG.mail.maxBody),
      status: "sending",
      transport: mailTransportMode(),
      error: "",
    };
    rollMailDay(mailStore, at);
    mailStore.outbox = [record, ...(mailStore.outbox || [])].slice(
      0,
      CONFIG.mail.maxOutbox,
    );
    mailStore.lastSentAt = at;
    mailDirty = true;
    saveMail();
    notify("mail");
    notify("state");

    writeText(`outbox/${record.id}.eml`, emlFor(record, mailStore.address)).catch(
      (error) => {
        log.warn?.("could not save letter:", error?.message || error);
      },
    );

    sendLetter(record, mailStore.address)
      .then((result) => {
        const delivered = result.ok && result.transport === "smtp";
        record.status = result.ok
          ? result.transport === "smtp"
            ? "sent"
            : "outbox"
          : "failed";
        record.transport = result.transport || "";
        record.error = result.error || "";
        record.finishedAt = Date.now();
        mailStore.lastError = record.error;
        if (delivered) {
          mailStore.sentToday =
            Math.max(0, Number(mailStore.sentToday) || 0) + 1;
          // A failed relay attempt leaves the hook unused so the one daily
          // letter is not spent on a delivery that never happened. Mark it only
          // when the same hook is still current.
          if (
            letter.hook &&
            state.mailHook &&
            state.mailHook.at === letter.hook.at &&
            state.mailHook.offeringId === letter.hook.offeringId
          ) {
            state.mailHook = { ...state.mailHook, usedAt: at };
            markDirty();
            saveWorld();
          }
        }
        mailDirty = true;
        saveMail();
        if (delivered) {
          try {
            appendDayEntry(mind, {
              at,
              clock: formatClock(state.clockMinutes),
              action: "send_email",
              target: recipient.name,
              feeling: "hopeful",
              thought: `I sent ${recipient.name} a letter called "${record.subject}".`,
              kind: "mail",
            });
            const added = addMemory(state.memory || [], {
              section: "memory",
              about: "letters",
              text: `I sent ${recipient.name} a letter called "${record.subject}".`,
              source: `mail:${record.id}`,
              strength: 0.68,
            });
            mind.memories = added.memories;
            state.memory = added.memories;
            memoryDirty = true;
            saveMemory();
            notify("memory");
          } catch (error) {
            log.warn?.("could not remember the letter:", error?.message || error);
          }
        }
        notify("mail");
        notify("state");
      })
      .catch((error) => {
        if (record.status === "sending") {
          record.status = "failed";
          record.error = String(error?.message || error).slice(0, 240);
          record.finishedAt = Date.now();
          mailStore.lastError = record.error;
          mailDirty = true;
          saveMail();
        }
        notify("mail");
        notify("state");
      })
      .finally(() => {
        mailBusy = false;
        markDirty();
      });
    return true;
  }

  function startDoomscroll(at = Date.now()) {
    if (!ready) return { ok: false, error: "not ready" };
    if (videoBusy) return { ok: false, error: "the screen is still loading" };
    const query = videoQuery(state);
    videoBusy = true;
    state.pendingScroll = null;
    state.videoFeed = {
      source: "youtube",
      query,
      status: "loading",
      error: "",
      videos: [],
      at,
      startedAt: 0,
      until: 0,
      endedAt: 0,
    };
    state.doomscrollUntil = 0;
    markDirty();
    notify("videos");
    notify("state");

    searchVideos(query, CONFIG.video.maxResults)
      .then((result) => {
        const feedAt = Date.now();
        const videos = (result.videos || []).slice(0, CONFIG.video.maxResults);
        const watched = Math.min(videos.length, CONFIG.video.sessionVideos);
        const until = watched > 0 ? feedAt + watched * CONFIG.video.perVideoMs : 0;
        const feed = {
          source: result.source || "youtube",
          query: result.query || query,
          status: videos.length ? "ready" : result.error ? "error" : "empty",
          error: result.error || "",
          videos,
          at: feedAt,
          startedAt: watched ? feedAt : 0,
          until,
          endedAt: 0,
        };
        state.videoFeed = feed;
        state.doomscrollUntil = until;
        if (until) {
          state.thinkDue = Math.max(state.thinkDue || 0, until);
          appendDayEntry(mind, {
            at: feedAt,
            clock: formatClock(state.clockMinutes),
            action: "doomscroll",
            target: feed.query,
            feeling: "glazed",
            thought: `I watched ${watched} short videos about ${feed.query}.`,
            kind: "video",
          });
          const learned = addMemory(state.memory || [], {
            section: "memory",
            about: feed.query,
            text: `I lost track of time watching videos about ${feed.query}; one was called "${videos[0].title}".`,
            source: videos[0].url,
            strength: 0.55,
          });
          mind.memories = learned.memories;
          state.memory = learned.memories;
          memoryDirty = true;
          saveMemory();
          notify("memory");
        } else {
          state.thinkDue = Math.min(state.thinkDue || feedAt, feedAt);
          appendDayEntry(mind, {
            at: feedAt,
            clock: formatClock(state.clockMinutes),
            action: "doomscroll",
            target: feed.query,
            feeling: "flat",
            thought: "I tried to watch something but the screen stayed empty.",
            kind: "video",
          });
        }
        markDirty();
        saveWorld();
        notify("videos");
        notify("state");
      })
      .catch((error) => {
        const failedAt = Date.now();
        state.videoFeed = {
          source: "youtube",
          query,
          status: "error",
          error: String(error?.message || error).slice(0, 200),
          videos: [],
          at: failedAt,
          startedAt: 0,
          until: 0,
          endedAt: 0,
        };
        state.doomscrollUntil = 0;
        state.thinkDue = Math.min(state.thinkDue || failedAt, failedAt);
        markDirty();
        saveWorld();
        notify("videos");
        notify("state");
      })
      .finally(() => {
        videoBusy = false;
        markDirty();
        notify("state");
      });
    return { ok: true, query };
  }

  // A session is finite. The tick ends it even if no browser is open, and the
  // next thought becomes due immediately so he can look up from the screen.
  function tickDoomscroll(at) {
    if (!state.doomscrollUntil) return;
    if (at < state.doomscrollUntil) return;
    state.doomscrollUntil = 0;
    if (state.videoFeed) {
      state.videoFeed.status = "finished";
      state.videoFeed.endedAt = at;
    }
    state.thinkDue = Math.min(state.thinkDue || at, at);
    markDirty();
    notify("videos");
    notify("state");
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
        appendText(
          "fetch-log.jsonl",
          `${JSON.stringify({
            at: Date.now(),
            topic: clean,
            source: result.source || "",
            bytes: String(result.text || "").length,
            status: "ok",
          })}\n`,
        ).catch(() => {});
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
        appendText(
          "fetch-log.jsonl",
          `${JSON.stringify({
            at: Date.now(),
            topic: clean,
            source: "",
            bytes: 0,
            status: "error",
            error: String(error?.message || error).slice(0, 200),
          })}\n`,
        ).catch(() => {});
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
      let memories = mind.memories;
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
        const result = addMemory(memories, {
          section: "memory",
          about: cleanTopic,
          text: item.fact,
          quote: verified,
          source: reading.source,
          strength: 0.65,
        });
        memories = result.memories;
        if (result.added) added += 1;
      }
      mind.memories = memories;
      state.memory = memories;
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
    const result = decayMemories(mind.memories, { now: at });
    mind.memories = result.memories;
    state.memory = result.memories;
    mind.sweepAt = Date.now();
    mind.forgotten += result.forgotten.length;
    if (result.decayed.length || result.forgotten.length) {
      saveMemory();
      notify("memory");
      markDirty();
      notify("state");
    }
    return result;
  }

  function maybeSweep(at) {
    if (at - (mind.sweepAt || 0) < CONFIG.memory.sweepEveryMin * 60000) return;
    sweepMemory();
  }

  // A sale is its own journal card, saved immediately. A browser purchase and
  // a simulated buyer both come through here, so the two paths cannot drift.
  function recordSale(sale) {
    if (!sale?.ok) return false;
    addSaleEntry(state, sale);
    appendDayEntry(mind, {
      at: Date.now(),
      clock: formatClock(state.clockMinutes),
      action: "sold",
      target: sale.creation?.title || sale.title || "",
      feeling: "surprised",
      thought: "Someone wanted something I made.",
      kind: "sale",
    });
    memoryDirty = true;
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
      addSummary(state, { ...span, text, source, day: mind.dayIndex });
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

  function daySummaryText(entries, dayLog) {
    const thoughts = dayLog
      .filter((entry) => entry.thought)
      .slice(-6)
      .map((entry) => entry.thought);
    if (thoughts.length) return thoughts.join(" ");
    const texts = entries.map((entry) => entry.text);
    if (texts.length) return texts.join(" ");
    return "A quiet day. I mostly stayed in the district.";
  }

  async function compressDayCycle() {
    if (journal.days.length < CONFIG.library.daysPerCycle) return;
    const batch = journal.days.slice(0, CONFIG.library.daysPerCycle);
    const fromDay = batch[0]?.day ?? 0;
    const toDay = batch.at(-1)?.day ?? fromDay;
    const joined = batch
      .map((day) => `day ${day.day}: ${day.text}`)
      .join("\n");
    let text = "";
    try {
      text = await brain.summarize(
        [
          CREATURE.persona,
          `you are ${CREATURE.name}. Compress these ${batch.length} in-world days into one short first-person passage, 120-180 words.`,
          "Keep the emotional throughline and the things that changed. Do not list every day. No headings, no json.",
          joined,
        ].join("\n\n"),
      );
    } catch {
      text = "";
    }
    if (!text) {
      text = joined
        .replace(/day \d+:\s*/gi, "")
        .split(/(?<=\.)\s+/)
        .slice(0, 10)
        .join(" ")
        .slice(0, CONFIG.library.maxSummaryChars);
    }
    const entry = makeLibraryEntry(
      {
        kind: "day-cycle",
        title: `Days ${fromDay}–${toDay}`,
        summary: text,
        body: joined,
        at: Date.now(),
        meta: { fromDay, toDay, days: batch.length },
      },
      Date.now(),
    );
    if (entry) {
      library = [entry, ...library].slice(-CONFIG.library.maxEntries);
      libraryDirty = true;
      await saveLibrary();
      notify("library");
    }
    journal.days = journal.days.slice(CONFIG.library.daysPerCycle);
    journal.cycles += 1;
    journalDirty = true;
    await saveJournal();
    notify("journal");
  }

  async function summarizeDay(dayIndex, dayLog = []) {
    if (!ready || summarizingDay) return false;
    summarizingDay = true;
    try {
      const entries = journal.entries.filter((entry) => entry.day === dayIndex);
      const material = entries.map((entry) => entry.text).join("\n");
      const actions = dayLog
        .filter((entry) => entry.kind === "action")
        .slice(-30)
        .map(
          (entry) =>
            `${entry.clock || ""} ${entry.action || ""}${
              entry.target ? ` ${entry.target}` : ""
            }${entry.thought ? ` — ${entry.thought}` : ""}`,
        )
        .join("\n");
      let text = "";
      let source = "template";
      try {
        text = await brain.summarize(
          [
            CREATURE.persona,
            `you are ${CREATURE.name}. Summarize in-world day ${dayIndex} in 2-3 first-person sentences.`,
            "Say what happened and how it felt. Do not list every action. No headings, no json.",
            material ? `the day's journal:\n${material}` : "",
            actions ? `the day's actions:\n${actions}` : "",
          ]
            .filter(Boolean)
            .join("\n\n"),
        );
        if (text) source = "ollama";
      } catch {
        text = "";
      }
      if (!text) text = daySummaryText(entries, dayLog);
      const summary = {
        day: dayIndex,
        at: Date.now(),
        text: String(text).slice(0, CONFIG.library.maxSummaryChars),
        source,
        count: entries.length,
      };
      journal.days = [...journal.days, summary].slice(-48);
      journalDirty = true;
      await writeText(
        `days/day-${String(dayIndex).padStart(4, "0")}-summary.md`,
        `# day ${dayIndex}\n\n${summary.text}\n`,
      ).catch(() => {});
      await saveJournal();
      notify("journal");
      if (journal.days.length >= CONFIG.library.daysPerCycle) {
        await compressDayCycle();
      }
      return true;
    } finally {
      summarizingDay = false;
    }
  }

  function startJudge() {
    if (judging) return;
    const focus = focusOffering(state, offeringStores);
    if (!focus || state.inspecting?.id !== focus.id) return;
    if (offeringDistance(state, focus) > CONFIG.offering.interactRadius + 0.4) return;

    judging = true;
    const standing = standingFor(offeringStores, focus.from) || {
      kept: 0,
      tier: { name: "a new face" },
    };
    judgeOffering({ offering: focus, state, standing, brain })
      .then((verdict) => {
        const at = Date.now();
        const result = applyVerdict(state, offeringStores, focus.id, verdict, at);
        mind.memories = state.memory;
        // A judged offering is a concrete thing he can write to the recipient
        // about. The hook is what turns a generic letter into one specific
        // question or confession.
        if (
          focus.text &&
          (verdict?.verdict === "kept" || verdict?.verdict === "let_go")
        ) {
          state.mailHook = makeMailHook(
            {
              kind:
                verdict.verdict === "kept"
                  ? "offering-kept"
                  : "offering-let-go",
              text: focus.text,
              verdict: verdict.line,
              offeringId: focus.id,
              at,
            },
            at,
          );
        }
        if (result?.wantFulfilled) {
          archiveWant(result.wantFulfilled, {
            note: `A visitor left ${focus.text || "something"} and I kept it.`,
            by: focus.from || "a visitor",
            at,
            memory: false,
          });
          appendDayEntry(mind, {
            at,
            clock: formatClock(state.clockMinutes),
            action: "want",
            target: "fulfilled",
            feeling: "surprised",
            thought: `I asked for ${result.wantFulfilled.text.replace(/^I want /i, "")} and someone left it for me.`,
            kind: "want",
          });
        }
        appendDayEntry(mind, {
          at,
          clock: formatClock(state.clockMinutes),
          action: "offering",
          target: verdict?.verdict === "kept" ? "kept" : "let go",
          feeling: verdict?.verdict === "kept" ? "moved" : "unmoved",
          thought: verdict?.line || "",
          kind: "offering",
        });
        state.inspecting = null;
        state.focusOffering = null;
        state.dynamicTargets.inspect = [];
        offeringDirty = true;
        saveOfferings();
        memoryDirty = true;
        if (result?.memoryAdded) {
          saveMemory();
          notify("memory");
        }
        recordEntry(state, {
          at,
          action: "inspect",
          target: "offering",
          feeling: verdict?.verdict === "kept" ? "moved" : "unmoved",
          thought: verdict?.line || "",
          moodDelta: 0,
          wonder: "",
        });
        journalDirty = true;
        markDirty();
        notify("offerings");
        notify("state");
      })
      .catch((error) => {
        log.warn?.("judge failed:", error?.message || error);
        state.inspecting = null;
      })
      .finally(() => {
        judging = false;
      });
  }

  function maybeConsolidate(clockMinutes) {
    if (!ready || sleeping) return;
    if (clockMinutes < CONFIG.memory.sleepAtMinutes) return;
    if (mind.lastSleepDay >= mind.dayIndex) return;
    if (Date.now() - (mind.lastSleepAt || 0) < CONFIG.memory.minSleepGapMs) return;
    sleeping = true;
    consolidateMind({ mind, state, brain, now: Date.now() })
      .then((result) => {
        if (!result?.ok) return;
        state.memory = mind.memories;
        memoryDirty = true;
        saveMemory();
        notify("memory");
        notify("state");
      })
      .catch((error) => {
        // Do not retry a failing model every tick; wait out the sleep gap.
        mind.lastSleepAt = Date.now();
        log.warn?.("sleep failed:", error?.message || error);
      })
      .finally(() => {
        sleeping = false;
      });
  }

  async function consolidateNow() {
    if (sleeping) return { ok: false, error: "already sorting things out" };
    sleeping = true;
    try {
      const result = await consolidateMind({
        mind,
        state,
        brain,
        now: Date.now(),
        force: true,
      });
      if (result.ok) {
        state.memory = mind.memories;
        memoryDirty = true;
        await saveMemory();
        notify("memory");
        notify("state");
      }
      return result;
    } finally {
      sleeping = false;
    }
  }

  function worldStep() {
    if (!ready || !world) return;
    const dt = 1 / CONFIG.world.hz;
    tickDrift(state, dt);
    state.energy = driftEnergy(state.energy, dt);
    const beforeClock = state.clockMinutes;
    const nextClock = advanceClock(beforeClock, dt);
    if (nextClock < beforeClock) {
      const finished = mind.dayIndex;
      const dayLog = mind.dayLog.slice();
      mind.dayIndex = finished + 1;
      archiveDay(mind, finished).catch((error) => {
        log.warn?.("could not archive day:", error?.message || error);
      });
      summarizeDay(finished, dayLog).catch((error) => {
        log.warn?.("could not summarize day:", error?.message || error);
      });
      notify("memory");
    }
    state.clockMinutes = nextClock;
    maybeConsolidate(nextClock);
    const harvestChanged = tickNeeds(state, world, dt);
    if (harvestChanged) markDirty();
    const arrived = stepBody(state, world, dt);
    const portal = stepPortals(state, world, Date.now());
    if (portal) {
      markDirty();
      notify("state");
      notify("motion");
    }
    if (arrived) {
      markDirty();
      if (state.pendingLookup) {
        const pending = state.pendingLookup;
        state.pendingLookup = null;
        startLookup(pending.topic);
      }
      if (state.pendingMeal) {
        const meal = state.pendingMeal;
        state.pendingMeal = null;
        const result = applyNeedAction(
          state,
          world,
          { action: "order_food", food: meal.food },
          Date.now(),
        );
        if (result.ok) {
          state.energy = clamp01(state.energy + (result.energyBonus || 0));
        }
      }
      if (state.pendingMail) {
        const letter = state.pendingMail;
        state.pendingMail = null;
        composeAndSend(letter);
      }
      if (state.pendingScroll) {
        state.pendingScroll = null;
        startDoomscroll(Date.now());
      }
    }
    if (markSeen(state, world, Date.now())) {
      markDirty();
      notify("state");
    }

    const beforeFocus = state.focusOffering?.id || "";
    const found = noticeNearby(state, world, offeringStores, Date.now());
    if (found && beforeFocus !== found.id) {
      offeringDirty = true;
      markDirty();
      notify("offerings");
      notify("state");
    }
    if (state.inspecting) {
      if (
        !focusOffering(state, offeringStores) ||
        state.current?.action !== "inspect"
      ) {
        state.inspecting = null;
      } else if (arrived || state.phase === "acting") {
        startJudge();
      }
    }
    // A noticed offering the brain keeps ignoring becomes a physical stimulus,
    // the same way a newsletter intrudes into the next thought.
    if (
      state.focusOffering &&
      !state.inspecting &&
      !thinking &&
      state.phase !== "moving" &&
      Date.now() - state.focusOffering.at > CONFIG.offering.overrideAfterMs
    ) {
      state.thinkDue = Math.min(state.thinkDue, Date.now());
    }

    const key = motionKey(state);
    if (key !== lastMotionKey) {
      lastMotionKey = key;
      markDirty();
      notify("motion");
    }
  }

  function tick() {
    if (!ready || ticking) return;
    ticking = true;
    try {
      const at = Date.now();
      lastTickAt = at;
      tickLocks(state, at);
      tickNewsletter(state, at, placesOf(world));
      tickWonder(state, at);
      if (tickWants(state, at)) {
        markDirty();
        notify("state");
      }
      const sale = tickMarket(state, at);
      if (sale) recordSale(sale);
      maybeSweep(at);
      tickDoomscroll(at);
      // A committed trip to the cafe or restaurant runs to its end. Otherwise
      // the next timed thought can overwrite the goal halfway there and the
      // pending reading, meal, letter or scroll session never happens.
      const finishingErrand =
        state.phase === "moving" &&
        Boolean(
          state.pendingMeal ||
            state.pendingLookup ||
            state.pendingMail ||
            state.pendingScroll,
        );
      const scrolling =
        videoBusy || at < (Number(state.doomscrollUntil) || 0);
      if (at >= state.thinkDue && !thinking && !finishingErrand && !scrolling) {
        think();
      }
      if (at >= journal.nextAt) flushJournal();
      if (dirty && at - savedAt > AUTOSAVE_MS) saveWorld();
      if (memoryDirty && at - memorySavedAt > AUTOSAVE_MS) saveMemory();
      if (journalDirty && at - journalSavedAt > AUTOSAVE_MS) saveJournal();
      if (writingsDirty && at - writingsSavedAt > AUTOSAVE_MS) saveWritings();
      if (libraryDirty && at - librarySavedAt > AUTOSAVE_MS) saveLibrary();
      if (mailDirty && at - mailSavedAt > AUTOSAVE_MS) saveMail();
      if (offeringDirty && at - offeringsSavedAt > AUTOSAVE_MS) saveOfferings();
      notify("state");
    } finally {
      ticking = false;
    }
  }

  async function init() {
    const at = Date.now();
    selfCheck();
    world = await loadWorldManifest();
    offeringStores = await loadStores(at);
    for (const item of offeringStores.offerings) {
      const spot = clampToWorld(world, item.x, item.z);
      item.x = spot.x;
      item.z = spot.z;
      // Focus is deliberately not persisted. A noticed offering that outlived
      // the process goes back to waiting so it can be found again.
      if (item.state === "noticed") item.state = "waiting";
    }

    const savedConfig = await readJson("config.json", null);
    if (savedConfig) applyTuning(savedConfig);

    const savedWorld = await readJson("world.json", null);
    Object.assign(state, hydrateState(savedWorld?.state, at, world));
    ensureHarvest(state, world);
    pruneSeen(state, world);
    markSeen(state, world, at);
    lastMotionKey = motionKey(state);

    const savedJournal = await loadJournalStore(at);
    journal.entries = savedJournal.entries;
    journal.buffer = savedJournal.buffer;
    journal.nextAt = savedJournal.nextAt;
    journal.days = savedJournal.days;
    journal.cycles = savedJournal.cycles;
    state.journal = journal.entries;
    state.journalBuffer = journal.buffer;
    state.journalNextAt = journal.nextAt;

    const savedWritings = await loadWritingStore(at);
    writings = savedWritings.pieces;

    mailStore = normalizeMailStore(await readJson("mail.json", null), at);

    // Recover the most recent judged offering as a mail hook if the world file
    // did not carry one (for example, an older save). A hook is still only
    // written once; `usedAt` is preserved across restarts.
    const latestJudged = offeringStores.offerings
      .filter(
        (item) =>
          item.text && (item.state === "kept" || item.state === "let_go"),
      )
      .sort((a, b) => {
        const aAt = Math.max(a.keptAt || 0, a.seenAt || 0, a.at || 0);
        const bAt = Math.max(b.keptAt || 0, b.seenAt || 0, b.at || 0);
        return bAt - aAt;
      })[0];
    if (latestJudged) {
      const judgedAt = Math.max(
        latestJudged.keptAt || 0,
        latestJudged.seenAt || 0,
        latestJudged.at || 0,
      );
      if (!state.mailHook || judgedAt > (state.mailHook.at || 0)) {
        state.mailHook = makeMailHook(
          {
            kind:
              latestJudged.state === "kept"
                ? "offering-kept"
                : "offering-let-go",
            text: latestJudged.text,
            verdict: latestJudged.verdict,
            offeringId: latestJudged.id,
            at: judgedAt,
          },
          judgedAt,
        );
      }
    }
    if (mailTransportMode() === "outbox") {
      log.warn?.(
        "mail: no SMTP relay configured; letters stay in data/outbox/ (set PINO_SMTP_HOST and PINO_MAIL_FROM to deliver)",
      );
    }

    const savedLibrary = await loadLibraryStore(at);
    library = savedLibrary.entries;
    if (journal.days.length >= CONFIG.library.daysPerCycle) {
      compressDayCycle().catch((error) => {
        log.warn?.("could not compress day cycle:", error?.message || error);
      });
    }

    mind = await loadMind(at);
    state.memory = mind.memories;

    // Catch up on time that passed while the process was down.
    if (Date.now() - mind.sweepAt >= CONFIG.memory.sweepEveryMin * 60000) {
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
    await saveOfferings();
    await saveWritings();
    await saveLibrary();
    await saveMail();
    notify("state");
    notify("journal");
    notify("memory");
    notify("writings");
    notify("library");
    notify("mail");
    return { state, journal, mind };
  }

  function start() {
    if (started) return;
    started = true;
    timer = setInterval(tick, TICK_MS);
    worldTimer = setInterval(worldStep, 1000 / CONFIG.world.hz);
    // Do not wait a full second for the first snapshot or the first thought.
    if (Date.now() >= state.thinkDue) setTimeout(() => think(), 0);
    notify("motion");
  }

  function stop() {
    if (timer) clearInterval(timer);
    if (worldTimer) clearInterval(worldTimer);
    timer = null;
    worldTimer = null;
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
      version: 2,
      memories: mind.memories,
      dayIndex: mind.dayIndex,
      dayLog: mind.dayLog,
      lastSleepDay: mind.lastSleepDay,
      lastSleepAt: mind.lastSleepAt,
      sweepAt: mind.sweepAt,
      forgotten: mind.forgotten,
    });
    writeJsonSync("journal.json", {
      entries: state.journal,
      buffer: state.journalBuffer,
      nextAt: journal.nextAt,
      days: journal.days,
      cycles: journal.cycles,
    });
    writeJsonSync("writings.json", { version: 1, pieces: writings });
    writeJsonSync("library.json", { version: 1, entries: library });
    writeJsonSync("mail.json", mailStore);
    writeJsonSync("offerings.json", {
      version: 1,
      offerings: offeringStores.offerings,
    });
    writeJsonSync("visitors.json", {
      version: 1,
      visitors: offeringStores.visitors,
    });
  }

  /* ------------------------------------------------------------- controls -- */

  function act(action, target) {
    if (!ACTIONS[action]) return { ok: false, error: "unknown action" };
    const at = Date.now();
    state.mailOffer = mailOffer(state, world, mailStore, at, { busy: mailBusy });
    state.mailTargets = state.mailOffer.targets;
    state.videoOffer = videoOffer(state, world, at, { busy: videoBusy });
    let decision;
    try {
      decision = validateDecision(
        { action, target, feeling: "calm", thought: "you told me to." },
        state,
        at,
      );
    } catch (error) {
      return { ok: false, error: String(error?.message || error) };
    }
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
    applyNewsletter(state, makeNewsletter(placesOf(world)), Date.now());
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
    journal.days = [];
    journal.cycles = 0;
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
    const hits = recallMemories(state.memory, String(query || ""), {
      limit: 5,
    });
    if (hits.length) {
      memoryDirty = true;
      notify("memory");
    }
    return hits;
  }

  function offeringsPayload(visitorId) {
    return {
      ...offeringsFor(offeringStores, visitorId, Date.now()),
      wants: state.wants,
      want: state.wants[0] || null,
    };
  }

  function placeOffering(visitorId, text) {
    if (!ready || !world) return { ok: false, error: "the world is not ready" };
    const result = makeOffering({
      state,
      world,
      stores: offeringStores,
      visitorId,
      text,
      now: Date.now(),
    });
    if (result.ok) {
      offeringDirty = true;
      markDirty();
      saveOfferings();
      notify("offerings");
      notify("state");
    }
    return result;
  }

  function adminRemoveOffering(id) {
    const removed = removeOffering(offeringStores, id);
    if (removed) {
      offeringDirty = true;
      saveOfferings();
      notify("offerings");
      notify("state");
    }
    return { ok: removed };
  }

  function forgetMemory(id) {
    const result = forgetMemoryById(state.memory, id);
    if (!result.removed) return { ok: false, removed: 0 };
    mind.memories = result.memories;
    state.memory = result.memories;
    memoryDirty = true;
    saveMemory();
    notify("memory");
    notify("state");
    return { ok: true, removed: 1 };
  }

  async function fetchLog(limit = 50) {
    const raw = await readText("fetch-log.jsonl", "");
    return raw
      .trim()
      .split("\n")
      .filter(Boolean)
      .slice(-Math.max(1, Math.min(200, limit)))
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }

  function resetCreature() {
    const fresh = createState(Date.now());
    const spawn = spawnPoint(world);
    state.emotions = { ...fresh.emotions };
    state.energy = fresh.energy;
    state.body = { ...fresh.body, x: spawn.x, z: spawn.z };
    state.needs = { ...fresh.needs };
    state.inventory = { ...fresh.inventory };
    state.seen = {};
    state.knownTags = {};
    markSeen(state, world, Date.now());
    state.actionCounts = {};
    state.wants = [];
    state.wantHistory = [];
    state.lastWantAt = 0;
    state.wantVersion = 2;
    state.lastForageAt = 0;
    state.lastDrinkAt = 0;
    state.lastOrderAt = 0;
    state.pendingMeal = null;
    state.pendingMail = null;
    state.mailOffer = null;
    state.mailTargets = [];
    state.mailHook = null;
    state.videoFeed = null;
    state.videoOffer = null;
    state.pendingScroll = null;
    state.doomscrollUntil = 0;
    state.lastScrollAt = 0;
    state.scrollToday = 0;
    state.scrollDay = "";
    state.goal = null;
    state.phase = "acting";
    state.arrivedAt = Date.now();
    state.current = null;
    state.log = [];
    state.locks = [];
    state.newsletter = null;
    state.reading = null;
    state.pendingLookup = null;
    state.lastWriteAt = 0;
    state.wonder = null;
    state.thread = null;
    state.clockMinutes = CONFIG.world.startMinutes;
    state.intervalSec = CONFIG.thinkCalm;
    state.thinkDue = Date.now() + 1000;
    state.focusOffering = null;
    state.inspecting = null;
    state.dynamicTargets = { inspect: [] };
    state.body.speed = 0;
    lastMotionKey = "";
    // A reset is a clean mind, not just a clean body. Every memory and the day
    // log go; the next line has to be earned from here.
    mind = emptyMind(Date.now());
    state.memory = mind.memories;
    journal.entries = [];
    journal.buffer = [];
    journal.nextAt = Date.now() + CONFIG.journal.everyMin * 60000;
    state.journal = [];
    state.journalBuffer = [];
    state.journalNextAt = journal.nextAt;
    markDirty();
    memoryDirty = true;
    journalDirty = true;
    saveWorld();
    saveMemory();
    saveJournal();
    notify("state");
    notify("memory");
    notify("journal");
    notify("motion");
    return { ok: true };
  }

  // Admin/testing helpers. `offer-test` drops a new offering a metre from the
  // body so perception and the judge can be exercised without waiting for a
  // random walk; `inspect-offering` commits the action the brain would choose.
  function debugOffer(visitorId, text = "a small smooth stone") {
    const result = placeOffering(visitorId, text);
    if (!result.ok) return result;
    result.offering.x = state.body.x + 1;
    result.offering.z = state.body.z;
    offeringDirty = true;
    saveOfferings();
    notify("offerings");
    notify("state");
    return result;
  }

  function setClock(minutes) {
    const value = ((Number(minutes) || 0) % 1440 + 1440) % 1440;
    state.clockMinutes = value;
    markDirty();
    notify("state");
    return { ok: true, clock: value };
  }

  function makeHungry() {
    state.needs.hunger = 0.92;
    state.needs.rest = 0.85;
    state.needs.curiosity = 0.9;
    state.inventory.berry = Math.max(2, Number(state.inventory.berry) || 0);
    state.lastForageAt = 0;
    state.lastDrinkAt = 0;
    state.lastOrderAt = 0;
    markDirty();
    notify("state");
    return { ok: true, needs: { ...state.needs }, berries: state.inventory.berry };
  }

  function debugInspect() {
    const focus = focusOffering(state, offeringStores);
    if (!focus) return { ok: false, error: "no offering in focus" };
    const decision = {
      action: "inspect",
      target: inspectTags(world)[0] || "",
      feeling: feelingFrom(state.emotions, state.energy),
      thought: "I want to see what this is.",
      source: "admin",
    };
    decision.wasted = isLocked(state, "inspect", Date.now());
    commit(decision, Date.now());
    // A manual inspection gets a moment to walk there before the next thought
    // replaces it; normal play keeps the usual schedule.
    state.thinkDue = Date.now() + 5000;
    notify("state");
    return { ok: true, offering: focus.id };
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

  function health() {
    return {
      ready,
      started,
      ticking: ready && started && lastTickAt > 0 && Date.now() - lastTickAt < 5000,
      lastTickAt,
    };
  }

  return {
    init,
    start,
    stop,
    health,
    snapshot,
    nextMotion() {
      motionSeq += 1;
      return motionFrame(state, motionSeq);
    },
    reloadWorld(next) {
      world = next;
      let level = Number(state.body.level) || 0;
      if (!areaAt(world, state.body.x, state.body.z, level)) level = 0;
      const spot = clampToWorld(world, state.body.x, state.body.z, 0.08, level);
      state.body.x = spot.x;
      state.body.z = spot.z;
      state.body.level = level;
      pruneSeen(state, world);
      for (const item of offeringStores.offerings) {
        const itemSpot = clampToWorld(world, item.x, item.z);
        item.x = itemSpot.x;
        item.z = itemSpot.z;
      }
      state.goal = null;
      state.phase = "idle";
      state.body.speed = 0;
      markDirty();
      notify("state");
      notify("motion");
      return { ok: true };
    },
    think,
    startLookup,
    startWriting,
    writingsPayload,
    publishedWritings,
    mailPayload,
    mailAdmin,
    addMailRecipient,
    removeMailRecipient,
    clearMailOutbox,
    libraryPayload,
    resolveWant,
    flushJournal,
    sweepMemory,
    act,
    newsletter,
    lock,
    clearJournal,
    setTuning,
    resetTuning: resetTuningValues,
    setBrainMode,
    ask,
    offeringsPayload,
    placeOffering,
    adminRemoveOffering,
    debugOffer,
    debugInspect,
    makeHungry,
    setClock,
    saveAll,
    forgetMemory,
    consolidateNow,
    fetchLog,
    resetCreature,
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
    get mind() {
      return mind;
    },
    get world() {
      return world;
    },
    get ready() {
      return ready;
    },
  };
}
