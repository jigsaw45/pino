// Node-only page fetching. The browser never decides what gets fetched: the
// server owns the allowlist, follows redirects by hand and checks every hop,
// and only accepts readable content types. Nothing here executes page text.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { CONFIG } from "./config.js";

const MAX_BYTES = 1_500_000;
const FETCH_TIMEOUT_MS = 8000;
const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);

const READABLE_TYPES = [
  "text/html",
  "application/xhtml+xml",
  "application/json",
  "text/plain",
  "application/rss+xml",
  "application/xml",
  "text/xml",
];

const SEARCH_SKIP = [
  "bing.com",
  "microsoft.com",
  "youtube.com",
  "youtu.be",
  "facebook.com",
  "instagram.com",
  "tiktok.com",
  "x.com",
  "twitter.com",
];

function normalizeHost(hostname) {
  return String(hostname || "")
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
}

function isPrivateV4(host) {
  const parts = host.split(".").map(Number);
  if (parts.length !== 4) return true;
  if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // link-local
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF/test
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast/reserved
  return false;
}

// The same check is used for hostnames and for the addresses DNS hands back.
export function isPrivateAddress(address) {
  const value = normalizeHost(address);
  const family = isIP(value);
  if (family === 4) return isPrivateV4(value);
  if (family === 6) {
    if (value === "::" || value === "::1") return true;
    if (/^fe[89ab][0-9a-f]:/.test(value)) return true; // link-local fe80::/10
    if (/^fe[c-f][0-9a-f]:/.test(value)) return true; // deprecated site-local
    if (/^f[cd][0-9a-f]{2}:/.test(value)) return true; // unique local fc00::/7
    if (/^ff[0-9a-f]{2}:/.test(value)) return true; // multicast ff00::/8
    const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateV4(mapped[1]);
    return false;
  }
  return false;
}

export function isPrivateHost(hostname) {
  const host = normalizeHost(hostname);
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (isIP(host)) return isPrivateAddress(host);
  // A single-label name is never a public site; numeric-looking values that
  // failed isIP() are malformed and treated as unsafe.
  if (!host.includes(".")) return true;
  if (/^[0-9.]+$/.test(host)) return true;
  return false;
}

// Resolve before connecting and refuse the request if any answer is private.
// This blocks the common DNS-rebinding trick: a public-looking name whose DNS
// points at 127.0.0.1, 10/8, 169.254/16, fc00::/7 or similar. The resolver is
// injectable so the guard can be tested without touching the network.
export async function assertPublicHost(hostname, resolver = lookup) {
  const host = normalizeHost(hostname);
  if (isPrivateHost(host)) {
    throw new Error(`${hostname} is not a site it is allowed to read`);
  }
  if (isIP(host)) return host;
  let records;
  try {
    records = await resolver(host, { all: true, verbatim: true });
  } catch {
    throw new Error(`could not resolve ${hostname}`);
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error(`could not resolve ${hostname}`);
  }
  for (const record of records) {
    const address = typeof record === "string" ? record : record?.address;
    if (!address || isPrivateAddress(address)) {
      throw new Error(`${hostname} resolves to a private address`);
    }
  }
  return host;
}

// A follow-up may name a page, so the host has to pass the boundary. The
// browser never decides what the server fetches. By default the cafe may read
// any public site; loopback, private networks and file-ish targets are blocked.
function isAllowedHost(hostname) {
  const host = String(hostname || "")
    .toLowerCase()
    .replace(/\.$/, "");
  if (!host) return false;
  if (CONFIG.lookup.allowAnyHost) return !isPrivateHost(host);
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
// the distiller could use. `allowAnyPublicHost` is for the video feed: it still
// refuses loopback and private networks, but does not inherit the narrower
// learning allowlist.
export async function fetchText(
  url,
  { maxBytes = MAX_BYTES, allowAnyPublicHost = false } = {},
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    let current = new URL(url);
    for (let hop = 0; hop <= 3; hop += 1) {
      const allowed = allowAnyPublicHost
        ? !isPrivateHost(current.hostname)
        : isAllowedHost(current.hostname);
      if (!allowed) {
        throw new Error(`${current.hostname} is not a site it is allowed to read`);
      }
      await assertPublicHost(current.hostname);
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
      if (text.length > maxBytes) throw new Error("page is too large");
      return text;
    }
    throw new Error("too many redirects");
  } finally {
    clearTimeout(timer);
  }
}

