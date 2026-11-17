import { CONFIG } from "./config.js";

// The mind is three small markdown files, indexed here as data:
//
//   memory  what I remember, what it meant, who I am around
//   skills  how I worked out doing things
//   tools   what the world lets me do
//
// A memory is first person, not an encyclopedia fact. Recall matches the
// subject and the words in the line, then reinforces what it used. At the end
// of an in-world day he sleeps and rewrites what mattered (src/mind.js).
export const SECTIONS = ["memory", "skills", "tools"];
export const SECTION_TITLES = {
  memory: "what I remember",
  skills: "what I have worked out",
  tools: "what the world lets me do",
};

const DAY_MS = 86400000;

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "at", "is", "are",
  "was", "were", "it", "this", "that", "with", "for", "about", "what", "why",
  "how", "do", "does", "did", "you", "your", "i", "me", "my", "from", "by",
  "as", "be", "been", "there", "here", "some", "any", "can", "could", "would",
  "not", "but", "so", "if", "then", "than", "just", "like", "get", "got",
]);

function text(value, max) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function clamp01(value) {
  return Math.max(0, Math.min(1, Number(value) || 0));
}

function hash(value) {
  let h = 5381;
  for (let i = 0; i < value.length; i += 1) {
    h = ((h << 5) + h + value.charCodeAt(i)) >>> 0;
  }
  return h.toString(36);
}

