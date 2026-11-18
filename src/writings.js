// Writing is a creative tool, separate from the SVG economy. He makes a short
// piece, scores how much he likes it, keeps every piece as a markdown document,
// and publishes the ones he likes most to /writings.
import { CONFIG, CREATURE, clamp01 } from "./config.js";
import { canSee, seenProps } from "./perception.js";
import { distance } from "./physics.js";
import { dayPart, formatClock } from "./clock.js";
import { moodOf } from "./scoring.js";

export const WRITING_KINDS = ["note", "story", "poem", "essay"];

function clean(value, max = 4000) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function hash(value) {
  let h = 5381;
  for (let i = 0; i < value.length; i += 1) {
    h = ((h << 5) + h + value.charCodeAt(i)) >>> 0;
  }
  return h.toString(36);
}

export function wordCount(text) {
  return String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

export function canWrite(state, now = Date.now(), busy = false) {
  if (busy) return false;
  return (
    now - (Number(state.lastWriteAt) || 0) >= CONFIG.writing.cooldownMs
  );
}

function visibleLine(state, world) {
  const visible = seenProps(state, world)
    .filter((prop) => canSee(state, prop))
    .map((prop) => ({
      prop,
      d: distance(state.body.x, state.body.z, prop.at.x, prop.at.z),
    }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 8);
  if (!visible.length) return "the empty street";
  return visible
    .map(
      ({ prop, d }) =>
        `${prop.label || prop.fallback || prop.tags?.[0]} (${d.toFixed(1)}m)`,
    )
    .join(", ");
}

export function buildWritingPrompt(state, world) {
  const mood = moodOf(state.emotions || {});
  const recent = (state.log || [])
    .slice(-5)
    .filter((entry) => entry.action)
    .map(
      (entry) =>
        `${entry.action}${entry.target ? ` ${entry.target}` : ""}${
          entry.thought ? ` — ${entry.thought}` : ""
        }`,
    )
    .join("\n");
  const memories = (state.memory || [])
    .slice(-6)
    .map((memory) => `- ${memory.text}`)
    .join("\n");
  const wants = (state.wants || []).map((want) => `- ${want.text}`).join("\n");
  return [
    CREATURE.persona,
    `you are ${CREATURE.name}, a ${CREATURE.body}.`,
    "write a short piece for your own notebook. it can be a note, a small story, a poem or a short essay.",
    "write in first person. be concrete: use things you have actually seen, remembered, read or wondered about. do not invent birds, animals, people, weather, vehicles or places that are not in your world.",
    `the time: ${dayPart(state.clockMinutes)} ${formatClock(state.clockMinutes)}.`,
    `what you can see: ${visibleLine(state, world)}.`,
    `mood ${mood.toFixed(2)}, energy ${Number(state.energy || 0).toFixed(2)}.`,
    recent ? `recent actions:\n${recent}` : "recent actions: none.",
    memories ? `things you remember:\n${memories}` : "",
    wants ? `things you want:\n${wants}` : "",
    state.wonder?.text ? `you are wondering: ${state.wonder.text}` : "",
    "write 80 to 220 words. give it a real title. then say how much you like it, honestly.",
    'answer with one json object only, no other text: {"title":"a short title","kind":"note|story|poem|essay","body":"the piece","love":0.0}',
    "love is 0 to 1. 0.5 is fine; 0.9 is something you would show someone.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function parseWriting(text, state, now = Date.now()) {
  if (!text || typeof text !== "string") return null;
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;
  let data;
  try {
    data = JSON.parse(match[0]);
  } catch {
    return null;
  }
  const title = clean(data.title, 90);
  const body = clean(data.body, 4000);
  if (!title || wordCount(body) < 10) return null;
  const kind = WRITING_KINDS.includes(String(data.kind || "").toLowerCase())
    ? data.kind.toLowerCase()
    : "note";
  const love = clamp01(Number(data.love ?? 0.5));
  return makeWriting({ title, body, kind, love, source: "ollama" }, now);
}

export function templateWriting(state, now = Date.now()) {
  const mood = moodOf(state.emotions || {});
  const thought = clean(state.current?.thought, 180);
  const wonder = clean(state.wonder?.text, 140);
  const recent = (state.log || [])
    .slice(-3)
    .map((entry) => clean(entry.action, 40))
    .filter(Boolean);
  const lines = [];
  lines.push(
    mood >= 0.55
      ? "Today the district feels less like a place I am stuck in and more like somewhere I chose."
      : "Today the streets are the same size they always are, and I am still inside them.",
  );
  if (thought) lines.push(thought);
  if (wonder) lines.push(`I keep wondering ${wonder.replace(/[.?]+$/, "")}.`);
  if (recent.length) {
    lines.push(
      `I have been ${recent.join(", ").replace(/, ([^,]*)$/, " and $1")}.`,
    );
  }
  lines.push(
    "I do not have a conclusion. I just wanted to write the day down before it turned into another one.",
  );
  const body = lines.join(" ");
  const love = clamp01(0.42 + mood * 0.32 + (wonder ? 0.08 : 0));
  return makeWriting(
    {
      title: wonder ? `On ${wonder.replace(/[?.!]+$/, "")}` : "A note from the district",
      body,
      kind: "note",
      love,
      source: "template",
    },
    now,
  );
}

export function makeWriting(
  { title, body, kind = "note", love = 0.5, source = "template" },
  now = Date.now(),
) {
  const cleanTitle = clean(title, 90) || "Untitled";
  const cleanBody = clean(body, 4000);
  if (!cleanBody) return null;
  const finalKind = WRITING_KINDS.includes(kind) ? kind : "note";
  const createdAt = now;
  return {
    id: `w-${createdAt.toString(36)}-${hash(`${cleanTitle}|${cleanBody}`)}`,
    title: cleanTitle,
    kind: finalKind,
    body: cleanBody,
    love: clamp01(love),
    source,
    status: "draft",
    createdAt,
    publishedAt: 0,
  };
}

export function normalizeWriting(raw, now = Date.now()) {
  if (!raw || typeof raw !== "object") return null;
  const body = clean(raw.body, 4000);
  if (!body) return null;
  const kind = WRITING_KINDS.includes(raw.kind) ? raw.kind : "note";
  return {
    id: clean(raw.id, 80) || `w-${now.toString(36)}-${hash(body)}`,
    title: clean(raw.title, 90) || "Untitled",
    kind,
    body,
    love: clamp01(Number(raw.love ?? 0.5)),
    source: clean(raw.source, 20) || "template",
    status: raw.status === "published" ? "published" : "draft",
    createdAt: Number(raw.createdAt) || now,
    publishedAt: Number(raw.publishedAt) || 0,
  };
}

export function publishWriting(piece, now = Date.now()) {
  if (!piece) return null;
  piece.status = "published";
  piece.publishedAt = piece.publishedAt || now;
  return piece;
}

export function writingMarkdown(piece) {
  const date = new Date(piece.createdAt || Date.now());
  return `# ${piece.title}

_${piece.kind} · written ${date.toLocaleString()} · liked ${Number(
    piece.love || 0,
  ).toFixed(2)}_

${piece.body}

${piece.status === "published" ? `_posted ${new Date(
    piece.publishedAt || piece.createdAt,
  ).toLocaleString()}_` : "_still in the notebook_"}
`;
}
