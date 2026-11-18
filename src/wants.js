// Wants are the things the creature is asking for: not commands, but a list of
// specific desires. A want can be an object, a change to the world, a tool, an
// action, or anything else he can name. Each one carries a short reason so a
// visitor can understand why it matters to him.
import { CONFIG, clamp01 } from "./config.js";
import { queryTokens } from "./memory.js";

export const WANT_KINDS = ["world", "tool", "action", "object", "anything"];

const WANT_VERBS = new Set([
  "get",
  "find",
  "see",
  "build",
  "make",
  "walk",
  "explore",
  "learn",
  "have",
  "eat",
  "drink",
  "visit",
  "draw",
  "write",
  "play",
  "own",
  "grow",
  "plant",
  "sleep",
  "sit",
  "talk",
  "call",
  "read",
  "travel",
  "fly",
  "swim",
  "climb",
  "meet",
  "keep",
  "change",
  "fix",
  "create",
  "join",
  "start",
  "stop",
  "live",
  "work",
  "become",
  "help",
  "save",
  "spend",
  "give",
  "catch",
  "send",
  "bring",
  "take",
  "put",
  "set",
  "turn",
  "open",
  "close",
  "use",
  "try",
  "win",
  "share",
  "teach",
  "show",
  "tell",
  "ask",
  "answer",
  "follow",
  "watch",
  "listen",
  "sing",
  "dance",
  "cook",
  "bake",
  "paint",
]);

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
  let line = clean(raw.text ?? raw.want, CONFIG.want.maxChars);
  if (!line) return null;

  let kind = raw.kind;
  const kindTag = line.match(/\s*\[(world|tool|action|object|anything)\]\s*$/i);
  if (kindTag) {
    kind = kindTag[1];
    line = line.slice(0, kindTag.index).trim();
  }

  // Models sometimes put the reason inside the want. Split it out rather than
  // storing "I want X -- because Y" as the thing itself.
  let why = clean(raw.why ?? raw.reason, CONFIG.want.maxWhyChars);
  const because = line.match(/^(.*?)\s+(?:--\s*)?because\s+(.+)$/i);
  if (because) {
    line = because[1].trim();
    if (!why) why = because[2].trim();
  }
  why = why.replace(/^because\s+/i, "");

  // Small models frequently return a bare phrase even when the schema asks for
  // first person. Turn a verb phrase into "I want to ..." and a noun phrase into
  // "I want ...", without changing what was actually asked for.
  if (/^I['’]d like\b/i.test(line)) line = line.replace(/^I['’]d like\b/i, "I want");
  if (/^I need\b/i.test(line)) line = line.replace(/^I need\b/i, "I want");
  if (/^(it|it['’]s|there|that|this|i['’]m|we|they|he|she|you)\b/i.test(line)) {
    return null;
  }
  if (!/^I want\b/i.test(line)) {
    const first = line.split(/\s+/)[0]?.toLowerCase() || "";
    line = WANT_VERBS.has(first) ? `I want to ${line}` : `I want ${line}`;
  } else {
    const bareVerb = line.match(/^I want\s+([a-z']+)\b(.*)$/i);
    if (bareVerb && WANT_VERBS.has(bareVerb[1].toLowerCase())) {
      line = `I want to ${line.slice("I want ".length)}`;
    }
  }

  // Turn implementation language back into a desire: "a new feature that lets
  // me walk on water" means "I want to walk on water".
  line = line
    .replace(
      /^I want (?:a|the) (?:new )?(?:world )?feature (?:that|which) (?:allows|lets|would allow|would let) me (?:to )?/i,
      "I want to ",
    )
    .replace(
      /^I want (?:a|the) (?:new )?tool (?:that|which) (?:allows|lets) me (?:to )?/i,
      "I want to ",
    )
    .replace(/\s+that exists in the (?:food )?field.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();

  // Wants are first person and specific. Generic placeholders from the model
  // (or from an old single-want store) are not useful in a list.
  if (!/^I want\b/i.test(line)) return null;
  if (/\b(feature|field|schema|specific thing)\b/i.test(line)) return null;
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
  if (bodyWords.length < 2) return null;
  const contentWords = bodyWords.filter(
    (word) => !generic.has(word.toLowerCase()),
  );
  if (contentWords.length < CONFIG.want.minContentWords) return null;
  const keywords = [...new Set(
    (Array.isArray(raw.keywords) ? raw.keywords : [])
      .map((word) => clean(word, 30).toLowerCase())
      .filter(Boolean),
  )].slice(0, 10);
  const finalKind = kindOf(kind);
  if (!why) {
    why =
      finalKind === "world"
        ? "Because I want to see what else could be here."
        : finalKind === "tool"
          ? "Because it would let me do something I cannot do now."
          : finalKind === "action"
            ? "Because I want to know what it feels like."
            : finalKind === "object"
              ? "Because I keep thinking about it."
              : "Because it has been on my mind.";
  }
  return {
    id: clean(raw.id, 80) || `w-${hash(`${line.toLowerCase()}|${why.toLowerCase()}`)}`,
    text: line,
    why,
    kind: finalKind,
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

function sameText(a, b) {
  return clean(a?.text).toLowerCase() === clean(b?.text).toLowerCase();
}

function sameWant(a, b) {
  return sameText(a, b) && (a?.about || "") === (b?.about || "");
}

function repeatsHistory(state, next) {
  const history = (state.wantHistory || []).slice(-CONFIG.want.maxHistory);
  return history.some(
    (want) =>
      sameText(want, next) ||
      (next.about && want.about && want.about === next.about),
  );
}

export function canAddWant(state, now = Date.now()) {
  const last = Number(state.lastWantAt) || 0;
  return !last || now - last >= CONFIG.want.everyMs;
}

// One new want per real day, but unresolved wants stack. Repeating the same
// want refreshes its reason, a want in recent history is refused, and a full
// shelf refuses another until one is resolved.
export function addWant(state, request, now = Date.now()) {
  const next = normalizeWant(request, now);
  if (!next) return null;
  const wants = activeWants(state);
  const existing = wants.find((want) => sameWant(want, next));
  if (existing) {
    if (next.why) existing.why = next.why;
    if (next.kind !== "anything") existing.kind = next.kind;
    return existing;
  }
  if (!canAddWant(state, now)) return null;
  if (repeatsHistory(state, next)) return null;
  if (wants.length >= CONFIG.want.maxActive) return null;
  state.wants = [...wants, next];
  state.lastWantAt = now;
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
      changed = true;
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
  fulfilled.resolution = `A visitor left ${clean(text, 200)} and I kept it.`;
  pushHistory(state, fulfilled, now, {
    fulfilled: true,
    resolution: fulfilled.resolution,
  });
  state.wants = wants.filter((want) => want !== fulfilled);
  state.emotions.joy = clamp01((state.emotions.joy || 0) + 0.05);
  return fulfilled;
}

export function completeWant(state, { id, text, note, by }, now = Date.now()) {
  const wants = activeWants(state);
  const wanted = wants.find(
    (want) => (id && want.id === id) || (text && want.text === text),
  );
  if (!wanted) return null;
  wanted.fulfilledAt = now;
  wanted.fulfilledBy = clean(by, 80) || "a visitor";
  wanted.resolution = clean(note, CONFIG.want.maxWhyChars) || "It got done.";
  pushHistory(state, wanted, now, {
    fulfilled: true,
    resolution: wanted.resolution,
  });
  state.wants = wants.filter((want) => want !== wanted);
  state.emotions.joy = clamp01((state.emotions.joy || 0) + 0.05);
  return wanted;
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
      why: "The streets feel louder when I am alone.",
      kind: "anything",
      about: "company",
      keywords: ["sit", "stay", "talk", "song", "company", "visit"],
    };
  }
  if ((emotions.boredom || 0) > 0.65) {
    return {
      text: "I want one new thing in the district that I have never seen before.",
      why: "I know every corner now, and the day is starting to feel small.",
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

export function wantLine(state, now = Date.now()) {
  const wants = activeWants(state);
  const recent = (state.wantHistory || [])
    .slice(-3)
    .map((want) => `"${want.text}"`)
    .join(" | ");
  const lines = wants.map((want) => {
    const why = want.why ? ` — because ${want.why}` : "";
    return `- ${want.text}${why} [${want.kind}]`;
  });
  if (!canAddWant(state, now)) {
    return `you already asked for today's want. you cannot add another until tomorrow.${
      lines.length ? `\nstill on your shelf:\n${lines.join("\n")}` : ""
    }${recent ? `\nrecent wants you have already asked for: ${recent}` : ""}`;
  }
  return `today's one new want is still open. name something specific that matters enough to keep all day.${
    lines.length ? `\nyou are still carrying:\n${lines.join("\n")}` : ""
  }${recent ? `\ndo not repeat a recent want: ${recent}` : ""}`;
}