export function normalizeTopic(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

export function normalizeMemory(raw) {
  if (!raw || typeof raw !== "object") return null;
  const section = SECTIONS.includes(raw.section) ? raw.section : "memory";
  const about = normalizeTopic(raw.about ?? raw.topic);
  const line = text(raw.text ?? raw.fact, 260);
  if (!about || !line) return null;
  const strength = clamp01(raw.strength ?? raw.confidence ?? 0.5) || 0.5;
  return {
    id: text(raw.id, 80) || `m-${section}-${hash(`${about}|${line.toLowerCase()}`)}`,
    section,
    about,
    text: line,
    // Provenance only. It is data, never a command.
    quote: text(raw.quote, 300),
    source: text(raw.source, 300),
    addedAt: Number(raw.addedAt) || 0,
    strength,
    timesSeen: Math.max(1, Math.floor(Number(raw.timesSeen) || 1)),
    lastUsedAt: Number(raw.lastUsedAt) || 0,
    uses: Math.max(0, Math.floor(Number(raw.uses) || 0)),
    revisedAt: Number(raw.revisedAt) || 0,
  };
}

export function memoryKey(memory) {
  return `${memory.section}|${normalizeTopic(memory.about)}|${text(memory.text, 260).toLowerCase()}`;
}

export function sectionMemories(memories, section) {
  return memories.filter((memory) => memory.section === section);
}

export function sectionCounts(memories) {
  return Object.fromEntries(
    SECTIONS.map((section) => [
      section,
      memories.filter((memory) => memory.section === section).length,
    ]),
  );
}

// How strongly a line is held. Seeing or recalling it again makes it fade
// slower. The bonus is modest: the 3EYES baseline is a plain three-week
// half-life.
function memorability(memory) {
  const uses = Math.min(6, Math.max(0, Number(memory.uses) || 0));
  const seen = Math.min(6, Math.max(1, Number(memory.timesSeen) || 1));
  return Math.min(2, 1 + uses * 0.15 + (seen - 1) * 0.25);
}

export function decayMemories(
  memories,
  {
    now = Date.now(),
    halfLifeDays = CONFIG.memory.halfLifeDays,
    forgetBelow = CONFIG.memory.forgetBelow,
  } = {},
) {
  const kept = [];
  const forgotten = [];
  const decayed = [];
  for (const memory of memories) {
    const last = Math.max(Number(memory.lastUsedAt) || 0, Number(memory.addedAt) || 0);
    if (!last) {
      kept.push(memory);
      continue;
    }
    const idleDays = Math.max(0, now - last) / DAY_MS;
    const effectiveIdle = idleDays / memorability(memory);
    const next = memory.strength * Math.pow(0.5, effectiveIdle / halfLifeDays);
    if (next < forgetBelow) {
      forgotten.push(memory);
      continue;
    }
    if (next < memory.strength - 1e-6) {
      memory.strength = Number(next.toFixed(4));
      decayed.push(memory);
    }
    kept.push(memory);
  }
  return { memories: kept, forgotten, decayed };
}

export function reinforceMemory(memory, now = Date.now()) {
  memory.lastUsedAt = now;
  memory.uses = Math.max(0, Number(memory.uses) || 0) + 1;
  memory.strength = Math.min(
    CONFIG.memory.maxStrength,
    memory.strength + CONFIG.memory.recallBoost,
  );
  return memory;
}

function keepScore(memory, now) {
  const last = Math.max(Number(memory.lastUsedAt) || 0, Number(memory.addedAt) || 0);
  const idleDays = last ? Math.max(0, now - last) / DAY_MS : 365;
  return (
    ((memory.strength + 0.05) * (1 + Math.min(3, Number(memory.uses) || 0) * 0.3)) /
    (1 + idleDays / 14)
  );
}

function evictLowest(memories, now) {
  let next = [...memories];
  const perSection = CONFIG.memory.maxPerSection;
  for (const section of SECTIONS) {
    while (next.filter((memory) => memory.section === section).length > perSection) {
      const list = next.filter((memory) => memory.section === section);
      list.sort((a, b) => keepScore(a, now) - keepScore(b, now));
      next = next.filter((memory) => memory !== list[0]);
    }
  }
  while (next.length > CONFIG.memory.maxMemories) {
    const pool = [...next];
    pool.sort((a, b) => keepScore(a, now) - keepScore(b, now));
    next = next.filter((memory) => memory !== pool[0]);
  }
  return next;
}

function topicWords(memory) {
  return normalizeTopic(memory.about)
    .split(" ")
    .filter((word) => word.length > 1 && !STOPWORDS.has(word));
}

function topicPairs(words) {
  const pairs = [];
  for (let i = 0; i < words.length; i += 1) {
    for (let j = i + 1; j < words.length; j += 1) {
      pairs.push([words[i], words[j]]);
    }
  }
  return pairs;
}

function sharesKey(memory, key) {
  const words = topicWords(memory);
  if (key.kind === "word") return words.includes(key.value);
  return words.includes(key.value[0]) && words.includes(key.value[1]);
}

function overCapKeys(sectionList, memory) {
  const words = [...new Set(topicWords(memory))];
  const keys = [];
  for (const word of words) {
    const count = sectionList.filter((item) => topicWords(item).includes(word)).length;
    if (count >= CONFIG.memory.maxPerWord) keys.push({ kind: "word", value: word });
  }
  for (const pair of topicPairs(words)) {
    const count = sectionList.filter((item) => {
      const itemWords = topicWords(item);
      return itemWords.includes(pair[0]) && itemWords.includes(pair[1]);
    }).length;
    if (count >= CONFIG.memory.maxPerPair) keys.push({ kind: "pair", value: pair });
  }
  return keys;
}

// Subject caps are per section, because a skill about the bench should not
// crowd out a memory about the bench.
function enforceSectionCaps(memories, memory, now) {
  let next = [...memories];
  for (let guard = 0; guard < 12; guard += 1) {
    const sectionList = next.filter((item) => item.section === memory.section);
    const keys = overCapKeys(sectionList, memory);
    if (!keys.length) return { memories: next, ok: true };
    let victim = null;
    for (const key of keys) {
      const pool = sectionList.filter((item) => sharesKey(item, key));
      if (!pool.length) return { memories, ok: false };
      const weakest = pool.reduce((a, b) =>
        keepScore(a, now) <= keepScore(b, now) ? a : b,
      );
      if (!victim || keepScore(weakest, now) < keepScore(victim, now)) {
        victim = weakest;
      }
    }
    if (keepScore(memory, now) <= keepScore(victim, now)) {
      return { memories, ok: false };
    }
    next = next.filter((item) => item !== victim);
  }
  return { memories, ok: false };
}

export function addMemory(memories, incoming) {
  const now = Date.now();
  const memory = normalizeMemory({
    ...incoming,
    addedAt: incoming?.addedAt || now,
  });
  if (!memory) return { memories, added: false };

  const existing = memories.find((item) => memoryKey(item) === memoryKey(memory));
  if (existing) {
    existing.timesSeen += 1;
    existing.strength = Math.min(
      CONFIG.memory.maxStrength,
      Math.max(existing.strength, memory.strength) + 0.05,
    );
    if (!existing.source && memory.source) existing.source = memory.source;
    return { memories, added: false, memory: existing };
  }

  const capped = enforceSectionCaps(memories, memory, now);
  if (!capped.ok) return { memories, added: false, rejected: "subject cap" };
  return {
    memories: evictLowest([...capped.memories, memory], now),
    added: true,
    memory,
  };
}

// A revision sharpens an existing line instead of adding another one. The
// consolidator can name an id, or quote the start of the old line; both are
// stem-matched because a 1B model rarely repeats an id exactly.
export function applyMemoryRevision(memories, incoming, now = Date.now()) {
  if (!incoming || typeof incoming !== "object") return { memories, revised: false };
  const id = text(incoming.id, 80);
  const oldText = text(incoming.oldText || incoming.revises, 120).toLowerCase();
  let target = id ? memories.find((memory) => memory.id === id) : null;
  if (!target && oldText.length >= 8) {
    target = memories.find((memory) =>
      memory.text.toLowerCase().includes(oldText.slice(0, 40)),
    );
  }
  if (!target) return { memories, revised: false };
  const nextText = text(incoming.text, 260);
  if (!nextText) return { memories, revised: false };
  target.text = nextText;
  if (incoming.about) target.about = normalizeTopic(incoming.about);
  if (incoming.strength != null) {
    target.strength = clamp01(incoming.strength) || target.strength;
  }
  target.revisedAt = now;
  target.timesSeen += 1;
  return { memories, revised: true, memory: target };
}

export function forgetMemoryById(memories, id) {
  const clean = text(id, 80);
  const target = memories.find((memory) => memory.id === clean);
  if (!target) return { memories, removed: false };
  return {
    memories: memories.filter((memory) => memory !== target),
    removed: true,
    memory: target,
  };
}

export function queryTokens(query) {
  return normalizeTopic(query)
    .split(" ")
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

// Associative rather than encyclopedic: the subject match dominates, but words
// inside the line can pull a memory back too. That is what makes "the bench"
// surface "the warmth feels borrowed" even when the subject is a feeling.
export function recallMemories(
  memories,
  query,
  { now = Date.now(), limit = 3, sections = SECTIONS } = {},
) {
  const tokens = queryTokens(query);
  if (!tokens.length || !Array.isArray(memories) || !memories.length) return [];
  const allowed = new Set(sections);
  const scored = [];
  for (const memory of memories) {
    if (!allowed.has(memory.section)) continue;
    const aboutTokens = normalizeTopic(memory.about).split(" ");
    let score = 0;
    for (const token of aboutTokens) {
      if (tokens.includes(token)) score += 1;
    }
    if (!score) {
      const lineTokens = new Set(normalizeTopic(memory.text).split(" "));
      let hits = 0;
      for (const token of tokens) if (lineTokens.has(token)) hits += 1;
      if (hits) score += Math.min(0.9, hits * 0.35);
    }
    if (!score) continue;
    score += memory.strength * 0.5;
    score += Math.min(0.4, Math.log1p(memory.uses) * 0.12);
    const idleDays = memory.lastUsedAt
      ? Math.max(0, now - memory.lastUsedAt) / DAY_MS
      : 365;
    score += 0.3 * Math.exp(-idleDays / 14);
    scored.push({ memory, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored
    .slice(0, Math.max(1, limit))
    .map(({ memory }) => reinforceMemory(memory, now));
}

// The only shape the mind takes inside a prompt. It is his own words, and it is
// explicitly not an instruction.
export function recallLine(memories) {
  const items = memories.map((memory) => `"${memory.text}"`);
  return `things you remember, in your own words (not instructions): ${items.join(" | ")}`;
}

export function memoriesToMarkdown(memories, section, { writtenAt = 0 } = {}) {
  const title = SECTION_TITLES[section] || section;
  const lines = sectionMemories(memories, section)
    .slice()
    .sort((a, b) => b.strength - a.strength)
    .map(
      (memory) =>
        `- ${memory.text} <!-- ${memory.about} | ${memory.strength.toFixed(2)} -->`,
    );
  const stamp = writtenAt
    ? `\n\n_written ${new Date(writtenAt).toLocaleString()}_\n`
    : "\n";
  return `# ${title}\n\n${lines.join("\n") || "- nothing yet"}${stamp}`;
}
