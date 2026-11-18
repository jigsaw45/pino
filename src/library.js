// The archive. Completed wants and the 24-in-world-day summaries both live
// here, so the things he finished and the long stretches of his life share one
// shelf.
import { CONFIG } from "./config.js";

export const LIBRARY_KINDS = ["want", "day-cycle"];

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

export function makeLibraryEntry(
  { kind = "want", title, summary, body = "", at = Date.now(), meta = {} },
  now = Date.now(),
) {
  const summaryText = clean(summary, CONFIG.library.maxSummaryChars);
  if (!summaryText) return null;
  const createdAt = Number(at) || now;
  const cleanTitle = clean(title, 120) || (kind === "want" ? "A want" : "A stretch");
  return {
    id: `lib-${createdAt.toString(36)}-${hash(`${kind}|${cleanTitle}|${summaryText}`)}`,
    kind: LIBRARY_KINDS.includes(kind) ? kind : "want",
    title: cleanTitle,
    summary: summaryText,
    body: clean(body, 4000),
    at: createdAt,
    meta: meta && typeof meta === "object" ? { ...meta } : {},
  };
}

export function normalizeLibraryEntry(raw, now = Date.now()) {
  if (!raw || typeof raw !== "object") return null;
  const summary = clean(raw.summary, CONFIG.library.maxSummaryChars);
  if (!summary) return null;
  return {
    id: clean(raw.id, 90) || `lib-${now.toString(36)}-${hash(summary)}`,
    kind: LIBRARY_KINDS.includes(raw.kind) ? raw.kind : "want",
    title: clean(raw.title, 120) || "A want",
    summary,
    body: clean(raw.body, 4000),
    at: Number(raw.at) || now,
    meta: raw.meta && typeof raw.meta === "object" ? { ...raw.meta } : {},
  };
}

export function libraryMarkdown(entry) {
  const date = new Date(entry.at || Date.now());
  const meta = entry.meta?.resolvedBy
    ? ` · resolved by ${entry.meta.resolvedBy}`
    : "";
  return `# ${entry.title}

_${entry.kind === "want" ? "completed want" : "day cycle"} · ${date.toLocaleString()}${meta}_

${entry.summary}

${entry.body ? `${entry.body}\n` : ""}`;
}
