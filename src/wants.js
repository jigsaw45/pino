// Wants are the things the creature is asking for: not commands, but a list of
// specific desires. A want can be an object, a change to the world, a tool, an
// action, or anything else he can name. Each one carries a short reason so a
// visitor can understand why it matters to him.
import { CONFIG, clamp01 } from "./config.js";
import { queryTokens } from "./memory.js";

export const WANT_KINDS = ["world", "tool", "action", "object", "anything"];

function clean(value, max = CONFIG.want.maxChars) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function kindOf(value) {
  const kind = clean(value, 20).toLowerCase();
  return WANT_KINDS.includes(kind) ? kind : "anything";
}

function hash(value) {
  let h = 5381;
  for (let i = 0; i < value.length; i += 1) {
    h = ((h << 5) + h + value.charCodeAt(i)) >>> 0;
  }
  return h.toString(36);
}

export function normalizeWant(raw, now = Date.now()) {
  if (!raw || typeof raw !== "object") return null;
  const line = clean(raw.text ?? raw.want, CONFIG.want.maxChars);
  if (!line) return null;
  // Wants are first person and specific. Generic placeholders from the model
  // (or from an old single-want store) are not useful in a list.
  if (!/^I want\b/i.test(line)) return null;
  if (
    /^(i\s+want\s+)?(a\s+)?(new feature(\s+or\s+object)?(\s+in\s+the\s+world)?|specific thing(\s+you\s+want)?|thing|something|anything|object(\s+in\s+the\s+world)?)[.!]?$/i.test(
      line,
    )
  ) {
    return null;
  }
  if (
    /^(i\s+want\s+)?(nothing|none|null|nil|n\/a|empty|no|anything|something)[.!]?$/i.test(
      line,
    )
  ) {
    return null;
  }
  const why = clean(raw.why ?? raw.reason, CONFIG.want.maxWhyChars).replace(
    /^because\s+/i,
    "",
  );
  const body = line.replace(/^I want\s+/i, "").replace(/[.!?]+$/, "");
  const bodyWords = body.split(/\s+/).filter(Boolean);
  const generic = new Set([
    "a",
    "an",
    "the",
    "one",
    "two",
    "three",
    "some",
    "more",
    "new",
    "thing",
    "things",
    "something",
    "anything",
    "stuff",
    "feature",
    "features",
    "object",
    "objects",
    "world",
    "it",
    "in",
    "or",
    "and",
    "to",
    "of",
  ]);
  if (bodyWords.length < 3) return null;
  if (bodyWords.every((word) => generic.has(word.toLowerCase()))) return null;
  const keywords = [...new Set(
    (Array.isArray(raw.keywords) ? raw.keywords : [])
      .map((word) => clean(word, 30).toLowerCase())
      .filter(Boolean),
  )].slice(0, 10);
  return {
    id: clean(raw.id, 80) || `w-${hash(`${line.toLowerCase()}|${why.toLowerCase()}`)}`,
    text: line,
    why,
    kind: kindOf(raw.kind),
    about: clean(raw.about, 40).toLowerCase(),
    keywords,
    origin: clean(raw.origin, 30) || "thinking",
    at: Number(raw.at) || now,
    fulfilledAt: Number(raw.fulfilledAt) || 0,
    fulfilledBy: clean(raw.fulfilledBy, 80),
  };
}

export function makeWant(request, now = Date.now()) {
  return normalizeWant(request, now);
}

export function activeWants(state) {
  if (!Array.isArray(state.wants)) {
    state.wants = state.want ? [normalizeWant(state.want)].filter(Boolean) : [];
  }
  return state.wants;
}

function pushHistory(state, want, endedAt, extra = {}) {
  if (!want) return;
  state.wantHistory = [
    ...(state.wantHistory || []),
    { ...want, endedAt, ...extra },
  ].slice(-CONFIG.want.maxHistory);
}

function sameWant(a, b) {
  return (
    clean(a?.text).toLowerCase() === clean(b?.text).toLowerCase() &&
    (a?.about || "") === (b?.about || "")
  );
}

