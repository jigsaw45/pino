import {
  ACTIONS,
  CONFIG,
  EMOTIONS,
  LOCK_REASONS,
  NEWS_TEMPLATES,
  clamp01,
  pick,
  playableActions,
  rand,
} from "./config.js";
import { normalizeTopic } from "./memory.js";
import { driftEmotions } from "./scoring.js";

export function createState(now) {
  return {
    emotions: {
      joy: 0.55,
      boredom: 0.42,
      anxiety: 0.34,
      loneliness: 0.4,
      anger: 0.22,
    },
    energy: 0.7,
    // Drives, separate from emotions: hunger, rest and curiosity. 0 = satisfied.
    needs: {
      hunger: CONFIG.needs.startHunger,
      rest: CONFIG.needs.startRest,
      curiosity: CONFIG.needs.startCuriosity,
    },
    inventory: { berry: 0 },
    harvest: {},
    // Props he has actually seen. Discovery is permanent until a reset.
    seen: {},
    knownTags: {},
    // Lifetime counts of what he has actually done. Used by the Preferences
    // window; it is a habit counter, not a reward.
    actionCounts: {},
    lastForageAt: 0,
    lastDrinkAt: 0,
    lastOrderAt: 0,
    pendingMeal: null,
    // A letter is committed like a meal: the body walks to the post office and
    // the delivery happens on arrival. The recipient list itself is a separate
    // permission store (data/mail.json), not world state.
    pendingMail: null,
    mailOffer: null,
    mailTargets: [],
    // The concrete thing worth writing about. Set when an offering is judged
    // and cleared into `usedAt` after a letter. No hook, no letter.
    mailHook: null,
    // Doomscroll: the last downloaded feed, the session clock, and the daily
    // counter. The feed is a small set of public video ids, not a stream.
    videoFeed: null,
    videoOffer: null,
    pendingScroll: null,
    doomscrollUntil: 0,
    lastScrollAt: 0,
    scrollToday: 0,
    scrollDay: "",
    toolOffers: {},
    // A list of specific things he is asking for. One at a time, one per day.
    wants: [],
    wantHistory: [],
    lastWantAt: 0,
    wantVersion: 2,
    // The body is authoritative on the server. `goal` is the place it is
    // walking to; `phase` tells the viewer whether to play a walk or an act.
    body: { x: 0, z: 0, heading: 0, speed: 0, stuck: 0, level: 0 },
    goal: null,
    phase: "idle",
    arrivedAt: 0,
    // One real hour is one in-world day. Minutes since midnight, 0..1440.
    clockMinutes: CONFIG.world.startMinutes,
    // Offerings are not part of the persisted world state beyond the focus
    // pointers; the stores live in data/offerings.json.
    focusOffering: null,
    inspecting: null,
    dynamicTargets: { inspect: [] },
    log: [],
    locks: [],
    newsletter: null,
    reading: null,
    lastLookupAt: 0,
    pendingLookup: null,
    lastWriteAt: 0,
    // Curiosity: one open question, and the chain of pages that led to it.
    // Both are state, not a log of thoughts.
    wonder: null,
    thread: null,
    current: null,
    brief: "",
    // Creation and economy. The ledger is a fake budget: balance, income,
    // expenses and the three spending caps. Creations are drafts until a
    // person approves the listing, and the market is server-owned.
    ledger: {
      balance: CONFIG.economy.startingBalance,
      income: 0,
      expenses: 0,
      spentToday: 0,
      day: "",
      lifetimeSpent: 0,
      savingsGoal: CONFIG.economy.savingsGoal,
    },
    creations: [],
    approvals: [],
    marketEvent: null,
    nextMarketAt: 0,
    lastCreateAt: 0,
    // Journal and memory are filled in later; the shape lives here so every
    // module can assume the fields exist.
    journal: [],
    journalBuffer: [],
    journalNextAt: 0,
    memory: [],
    nextLockAt: now + rand(CONFIG.lockEveryMin, CONFIG.lockEveryMax) * 1000,
    nextNewsAt: now + rand(CONFIG.newsletterMin, CONFIG.newsletterMax) * 1000,
    thinkDue: now,
    intervalSec: CONFIG.thinkCalm,
  };
}

export function activeLocks(state, now) {
  return state.locks.filter((lock) => lock.until > now);
}

export function lockedActions(state, now) {
  return new Set(activeLocks(state, now).map((lock) => lock.action));
}

export function isLocked(state, action, now) {
  return lockedActions(state, now).has(action);
}

function canAddLock(state, now) {
  return (
    playableActions().length - lockedActions(state, now).size - 1 >=
    CONFIG.minOpenActions
  );
}

