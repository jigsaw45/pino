// Wants are small, first-person requests the creature can put into words.
// They are not commands: a visitor can read the request and leave an offering,
// and a kept offering that matches the request fulfils it.
import { CONFIG, clamp01 } from "./config.js";
import { queryTokens } from "./memory.js";

function clean(value, max = CONFIG.want.maxChars) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function makeWant({ text, about = "", keywords = [], origin = "thinking" } = {}, now = Date.now()) {
  const line = clean(text);
  if (!line) return null;
  const words = [...new Set(keywords.map((word) => clean(word, 30).toLowerCase()))]
    .filter(Boolean)
    .slice(0, 8);
  return {
    text: line,
    about: clean(about, 40).toLowerCase(),
    keywords: words,
    origin,
    at: now,
    fulfilledAt: 0,
    fulfilledBy: "",
  };
}

function pushHistory(state, want, endedAt, extra = {}) {
  if (!want) return;
  state.wantHistory = [
    ...(state.wantHistory || []),
    { ...want, endedAt, ...extra },
  ].slice(-CONFIG.want.maxHistory);
}

export function setWant(state, request, now = Date.now()) {
  const next = makeWant(request, now);
  if (!next) return null;
  if (state.want?.text === next.text) {
    state.want.at = now;
    return state.want;
  }
  if (state.want && !state.want.fulfilledAt) {
    pushHistory(state, state.want, now, { expired: false, replaced: true });
  }
  state.want = next;
  return next;
}

export function tickWant(state, now = Date.now()) {
  if (!state.want) return false;
  if (state.want.fulfilledAt) {
    if (now - state.want.fulfilledAt > CONFIG.want.fulfilledTtlMs) {
      state.want = null;
      return true;
    }
    return false;
  }
  if (now - state.want.at > CONFIG.want.ttlMs) {
    pushHistory(state, state.want, now, { expired: true });
    state.want = null;
    return true;
  }
  return false;
}

export function wantMatches(want, text) {
  if (!want || want.fulfilledAt) return false;
  const haystack = String(text || "").toLowerCase();
  if (!haystack.trim()) return false;
  if (want.about && haystack.includes(want.about)) return true;
  const words = want.keywords?.length ? want.keywords : queryTokens(want.text);
  const loose = (word) => {
    if (haystack.includes(word)) return true;
    if (word.endsWith("y")) {
      if (haystack.includes(`${word.slice(0, -1)}ies`)) return true;
    }
    return haystack.includes(`${word}s`);
  };
  return words.some((word) => word.length > 2 && loose(word));
}

export function fulfillWant(state, { text, by }, now = Date.now()) {
  if (!state.want || !wantMatches(state.want, text)) return null;
  const fulfilled = state.want;
  fulfilled.fulfilledAt = now;
  fulfilled.fulfilledBy = by || "a visitor";
  pushHistory(state, fulfilled, now, { fulfilled: true });
  state.want = null;
  state.emotions.joy = clamp01((state.emotions.joy || 0) + 0.05);
  return fulfilled;
}

// The fake brain asks for something when a need is loud enough.
export function wantFor(state) {
  const needs = state.needs || {};
  const emotions = state.emotions || {};
  if ((needs.hunger || 0) > 0.62) {
    return {
      text: "I want something to eat.",
      about: "food",
      keywords: ["berry", "food", "apple", "carrot", "eat"],
    };
  }
  if ((needs.rest || 0) > 0.72) {
    return {
      text: "I want somewhere quiet to sleep.",
      about: "rest",
      keywords: ["sleep", "quiet", "blanket", "bench", "rest"],
    };
  }
  if ((emotions.loneliness || 0) > 0.55) {
    return {
      text: "I want someone to sit with me for a while.",
      about: "company",
      keywords: ["sit", "stay", "talk", "song", "company", "visit"],
    };
  }
  if ((emotions.boredom || 0) > 0.65) {
    return {
      text: "I want something I have not seen before.",
      about: "novelty",
      keywords: ["new", "story", "song", "drawing", "strange", "look"],
    };
  }
  if ((needs.curiosity || 0) > 0.6) {
    return {
      text: "I want to know what is beyond the fence.",
      about: "fence",
      keywords: ["fence", "beyond", "outside", "path", "know"],
    };
  }
  return null;
}

export function wantLine(state) {
  if (!state.want) return "you do not want anything in particular right now.";
  return `you want: ${state.want.text}`;
}
