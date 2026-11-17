// Node-only page fetching. The browser never decides what gets fetched: the
// server owns the allowlist, follows redirects by hand and checks every hop,
// and only accepts readable content types. Nothing here executes page text.
import { CONFIG } from "./config.js";

const MAX_BYTES = 1_500_000;
const FETCH_TIMEOUT_MS = 8000;
const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);

const READABLE_TYPES = [
  "text/html",
  "application/xhtml+xml",
  "application/json",
  "text/plain",
];

// A follow-up may name a page, so the host has to be on the allowlist. This is
// the security boundary: the browser never decides what the server fetches.
function isAllowedHost(hostname) {
  const host = String(hostname || "")
    .toLowerCase()
    .replace(/\.$/, "");
  if (!host) return false;
  return CONFIG.learn.allowDomains.some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
}

export function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function trimWords(text, max = CONFIG.lookup.maxWords) {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, max)
    .join(" ");
}

// Every hop is checked against the allowlist, so a redirect cannot walk out of
// it. Only readable content types are accepted; a PDF or an image is not text
// the distiller could use.
async function fetchText(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    let current = new URL(url);
    for (let hop = 0; hop <= 3; hop += 1) {
      if (!isAllowedHost(current.hostname)) {
        throw new Error(`${current.hostname} is not a site it is allowed to read`);
      }
      const res = await fetch(current, {
        signal: controller.signal,
        redirect: "manual",
        headers: {
          "User-Agent":
            "PinoLookup/1.0 (local autonomous-creature toy; contact: local user)",
          Accept: "text/html, application/json, text/plain",
        },
      });
      if (REDIRECT_CODES.has(res.status)) {
        const location = res.headers.get("location");
        if (!location) {
          throw new Error(`fetch responded ${res.status} with no location`);
        }
        current = new URL(location, current);
        continue;
      }
      if (!res.ok) throw new Error(`fetch responded ${res.status}`);
      const type = String(res.headers.get("content-type") || "").toLowerCase();
      if (type && !READABLE_TYPES.some((entry) => type.includes(entry))) {
        throw new Error(`it cannot read ${type.split(";")[0]}`);
      }
      const text = await res.text();
      if (text.length > MAX_BYTES) throw new Error("page is too large");
      return text;
    }
    throw new Error("too many redirects");
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupTopic(topic, max = CONFIG.lookup.maxWords) {
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
    topic,
  )}`;
  const raw = await fetchText(url);
  const data = JSON.parse(raw);
  if (!data || data.type === "disambiguation" || !data.extract) {
    return {
      text: `you looked up "${topic}" but found several possible things and no clear answer.`,
      source: url,
    };
  }
  return { text: trimWords(stripHtml(data.extract), max), source: url };
}

export async function lookupUrl(target, max = CONFIG.lookup.maxWords) {
  const parsed = new URL(target);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("only http and https urls are allowed");
  }
  if (!isAllowedHost(parsed.hostname)) {
    throw new Error(`${parsed.hostname} is not a site it is allowed to read`);
  }
  const raw = await fetchText(parsed.href);
  const text = trimWords(stripHtml(raw), max);
  if (!text) throw new Error("nothing readable on that page");
  return { text, source: parsed.href };
}

export { isAllowedHost };