export function extractReadable(html) {
  const cleaned = String(html || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|canvas)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(nav|header|footer|aside|form|menu)[^>]*>[\s\S]*?<\/\1>/gi, " ");
  const main = cleaned.match(/<(article|main)[^>]*>([\s\S]*?)<\/\1>/i);
  return stripHtml(main ? main[2] : cleaned);
}

function wikipediaTitle(link) {
  try {
    const url = new URL(link);
    if (!/(^|\.)wikipedia\.org$/i.test(url.hostname)) return "";
    const match = url.pathname.match(/\/wiki\/(.+)$/);
    return match ? decodeURIComponent(match[1]).replaceAll("_", " ") : "";
  } catch {
    return "";
  }
}

async function wikipediaSummary(link, max) {
  const title = wikipediaTitle(link);
  if (!title) return null;
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
    title,
  )}`;
  const raw = await fetchText(url);
  const data = JSON.parse(raw);
  if (!data || data.type === "disambiguation" || !data.extract) return null;
  return {
    text: trimWords(stripHtml(data.extract), max),
    source: url,
    title: data.title || title,
    kind: "summary",
  };
}

function decodeXml(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseSearchRss(xml) {
  const items = [];
  for (const match of String(xml || "").matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const block = match[1];
    const title = decodeXml(block.match(/<title>([\s\S]*?)<\/title>/i)?.[1]);
    const link = decodeXml(block.match(/<link>([\s\S]*?)<\/link>/i)?.[1]);
    const description = decodeXml(
      block.match(/<description>([\s\S]*?)<\/description>/i)?.[1],
    );
    if (!/^https?:\/\//i.test(link)) continue;
    let host = "";
    try {
      host = new URL(link).hostname.toLowerCase();
    } catch {
      continue;
    }
    if (SEARCH_SKIP.some((domain) => host === domain || host.endsWith(`.${domain}`))) {
      continue;
    }
    items.push({ title, link, description, host });
  }
  return items;
}

// A real web search, then the first readable result. Bing's RSS endpoint is
// plain XML, so the cafe can find pages beyond Wikipedia without an API key.
export async function searchWeb(topic, limit = CONFIG.lookup.maxResults) {
  const url = `${CONFIG.lookup.searchUrl}${encodeURIComponent(topic)}`;
  const raw = await fetchText(url);
  return parseSearchRss(raw).slice(0, limit);
}

export async function lookupTopic(topic, max = CONFIG.lookup.maxWords) {
  const query = String(topic || "").trim();
  if (!query) throw new Error("there is nothing to look up");
  let results = [];
  try {
    results = await searchWeb(query);
  } catch {
    results = [];
  }

  for (const result of results) {
    try {
      if (/wikipedia\.org$/i.test(result.host)) {
        const summary = await wikipediaSummary(result.link, max);
        if (summary) return summary;
      }
      const raw = await fetchText(result.link);
      const text = trimWords(extractReadable(raw), max);
      if (text.length >= CONFIG.lookup.minLearnChars) {
        return {
          text,
          source: result.link,
          title: result.title,
          kind: "page",
        };
      }
    } catch {
      // Try the next result rather than failing the whole reading.
    }
  }

  const snippet = results.find(
    (result) => result.description.length >= CONFIG.lookup.minLearnChars,
  );
  if (snippet) {
    return {
      text: trimWords(
        `${snippet.title}: ${snippet.description}`,
        max,
      ),
      source: snippet.link,
      title: snippet.title,
      kind: "snippet",
    };
  }

  // Last resort: the old encyclopedia summary, so the cafe still returns
  // something useful when the wider web is unreachable.
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
    query,
  )}`;
  const raw = await fetchText(url);
  const data = JSON.parse(raw);
  if (!data || data.type === "disambiguation" || !data.extract) {
    return {
      text: `you looked up "${query}" but found several possible things and no clear answer.`,
      source: url,
      kind: "empty",
    };
  }
  return {
    text: trimWords(stripHtml(data.extract), max),
    source: url,
    title: data.title || query,
    kind: "summary",
  };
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
  const text = trimWords(extractReadable(raw), max);
  if (!text) throw new Error("nothing readable on that page");
  return { text, source: parsed.href, title: parsed.hostname, kind: "url" };
}

export { isAllowedHost };