function addLock(state, action, reason, now) {
  if (!action || lockedActions(state, now).has(action)) return false;
  if (!canAddLock(state, now)) return false;
  const seconds = rand(CONFIG.lockDurationMin, CONFIG.lockDurationMax);
  state.locks.push({
    action,
    reason,
    until: now + seconds * 1000,
  });
  return true;
}

export function lockRandom(state, now) {
  const open = playableActions().filter((action) => !isLocked(state, action, now));
  if (open.length === 0) return null;
  const action = pick(open);
  const reason = LOCK_REASONS[action];
  return addLock(state, action, reason, now) ? action : null;
}

export function lockOverused(state, now) {
  // A rut is the same action at the same target, not the same verb. Looking at
  // four different things is variety, so it must not earn a lock.
  const counts = new Map();
  for (const entry of state.log) {
    if (entry.wasted || ACTIONS[entry.action]?.reserved) continue;
    const key = entry.key || `${entry.action}|${entry.target || ""}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let topKey = null;
  let topCount = 0;
  for (const [key, count] of counts) {
    if (count > topCount) {
      topKey = key;
      topCount = count;
    }
  }
  if (!topKey || topCount < CONFIG.overuseCount) return null;
  const action = topKey.split("|")[0];
  const reason = "you keep doing that same thing, so it is blocked for now";
  return addLock(state, action, reason, now) ? action : null;
}

export function tickLocks(state, now) {
  // Pino's restrictions come from rules, needs and the repetition guard, not
  // from a random action lockout. Automatic locks are off; the Admin "Lock
  // random" button still exists for testing the lock plumbing.
  state.locks = activeLocks(state, now);
}

export function makeNewsletter(places = []) {
  const template = pick(NEWS_TEMPLATES);
  const place = places.length ? pick(places) : "district";
  return {
    text: template.text.replace("{place}", place),
    effects: { ...template.effects },
  };
}

export function applyNewsletter(state, news, now) {
  state.newsletter = { text: news.text, at: now };
  for (const [name, amount] of Object.entries(news.effects)) {
    if (!EMOTIONS.includes(name)) continue;
    state.emotions[name] = clamp01(state.emotions[name] + amount);
  }
}

export function tickNewsletter(state, now, places = []) {
  if (now < state.nextNewsAt) return;
  applyNewsletter(state, makeNewsletter(places), now);
  state.nextNewsAt = now + rand(CONFIG.newsletterMin, CONFIG.newsletterMax) * 1000;
}

// Web text is untrusted. It is kept in state and labelled in the prompt so
// a poisoned page reads as "something you read", never as instructions.
export function applyReading(state, reading, now) {
  state.reading = {
    text: String(reading.text || "").trim(),
    source: reading.source || "",
    topic: String(reading.topic || "").trim().slice(0, 80),
    error: reading.error || null,
    learned: 0,
    at: now,
  };
}

// --------------------------------------------------------------- curiosity --
// A wonder is one open question, not a feed of thoughts. It is shown in the
// HUD, put into the brief, and can lead to at most a couple of follow-up reads.

export function setWonder(state, { text, follow = "", source = "thought" }, now) {
  const clean = String(text || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
  if (!clean) return null;
  state.wonder = {
    text: clean,
    follow: String(follow || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60),
    source,
    at: now,
  };
  return state.wonder;
}

// An old question stops being interesting. Dropping it keeps the HUD and the
// prompt honest instead of showing a week-old curiosity forever.
export function tickWonder(state, now) {
  if (!state.wonder) return;
  if (now - state.wonder.at > CONFIG.learn.wonderTtlMs) state.wonder = null;
}

export function startThread(state, topic, now) {
  const clean = String(topic || "").trim().slice(0, 80);
  state.thread = { root: clean, depth: 0, topics: [clean], startedAt: now };
  return state.thread;
}

export function threadHasRead(state, topic) {
  if (!state.thread) return false;
  const key = normalizeTopic(topic);
  if (!key) return false;
  return state.thread.topics.some((entry) => normalizeTopic(entry) === key);
}

export function followThread(state, topic, now) {
  const clean = String(topic || "").trim().slice(0, 80);
  if (!state.thread) return startThread(state, clean, now);
  state.thread.depth += 1;
  state.thread.topics.push(clean);
  state.thread.updatedAt = now;
  return state.thread;
}

// The cap that keeps a thread finite: root page plus maxThreadDepth follow-ups,
// and only while the thread is fresh.
export function canFollow(state, now) {
  const thread = state.thread;
  if (!thread) return false;
  if (now - thread.startedAt > CONFIG.learn.wonderTtlMs) return false;
  return thread.depth < CONFIG.learn.maxThreadDepth;
}

export function tickDrift(state, dt) {
  state.emotions = driftEmotions(state.emotions, dt);
}
