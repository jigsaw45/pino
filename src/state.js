import {
  ACTIONS,
  CONFIG,
  EMOTIONS,
  LOCK_REASONS,
  MESSAGE_EFFECTS,
  NEWS_TEMPLATES,
  PLACES,
  clamp01,
  pick,
  playableActions,
  rand,
} from "./config.js";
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
    log: [],
    locks: [],
    newsletter: null,
    reading: null,
    lastLookupAt: 0,
    messages: [],
    lastUserMessageAt: 0,
    lastPinoMessageAt: 0,
    current: null,
    brief: "",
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
  const counts = new Map();
  for (const entry of state.log) {
    if (entry.wasted || ACTIONS[entry.action]?.reserved) continue;
    counts.set(entry.action, (counts.get(entry.action) || 0) + 1);
  }
  let top = null;
  let topCount = 0;
  for (const [action, count] of counts) {
    if (count > topCount) {
      top = action;
      topCount = count;
    }
  }
  if (!top || topCount < CONFIG.overuseCount) return null;
  const reason = "you've been doing that a lot, so it's blocked for now";
  return addLock(state, top, reason, now) ? top : null;
}

export function tickLocks(state, now) {
  state.locks = activeLocks(state, now);
  if (now < state.nextLockAt) return;
  lockRandom(state, now);
  lockOverused(state, now);
  state.nextLockAt = now + rand(CONFIG.lockEveryMin, CONFIG.lockEveryMax) * 1000;
}

export function makeNewsletter() {
  const template = pick(NEWS_TEMPLATES);
  const place = pick(PLACES);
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

export function tickNewsletter(state, now) {
  if (now < state.nextNewsAt) return;
  applyNewsletter(state, makeNewsletter(), now);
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

export function pushMessage(state, message) {
  state.messages = [...state.messages, message].slice(-CONFIG.messageHistory);
  if (message.from === "you") state.lastUserMessageAt = message.at;
  else state.lastPinoMessageAt = message.at;
}

// A message from the person watching. Attention soothes loneliness a little
// no matter what was said; the keyword rules add a nudge on top.
export function receiveMessage(state, text, now) {
  const message = { from: "you", text: String(text).slice(0, 200), at: now };
  pushMessage(state, message);
  state.emotions.loneliness = clamp01(state.emotions.loneliness - 0.03);
  for (const rule of MESSAGE_EFFECTS) {
    if (!rule.match.test(message.text)) continue;
    for (const [name, amount] of Object.entries(rule.effects)) {
      if (!EMOTIONS.includes(name)) continue;
      state.emotions[name] = clamp01(state.emotions[name] + amount);
    }
  }
}

export function pinoSay(state, text, now) {
  const clean = String(text || "").trim();
  if (!clean) return null;
  const message = { from: "pino", text: clean.slice(0, 200), at: now };
  pushMessage(state, message);
  return message;
}

export function messageNeedsReply(state) {
  return state.lastUserMessageAt > state.lastPinoMessageAt;
}

export function tickDrift(state, dt) {
  state.emotions = driftEmotions(state.emotions, dt);
}
