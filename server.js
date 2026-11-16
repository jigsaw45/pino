import { createServer } from "node:http";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeFact } from "./src/memory.js";
import { SEED_FACTS } from "./src/memory-seed.js";

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)));
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "0.0.0.0";
const MAX_BYTES = 1_500_000;
const MAX_WORDS = 250;
const FETCH_TIMEOUT_MS = 8000;
const DATA_DIR = join(ROOT, "data");
const MEMORY_FILE = join(DATA_DIR, "memory.json");
const MAX_BODY_BYTES = 512 * 1024;
const MAX_MEMORY_FACTS = 500;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function stripHtml(html) {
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

function trimWords(text, max = MAX_WORDS) {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, max)
    .join(" ");
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("body is too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolveBody(JSON.parse(raw || "{}"));
      } catch {
        reject(new Error("bad json body"));
      }
    });
    req.on("error", reject);
  });
}

// The memory file is the durable store. A missing or corrupted file returns
// null so the caller can reseed instead of failing forever.
async function readMemoryFile() {
  try {
    const raw = await readFile(MEMORY_FILE, "utf8");
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : parsed?.facts;
    if (!Array.isArray(list)) return null;
    return list.map(normalizeFact).filter(Boolean);
  } catch {
    return null;
  }
}

async function writeMemoryFile(facts) {
  await mkdir(DATA_DIR, { recursive: true });
  const tmp = `${MEMORY_FILE}.tmp`;
  await writeFile(tmp, `${JSON.stringify({ facts }, null, 2)}\n`);
  await rename(tmp, MEMORY_FILE);
}

async function fetchText(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent":
          "PinoLookup/1.0 (local autonomous-creature toy; contact: local user)",
        Accept: "text/html, application/json, */*",
      },
    });
    if (!res.ok) throw new Error(`fetch responded ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error("page is too large");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

async function lookupTopic(topic, max) {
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

async function lookupUrl(target, max) {
  const parsed = new URL(target);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("only http and https urls are allowed");
  }
  const raw = await fetchText(parsed.href);
  const text = trimWords(stripHtml(raw), max);
  if (!text) throw new Error("nothing readable on that page");
  return { text, source: parsed.href };
}

const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  let url;
  try {
    url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  } catch {
    sendJson(res, 400, { ok: false, error: "bad request" });
    return;
  }

  if (url.pathname === "/api/health") {
    sendJson(res, 200, { ok: true, service: "pino", root: ROOT });
    return;
  }

  // Memory is plain data with sources. The browser recalls from it; the server
  // only stores it. No prompt text is ever assembled here.
  if (url.pathname === "/api/memory") {
    if (req.method === "GET") {
      let facts = await readMemoryFile();
      let seeded = false;
      if (!facts) {
        facts = SEED_FACTS.map((fact) =>
          normalizeFact({ ...fact, addedAt: Date.now(), seed: true }),
        ).filter(Boolean);
        await writeMemoryFile(facts);
        seeded = true;
      }
      sendJson(res, 200, { ok: true, seeded, facts });
      return;
    }

    if (req.method === "POST") {
      try {
        const body = await readBody(req);
        const list = Array.isArray(body?.facts) ? body.facts : null;
        if (!list) throw new Error("expected { facts: [...] }");
        const facts = list
          .map(normalizeFact)
          .filter(Boolean)
          .slice(-MAX_MEMORY_FACTS);
        await writeMemoryFile(facts);
        sendJson(res, 200, { ok: true, count: facts.length });
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error?.message || error) });
      }
      return;
    }

    sendJson(res, 405, { ok: false, error: "use GET or POST" });
    return;
  }

  if (url.pathname === "/api/lookup") {
    const topic = (url.searchParams.get("topic") || "").trim();
    const target = (url.searchParams.get("url") || "").trim();
    const max = Math.max(
      20,
      Math.min(300, Number(url.searchParams.get("max")) || MAX_WORDS),
    );
    try {
      if (topic) {
        sendJson(res, 200, { ok: true, ...(await lookupTopic(topic, max)) });
      } else if (target) {
        sendJson(res, 200, { ok: true, ...(await lookupUrl(target, max)) });
      } else {
        sendJson(res, 400, {
          ok: false,
          error: "pass ?topic=<words> or ?url=<address>",
        });
      }
    } catch (error) {
      // Lookup failures are normal (bad topic, offline, timeout). Return a
      // readable line so the creature can react instead of crashing.
      sendJson(res, 200, {
        ok: false,
        error: String(error?.message || error),
        text: "you tried to look something up but it didn't work.",
      });
    }
    return;
  }

  try {
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/") pathname = "/index.html";
    // Runtime state lives under data/ and is only reachable through the API,
    // so memory and future journals are not served as plain files.
    if (pathname === "/data" || pathname.startsWith("/data/")) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("not found");
      return;
    }
    const filePath = resolve(join(ROOT, normalize(pathname)));
    if (filePath === DATA_DIR || filePath.startsWith(DATA_DIR + sep)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("not found");
      return;
    }
    if (filePath !== ROOT && !filePath.startsWith(ROOT + sep)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("forbidden");
      return;
    }
    const info = await stat(filePath);
    const finalPath = info.isDirectory() ? join(filePath, "index.html") : filePath;
    const body = await readFile(finalPath);
    res.writeHead(200, {
      "Content-Type": MIME[extname(finalPath).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    res.end(body);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("not found");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Pino server running at http://${HOST}:${PORT}`);
  console.log(`Serving files from ${ROOT}`);
});