// Add a want to the list. Repeating the same text refreshes its reason and
// timestamp instead of creating a duplicate. When the list is full, the oldest
// open want is let go first.
export function addWant(state, request, now = Date.now()) {
  const next = normalizeWant(request, now);
  if (!next) return null;
  const wants = activeWants(state);
  const existing = wants.find((want) => sameWant(want, next));
  if (existing) {
    existing.at = now;
    if (next.why) existing.why = next.why;
    if (next.kind !== "anything") existing.kind = next.kind;
    return existing;
  }
  if (wants.length >= CONFIG.want.maxActive) {
    const oldest = [...wants].sort((a, b) => (a.at || 0) - (b.at || 0))[0];
    pushHistory(state, oldest, now, { expired: false, replaced: true });
    state.wants = wants.filter((want) => want !== oldest);
  } else {
    state.wants = wants;
  }
  state.wants.push(next);
  return next;
}

// Backward-compatible name for older callers. New code should use addWant.
export function setWant(state, request, now = Date.now()) {
  return addWant(state, request, now);
}

export function tickWants(state, now = Date.now()) {
  const wants = activeWants(state);
  if (!wants.length) return false;
  let changed = false;
  const kept = [];
  for (const want of wants) {
    if (want.fulfilledAt) {
      if (now - want.fulfilledAt > CONFIG.want.fulfilledTtlMs) {
        changed = true;
        continue;
      }
      kept.push(want);
      continue;
    }
    if (now - (want.at || 0) > CONFIG.want.ttlMs) {
      pushHistory(state, want, now, { expired: true });
      changed = true;
      continue;
    }
    kept.push(want);
  }
  state.wants = kept;
  return changed;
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
  const wants = activeWants(state);
  const fulfilled = wants.find((want) => wantMatches(want, text));
  if (!fulfilled) return null;
  fulfilled.fulfilledAt = now;
  fulfilled.fulfilledBy = clean(by, 80) || "a visitor";
  pushHistory(state, fulfilled, now, { fulfilled: true });
  state.wants = wants.filter((want) => want !== fulfilled);
  state.emotions.joy = clamp01((state.emotions.joy || 0) + 0.05);
  return fulfilled;
}

// The fake brain asks for something when a need is loud enough. The text is
// deliberately specific and carries a reason, because a list of vague wants is
// not useful to him or to a visitor reading it.
export function wantFor(state) {
  const needs = state.needs || {};
  const emotions = state.emotions || {};
  if ((needs.hunger || 0) > 0.62) {
    return {
      text: "I want a bowl of something warm to eat.",
      why: "Berries are never enough when I am this hungry.",
      kind: "object",
      about: "food",
      keywords: ["berry", "food", "apple", "carrot", "eat", "warm", "bowl"],
    };
  }
  if ((needs.rest || 0) > 0.72) {
    return {
      text: "I want a dry, quiet place to sleep.",
      why: "The ground is cold and the night is long.",
      kind: "world",
      about: "rest",
      keywords: ["sleep", "quiet", "blanket", "bench", "rest", "dry"],
    };
  }
  if ((emotions.loneliness || 0) > 0.55) {
    return {
      text: "I want someone to sit with me until the sun goes down.",
      why: "The yard feels louder when I am alone.",
      kind: "anything",
      about: "company",
      keywords: ["sit", "stay", "talk", "song", "company", "visit"],
    };
  }
  if ((emotions.boredom || 0) > 0.65) {
    return {
      text: "I want one new thing in the yard that I have never seen before.",
      why: "I know every stone now, and the day is starting to feel small.",
      kind: "world",
      about: "novelty",
      keywords: ["new", "story", "song", "drawing", "strange", "look"],
    };
  }
  if ((needs.curiosity || 0) > 0.6) {
    return {
      text: "I want to know what is beyond the fence.",
      why: "Something moves out there when the wind drops.",
      kind: "world",
      about: "fence",
      keywords: ["fence", "beyond", "outside", "path", "know"],
    };
  }
  return null;
}

export function wantLine(state) {
  const wants = activeWants(state);
  if (!wants.length) return "you do not want anything in particular right now.";
  const lines = wants.map((want) => {
    const why = want.why ? ` — because ${want.why}` : "";
    return `- ${want.text}${why} [${want.kind}]`;
  });
  return `things you want right now:\n${lines.join("\n")}`;
}
