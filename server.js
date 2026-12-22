// The view server. It owns the simulation (see src/sim.js), serves the page,
// and exposes a small HTTP API. Nothing in the browser drives the world: the
// viewer POSTs intents and receives snapshots over SSE.
//
// Two listeners, one route table:
//   public  HOST:PORT        viewer + public API, never admin routes
//   admin   127.0.0.1:ADMIN  the same site plus admin routes and the editor
// The public listener answers 404 for admin paths even if the request arrives
// from loopback, so a same-host tunnel or proxy cannot grant admin access.
import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import {
  copyFile,
  readFile,
  readdir,
  realpath,
  rename,
  stat,
  writeFile,
} from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { CONFIG, validateConfig } from "./src/config.js";
import { lookupTopic, lookupUrl } from "./src/fetch-page.js";
import {
  addNonce,
  applySecurityHeaders,
  clientAddress,
  hasProxyHeaders,
  isLoopbackHost,
  newNonce,
  proxyMode,
  RateLimiter,
  requestIsSecure,
} from "./src/http-security.js";
import { recallMemories } from "./src/memory.js";
import { newVisitorId } from "./src/offerings.js";
import { ROOT } from "./src/persist.js";
import { createSim } from "./src/sim.js";
import { validateWorld } from "./src/world-manifest.js";

const MAX_BODY_BYTES = 512 * 1024;
const STREAM_LIMIT_DEFAULT = 4;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

const VISITOR_COOKIE = "pino_v";

// The public listener must not route these even from 127.0.0.1. The admin
// listener routes them and then applies requireAdmin() as a second lock.
function isAdminRoute(pathname, method) {
  if (pathname.startsWith("/api/admin/")) return true;
  if (pathname === "/api/config" && method === "POST") return true;
  if (pathname === "/api/world/lookup") return true;
  if (pathname === "/api/lookup") return true;
  return false;
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isLoopback(req) {
  const address = req.socket.remoteAddress || "";
  return (
    address === "127.0.0.1" ||
    address === "::1" ||
    address === "::ffff:127.0.0.1"
  );
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function sendHtml(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function sendText(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function libraryPage(entries, nonce) {
  const cards = entries
    .map(
      (entry) => `<article>
        <h2>${escapeHtml(entry.title)}</h2>
        <p class="meta">${escapeHtml(
          entry.kind === "want" ? "completed want" : "24-day archive",
        )} · ${new Date(entry.at).toLocaleString()}</p>
        <p>${escapeHtml(entry.summary).replaceAll("\n", "<br>")}</p>
        ${entry.body ? `<details><summary>the working</summary><p>${escapeHtml(entry.body).replaceAll("\n", "<br>")}</p></details>` : ""}
      </article>`,
    )
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Wamdarius — library</title>
<style nonce="${nonce}">
  body { margin: 0; background: #eef1f8; color: #232b3d; font: 16px/1.65 "Segoe UI", system-ui, sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 48px 22px 80px; }
  h1 { font-size: 30px; margin: 0 0 4px; }
  .intro { color: #7b87a0; margin: 0 0 30px; }
  article { background: #fff; border-radius: 20px; padding: 24px 26px; margin: 0 0 18px; box-shadow: 0 10px 26px rgba(35,53,92,.08); }
  h2 { margin: 0 0 4px; font-size: 21px; }
  .meta { color: #7b87a0; font-size: 12px; margin: 0 0 14px; }
  p { margin: 0 0 12px; }
  details { margin-top: 10px; color: #7b87a0; }
  .empty { background: #fff; border-radius: 20px; padding: 26px; color: #7b87a0; }
</style>
</head>
<body><main>
<h1>Wamdarius — library</h1>
<p class="intro">Completed wants and the long stretches of his life.</p>
${cards || '<div class="empty">Nothing archived yet.</div>'}
</main></body></html>`;
}

function writingsPage(pieces, nonce) {
  const cards = pieces
    .map(
      (piece) => `<article id="${escapeHtml(piece.id)}">
        <h2>${escapeHtml(piece.title)}</h2>
        <p class="meta">${escapeHtml(piece.kind)} · ${new Date(
          piece.publishedAt || piece.createdAt,
        ).toLocaleString()} · liked ${Number(piece.love || 0).toFixed(2)}</p>
        <p>${escapeHtml(piece.body).replaceAll("\n", "<br>")}</p>
      </article>`,
    )
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Wamdarius — writings</title>
<style nonce="${nonce}">
  :root { color-scheme: light; }
  body { margin: 0; background: #eef1f8; color: #232b3d; font: 16px/1.65 "Segoe UI", system-ui, sans-serif; }
  main { max-width: 720px; margin: 0 auto; padding: 48px 22px 80px; }
  h1 { font-size: 30px; margin: 0 0 4px; }
  .intro { color: #7b87a0; margin: 0 0 30px; }
  article { background: #fff; border-radius: 20px; padding: 24px 26px; margin: 0 0 18px; box-shadow: 0 10px 26px rgba(35,53,92,.08); }
  h2 { margin: 0 0 4px; font-size: 22px; }
  .meta { color: #7b87a0; font-size: 12px; letter-spacing: .02em; margin: 0 0 14px; }
  p { margin: 0 0 12px; }
  .empty { background: #fff; border-radius: 20px; padding: 26px; color: #7b87a0; }
</style>
</head>
<body><main>
<h1>Wamdarius — writings</h1>
<p class="intro">The pieces he liked enough to post.</p>
${cards || '<div class="empty">Nothing posted yet.</div>'}
</main></body></html>`;
}

// Only these trees are public. Everything else in the repo (server.js,
// package.json, tests, deploy notes, world manifest, data/) is not fetched.
function publicStaticPath(rawPathname) {
  let pathname;
  try {
    pathname = decodeURIComponent(rawPathname);
  } catch {
    return "";
  }
  if (pathname.includes("\0") || pathname.includes("\\")) return "";
  if (pathname === "/") return "/index.html";
  if (pathname === "/index.html") return pathname;
  if (!/^\/(src|assets|vendor\/three)\//.test(pathname)) return "";
  for (const segment of pathname.split("/").slice(1)) {
    if (!segment || segment === "." || segment === "..") return "";
    if (segment.startsWith(".")) return "";
  }
  if (/\.(json|md|env|log|bak|tmp|map)$/i.test(pathname)) return "";
  return pathname;
}

// The page is static, so the nonce and the admin flag are added while serving
// it. The admin listener gets data-admin="true" and window.PINO_ADMIN=true; the
// public listener gets neither, which hides the admin panel and prevents the
// world editor from even loading.
function prepareHtml(html, { nonce, admin }) {
  let output = addNonce(html, nonce);
  const flag = `<script nonce="${nonce}">window.PINO_ADMIN=${admin ? "true" : "false"};</script>`;
  output = output.replace(/<head(\s[^>]*)?>/i, (match) => `${match}${flag}`);
  if (admin) {
    output = output.replace(/<html([^>]*)>/i, '<html$1 data-admin="true">');
  }
  return output;
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    const type = String(req.headers["content-type"] || "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (type !== "application/json") {
      req.resume();
      reject(new HttpError(415, "send application/json"));
      return;
    }
    let size = 0;
    let settled = false;
    const chunks = [];
    const fail = (error) => {
      if (settled) return;
      settled = true;
      req.resume();
      reject(error);
    };
    req.on("data", (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        fail(new HttpError(413, "body is too large"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolveBody(JSON.parse(raw || "{}"));
      } catch {
        reject(new HttpError(400, "bad json body"));
      }
    });
    req.on("error", (error) => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
  });
}

function closeServer(server) {
  return new Promise((resolveClose) => {
    if (!server?.listening) return resolveClose();
    server.close(() => resolveClose());
  });
}

export function createApp({ sim, env = process.env, log = console }) {
  const clients = new Set();
  const trustProxy = proxyMode(env);
  const secureCookiesForced = /^(1|true|yes|on)$/i.test(
    String(env.PINO_SECURE_COOKIES || ""),
  );
  const streamLimit = Math.max(
    1,
    Number(env.PINO_MAX_STREAMS_PER_IP) || STREAM_LIMIT_DEFAULT,
  );
  const streamsByIp = new Map();
  const limiters = {
    offering: new RateLimiter({ capacity: 6, refillPerSecond: 0.1 }),
    market: new RateLimiter({ capacity: 10, refillPerSecond: 0.5 }),
    ask: new RateLimiter({ capacity: 12, refillPerSecond: 0.5 }),
    want: new RateLimiter({ capacity: 10, refillPerSecond: 0.5 }),
  };
  const pruneTimer = setInterval(() => {
    for (const limiter of Object.values(limiters)) limiter.prune();
  }, 10 * 60 * 1000);
  pruneTimer.unref?.();
  const WORLD_PATH = join(ROOT, "world", "world.json");

  async function writeWorldManifest(world) {
    const tmp = `${WORLD_PATH}.tmp`;
    await writeFile(tmp, `${JSON.stringify(world, null, 2)}\n`);
    try {
      await copyFile(WORLD_PATH, `${WORLD_PATH}.bak`);
    } catch {
      // The first save has nothing to back up.
    }
    await rename(tmp, WORLD_PATH);
  }

  function broadcast(type, data) {
    const frame = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of clients) {
      try {
        client.write(frame);
      } catch {
        clients.delete(client);
      }
    }
  }

  function cookieValue(req, name) {
    const header = String(req.headers.cookie || "");
    for (const part of header.split(";")) {
      const [key, ...rest] = part.trim().split("=");
      if (key === name) return decodeURIComponent(rest.join("="));
    }
    return "";
  }

  // The cookie is the whole identity. No IP is stored, no account exists, and a
  // new cookie starts at "a new face" with the minimum daily cap.
  function visitorFor(req, res) {
    const existing = cookieValue(req, VISITOR_COOKIE);
    if (/^v-[a-z0-9]{6,20}-[a-z0-9]{2,8}$/.test(existing)) return existing;
    const id = newVisitorId();
    const secure = requestIsSecure(req, {
      trustProxy,
      force: secureCookiesForced,
    });
    res.setHeader(
      "Set-Cookie",
      `${VISITOR_COOKIE}=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${
        secure ? "; Secure" : ""
      }`,
    );
    return id;
  }

  function broadcastOfferings() {
    for (const client of clients) {
      if (!client.pinoVisitor) continue;
      try {
        const payload = sim.offeringsPayload(client.pinoVisitor);
        client.write(`event: offerings\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch {
        clients.delete(client);
      }
    }
  }

  // Admin routes are a local authoring surface, not auth. The network boundary
  // (a separate loopback listener) is the real control; the token and the
  // proxy-header check stay as a second lock for a shared machine.
  function requireAdmin(req, res) {
    if (!isLoopback(req) || hasProxyHeaders(req)) {
      sendJson(res, 403, {
        ok: false,
        error: "admin routes are loopback-only",
      });
      return false;
    }
    const expected = String(env.PINO_ADMIN_TOKEN || "");
    if (expected) {
      const got = String(req.headers["x-pino-token"] || "");
      const a = Buffer.from(got);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        sendJson(res, 401, { ok: false, error: "admin token required" });
        return false;
      }
    }
    return true;
  }

  function enforceRateLimit(res, name, ip) {
    const result = limiters[name].take(ip);
    res.setHeader("X-RateLimit-Remaining", String(result.remaining));
    if (result.ok) return true;
    res.setHeader("Retry-After", String(result.retryAfterSec));
    sendJson(res, 429, {
      ok: false,
      error: "too many requests; slow down",
      retryAfter: result.retryAfterSec,
    });
    return false;
  }

  function releaseStream(ip) {
    const count = (streamsByIp.get(ip) || 1) - 1;
    if (count <= 0) streamsByIp.delete(ip);
    else streamsByIp.set(ip, count);
  }

  function handleStream(req, res, { ip }) {
    const open = streamsByIp.get(ip) || 0;
    if (open >= streamLimit) {
      res.setHeader("Retry-After", "15");
      sendJson(res, 429, {
        ok: false,
        error: "too many open streams from this address",
      });
      return;
    }
    streamsByIp.set(ip, open + 1);

    const visitor = visitorFor(req, res);
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write("retry: 2000\n\n");
    res.write(`event: state\ndata: ${JSON.stringify(sim.snapshot())}\n\n`);
    res.write(
      `event: offerings\ndata: ${JSON.stringify(sim.offeringsPayload(visitor))}\n\n`,
    );
    res.pinoVisitor = visitor;
    clients.add(res);
    const heartbeat = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch {
        clients.delete(res);
      }
    }, 15000);
    heartbeat.unref?.();
    let released = false;
    const cleanup = () => {
      if (released) return;
      released = true;
      clearInterval(heartbeat);
      clients.delete(res);
      releaseStream(ip);
    };
    req.on("close", cleanup);
    res.on("close", cleanup);
  }

  function memoryPayload() {
    const snapshot = sim.snapshot();
    return {
      ok: true,
      memories: sim.state.memory,
      dayLog: sim.mind.dayLog,
      ...snapshot.memory,
    };
  }

  function statePayload() {
    return {
      ok: true,
      snapshot: sim.snapshot(),
      journal: {
        entries: sim.state.journal,
        buffered: sim.state.journalBuffer.length,
        nextAt: sim.journal.nextAt,
        days: sim.journal.days,
        cycles: sim.journal.cycles,
      },
      memory: memoryPayload(),
    };
  }

  async function serveStatic(req, res, { pathname, nonce, admin }) {
    const staticPath = publicStaticPath(pathname);
    if (!staticPath) {
      sendText(res, 404, "not found");
      return;
    }
    // The editor script only needs to exist on the admin listener. Keeping it
    // off the public origin means there is nothing to invoke even if a visitor
    // manually edits the page.
    if (!admin && staticPath === "/src/editor.js") {
      sendText(res, 404, "not found");
      return;
    }
    const filePath = resolve(join(ROOT, staticPath));
    if (!(filePath === ROOT || filePath.startsWith(ROOT + sep))) {
      sendText(res, 403, "forbidden");
      return;
    }
    let info;
    try {
      info = await stat(filePath);
    } catch (error) {
      if (error?.code === "ENOENT") {
        sendText(res, 404, "not found");
        return;
      }
      throw error;
    }
    if (info.isDirectory()) {
      sendText(res, 404, "not found");
      return;
    }
    // A symlink under src/ or assets/ must not reach outside the repo.
    const [realFile, realRoot] = await Promise.all([
      realpath(filePath),
      realpath(ROOT),
    ]);
    if (!(realFile === realRoot || realFile.startsWith(realRoot + sep))) {
      sendText(res, 403, "forbidden");
      return;
    }
    const body = await readFile(realFile);
    const ext = extname(realFile).toLowerCase();
    if (ext === ".html") {
      const html = prepareHtml(body.toString("utf8"), { nonce, admin });
      res.writeHead(200, {
        "Content-Type": MIME[ext],
        "Content-Length": Buffer.byteLength(html),
        "Cache-Control": "no-store",
      });
      res.end(html);
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": body.length,
      "Cache-Control": "no-cache",
    });
    res.end(body);
  }

  async function route(req, res, { admin, url, nonce, ip }) {
    const pathname = url.pathname;

    if (isAdminRoute(pathname, req.method)) {
      if (!admin) {
        // Deliberately the same 404 as an unknown API route. The public
        // listener never reveals that an admin surface exists.
        sendJson(res, 404, { ok: false, error: "no such route" });
        return;
      }
      if (!requireAdmin(req, res)) return;
    }

    if (pathname === "/api/health") {
      const health =
        typeof sim.health === "function" ? sim.health() : { ticking: true };
      sendJson(res, 200, {
        ok: true,
        service: "wamdarius",
        ready: Boolean(sim.ready),
        mode: sim.snapshot().mode,
        ticking: Boolean(health.ticking),
        lastTickAt: Number(health.lastTickAt) || 0,
        uptimeSec: Math.floor(process.uptime()),
      });
      return;
    }

    if (pathname === "/api/stream") {
      handleStream(req, res, { ip });
      return;
    }

    // The manifest is authored source, served to the renderer so the browser
    // and the simulation cannot drift. The browser never imports the JSON
    // directly.
    if (pathname === "/api/world") {
      if (req.method !== "GET") {
        sendJson(res, 405, { ok: false, error: "use GET" });
        return;
      }
      sendJson(res, 200, { ok: true, world: sim.world });
      return;
    }

    // Everything the viewer needs for a first paint, including the two stores
    // that are too big to repeat in every 1 Hz snapshot.
    if (pathname === "/api/state") {
      sendJson(res, 200, statePayload());
      return;
    }

    if (pathname === "/api/journal") {
      sendJson(res, 200, {
        ok: true,
        entries: sim.state.journal,
        buffered: sim.state.journalBuffer.length,
        nextAt: sim.journal.nextAt,
        days: sim.journal.days,
        cycles: sim.journal.cycles,
      });
      return;
    }

    if (pathname === "/api/writings") {
      sendJson(res, 200, sim.writingsPayload());
      return;
    }

    if (pathname === "/api/library") {
      sendJson(res, 200, sim.libraryPayload());
      return;
    }

    // Memory is owned by the simulation. GET is read-only; writes go through
    // learning or the explicit admin action, never through this route.
    if (pathname === "/api/memory") {
      if (req.method !== "GET") {
        sendJson(res, 405, {
          ok: false,
          error: "memory is owned by the server; use the admin routes",
        });
        return;
      }
      sendJson(res, 200, memoryPayload());
      return;
    }

    if (pathname === "/api/memory/recall") {
      if (req.method !== "GET") {
        sendJson(res, 405, { ok: false, error: "use GET" });
        return;
      }
      const query = (url.searchParams.get("q") || "").trim();
      const limit = Math.max(
        1,
        Math.min(10, Number(url.searchParams.get("limit")) || 3),
      );
      const hits = recallMemories(sim.state.memory, query, { limit });
      sendJson(res, 200, { ok: true, query, count: hits.length, memories: hits });
      return;
    }

    // Asking a question reinforces what it returns, so it is a POST. The reply
    // is the same matcher the brief uses.
    if (pathname === "/api/memory/ask") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      if (!enforceRateLimit(res, "ask", ip)) return;
      const body = await readBody(req);
      const query = String(body?.q || "").trim();
      if (!query) {
        sendJson(res, 400, { ok: false, error: "pass { q: 'something' }" });
        return;
      }
      const hits = await sim.ask(query);
      sendJson(res, 200, { ok: true, query, count: hits.length, memories: hits });
      return;
    }

    if (pathname === "/api/message") {
      // Chat was removed in M8. Keep the explicit 404 instead of falling
      // through to "no such route" so the removal is legible to old clients.
      sendJson(res, 404, {
        ok: false,
        error: "chat was removed; leave an offering instead",
      });
      return;
    }

    if (pathname === "/api/wants/resolve") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      if (!enforceRateLimit(res, "want", ip)) return;
      const body = await readBody(req);
      const note = String(body?.note || "").trim().slice(0, 500);
      if (note.length < 3) {
        sendJson(res, 400, {
          ok: false,
          error: "say what you did to solve it first",
        });
        return;
      }
      const result = sim.resolveWant(
        String(body?.id || ""),
        note,
        "a visitor",
      );
      sendJson(res, result.ok ? 200 : 404, result);
      return;
    }

    if (pathname === "/api/offering") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      if (!enforceRateLimit(res, "offering", ip)) return;
      const visitor = visitorFor(req, res);
      const body = await readBody(req);
      const result = sim.placeOffering(visitor, body?.text);
      const payload = { ok: result.ok, ...result, ...sim.offeringsPayload(visitor) };
      if (!result.ok) {
        sendJson(res, /a day|moment/.test(result.error || "") ? 429 : 400, payload);
        return;
      }
      sendJson(res, 200, payload);
      return;
    }

    if (pathname === "/api/offerings") {
      if (req.method !== "GET") {
        sendJson(res, 405, { ok: false, error: "use GET" });
        return;
      }
      const visitor = visitorFor(req, res);
      sendJson(res, 200, { ok: true, ...sim.offeringsPayload(visitor) });
      return;
    }

    if (pathname === "/api/admin/offering") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      const body = await readBody(req);
      sendJson(res, 200, sim.adminRemoveOffering(String(body?.id || "")));
      return;
    }

    if (pathname === "/api/admin/memory") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      const body = await readBody(req);
      sendJson(
        res,
        200,
        sim.forgetMemory(String(body?.id || "")),
      );
      return;
    }

    if (pathname === "/api/admin/fetch-log") {
      if (req.method !== "GET") {
        sendJson(res, 405, { ok: false, error: "use GET" });
        return;
      }
      const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit")) || 50));
      sendJson(res, 200, { ok: true, entries: await sim.fetchLog(limit) });
      return;
    }

    // Mail addresses and the consent list are private, so they live behind the
    // admin listener and the same second-lock token check as the rest of the
    // admin surface.
    if (pathname === "/api/admin/mail") {
      if (req.method !== "GET") {
        sendJson(res, 405, { ok: false, error: "use GET" });
        return;
      }
      sendJson(res, 200, sim.mailAdmin());
      return;
    }

    if (pathname === "/api/admin/mail/recipient") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      const body = await readBody(req);
      const result = sim.addMailRecipient({
        name: body?.name,
        address: body?.address,
        note: body?.note,
        consent: body?.consent,
        source: body?.source,
      });
      sendJson(res, result.ok ? 200 : 400, result);
      return;
    }

    if (pathname === "/api/admin/mail/remove") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      const body = await readBody(req);
      const result = sim.removeMailRecipient(String(body?.id || ""));
      sendJson(res, result.ok ? 200 : 404, result);
      return;
    }

    if (pathname === "/api/admin/mail/clear") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      sendJson(res, 200, sim.clearMailOutbox());
      return;
    }

    if (pathname === "/api/admin/assets") {
      if (req.method !== "GET") {
        sendJson(res, 405, { ok: false, error: "use GET" });
        return;
      }
      let assets = [];
      try {
        const names = await readdir(join(ROOT, "assets", "world"));
        assets = names
          .filter((name) => /^[a-z0-9][a-z0-9._-]*\.glb$/i.test(name))
          .sort()
          .map((name) => ({ name, kind: "glb" }));
      } catch {
        // No assets directory yet is a normal state, not an error.
      }
      sendJson(res, 200, { ok: true, assets });
      return;
    }

    if (pathname === "/api/admin/world") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      const body = await readBody(req);
      try {
        const next = validateWorld(body?.world);
        validateConfig(next);
        await writeWorldManifest(next);
        sim.reloadWorld(next);
        sendJson(res, 200, { ok: true, world: next });
      } catch (error) {
        sendJson(res, 400, {
          ok: false,
          error: String(error?.message || error),
          problems: error?.problems || [],
        });
      }
      return;
    }

    // Manual reading. The server still performs the fetch and the distil; this
    // only skips the look_up cooldown the model sees.
    if (pathname === "/api/world/lookup") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      const body = await readBody(req);
      const topic = String(body?.topic || "").trim();
      if (!topic) {
        sendJson(res, 400, { ok: false, error: "pass { topic: 'peat' }" });
        return;
      }
      sendJson(res, 200, sim.startLookup(topic, { force: true }));
      return;
    }

    // Generated art is stored under data/created/. It is the one thing under
    // data/ that is served, and only by id through this route.
    const artMatch = pathname.match(/^\/api\/created\/([^/]+)\.svg$/);
    if (artMatch) {
      if (req.method !== "GET") {
        sendJson(res, 405, { ok: false, error: "use GET" });
        return;
      }
      const svg = await sim.artFor(decodeURIComponent(artMatch[1]));
      if (!svg) {
        sendJson(res, 404, { ok: false, error: "no such creation" });
        return;
      }
      res.writeHead(200, {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Content-Length": Buffer.byteLength(svg),
        "Cache-Control": "public, max-age=3600",
      });
      res.end(svg);
      return;
    }

    // A visitor buying from the market. This is still fake money: it credits
    // the creature's ledger and marks the piece sold, nothing else.
    if (pathname === "/api/market/buy") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      if (!enforceRateLimit(res, "market", ip)) return;
      const body = await readBody(req);
      const result = sim.buyFromMarket(String(body?.id || ""));
      sendJson(res, result.ok ? 200 : 400, result);
      return;
    }

    if (pathname === "/api/admin/approval") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      const body = await readBody(req);
      const result = sim.decideApproval(body?.id, body?.decision);
      sendJson(res, result.ok ? 200 : 400, result);
      return;
    }

    if (pathname === "/api/config") {
      if (req.method === "GET") {
        sendJson(res, 200, { ok: true, config: sim.snapshot().config });
        return;
      }
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use GET or POST" });
        return;
      }
      const body = await readBody(req);
      const applied = sim.setTuning(body?.patch || body || {});
      sendJson(res, 200, { ok: true, applied, config: sim.snapshot().config });
      return;
    }

    if (pathname === "/api/admin/brain") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      const body = await readBody(req);
      const mode = String(body?.mode || "").trim().toLowerCase();
      try {
        sendJson(res, 200, { ok: true, mode: sim.setBrainMode(mode) });
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error?.message || error) });
      }
      return;
    }

    if (pathname === "/api/admin/action") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      const body = await readBody(req);
      const action = String(body?.action || "").trim();
      if (action === "think") {
        sim.think();
        sendJson(res, 200, { ok: true, started: true });
      } else if (action === "flush-journal") {
        sim.flushJournal({ force: true });
        sendJson(res, 200, { ok: true, started: true });
      } else if (action === "news") {
        sendJson(res, 200, { ok: true, newsletter: sim.newsletter() });
      } else if (action === "lock") {
        sendJson(res, 200, { ok: true, locked: sim.lock() });
      } else if (action === "age-memory") {
        const days = Math.max(0, Math.min(365, Number(body?.days) || 14));
        const result = sim.sweepMemory({ ageDays: days });
        sendJson(res, 200, {
          ok: true,
          decayed: result.decayed.length,
          forgotten: result.forgotten.length,
        });
      } else if (action === "clear-journal") {
        sendJson(res, 200, sim.clearJournal());
      } else if (action === "reset-tuning") {
        sendJson(res, 200, { ok: true, config: sim.resetTuning() });
      } else if (action === "act") {
        sendJson(res, 200, sim.act(String(body?.act || ""), body?.target));
      } else if (action === "offer-test") {
        const visitor = visitorFor(req, res);
        sendJson(res, 200, sim.debugOffer(visitor, String(body?.text || "")));
      } else if (action === "inspect-offering") {
        sendJson(res, 200, sim.debugInspect());
      } else if (action === "save") {
        sendJson(res, 200, await sim.saveAll());
      } else if (action === "reset") {
        sendJson(res, 200, sim.resetCreature());
      } else if (action === "sleep") {
        sendJson(res, 200, await sim.consolidateNow());
      } else if (action === "hungry") {
        sendJson(res, 200, sim.makeHungry());
      } else if (action === "time") {
        sendJson(res, 200, sim.setClock(Number(body?.minutes)));
      } else {
        sendJson(res, 400, { ok: false, error: `unknown action: ${action}` });
      }
      return;
    }

    // Wikipedia or an allowlisted URL, for manual testing. The simulation uses
    // the same module and does not go through HTTP for its own reads.
    if (pathname === "/api/lookup") {
      const topic = (url.searchParams.get("topic") || "").trim();
      const target = (url.searchParams.get("url") || "").trim();
      const max = Math.max(
        20,
        Math.min(300, Number(url.searchParams.get("max")) || CONFIG.lookup.maxWords),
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
        // readable line so a caller can react instead of crashing.
        sendJson(res, 200, {
          ok: false,
          error: String(error?.message || error),
          text: "you tried to look something up but it didn't work.",
        });
      }
      return;
    }

    if (pathname.startsWith("/api/")) {
      sendJson(res, 404, { ok: false, error: "no such route" });
      return;
    }

    if (pathname === "/writings" || pathname === "/writings/") {
      sendHtml(res, 200, writingsPage(sim.publishedWritings(), nonce));
      return;
    }

    if (pathname === "/library" || pathname === "/library/") {
      sendHtml(res, 200, libraryPage(sim.libraryPayload().entries, nonce));
      return;
    }

    await serveStatic(req, res, { pathname, nonce, admin });
  }

  async function handle(req, res, { admin }) {
    const started = Date.now();
    const nonce = newNonce();
    const ip = clientAddress(req, { trustProxy });
    const secure = requestIsSecure(req, {
      trustProxy,
      force: secureCookiesForced,
    });
    applySecurityHeaders(res, { nonce, secure });
    res.on("finish", () => {
      // Path only: never log query strings, bodies or the visitor cookie.
      let pathname = "/";
      try {
        pathname = new URL(req.url || "/", "http://localhost").pathname;
      } catch {
        // Keep the fallback.
      }
      try {
        log.log?.(
          `${req.method} ${pathname} ${res.statusCode} ${Date.now() - started}ms ${ip}`,
        );
      } catch {
        // Logging must never break a response.
      }
    });

    try {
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
      await route(req, res, { admin, url, nonce, ip });
    } catch (error) {
      if (error instanceof HttpError) {
        sendJson(res, error.status, { ok: false, error: error.message });
        return;
      }
      log.error?.("request failed:", error?.message || error);
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: "internal error" });
      } else {
        try {
          res.end();
        } catch {
          // The response is already gone.
        }
      }
    }
  }

  const publicServer = createServer((req, res) => {
    handle(req, res, { admin: false }).catch(() => {});
  });
  const adminServer = createServer((req, res) => {
    handle(req, res, { admin: true }).catch(() => {});
  });

  function onSimEvent(type) {
    if (type === "state") {
      broadcast("state", sim.snapshot());
    } else if (type === "journal") {
      broadcast("journal", {
        entries: sim.state.journal,
        buffered: sim.state.journalBuffer.length,
        nextAt: sim.journal.nextAt,
        days: sim.journal.days,
        cycles: sim.journal.cycles,
      });
    } else if (type === "memory") {
      broadcast("memory", memoryPayload());
    } else if (type === "motion") {
      broadcast("motion", sim.nextMotion());
    } else if (type === "offerings") {
      broadcastOfferings();
    } else if (type === "writings") {
      broadcast("writings", sim.writingsPayload());
    } else if (type === "library") {
      broadcast("library", sim.libraryPayload());
    } else if (type === "mail") {
      // Addresses stay behind the admin route; the stream only carries counts.
      broadcast("mail", sim.snapshot().mail);
    } else if (type === "videos") {
      broadcast("videos", sim.snapshot().video);
    }
  }

  function listen(port, host, adminPort, adminHost) {
    const open = (server, targetPort, targetHost) =>
      new Promise((resolveListen, rejectListen) => {
        const onError = (error) => {
          server.off("listening", onListening);
          rejectListen(error);
        };
        const onListening = () => {
          server.off("error", onError);
          resolveListen();
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(targetPort, targetHost);
      });
    return Promise.all([
      open(publicServer, port, host),
      open(adminServer, adminPort, adminHost),
    ]);
  }

  function closeClients() {
    for (const client of clients) {
      try {
        client.end();
      } catch {
        // The client is already gone.
      }
    }
    clients.clear();
  }

  async function close() {
    clearInterval(pruneTimer);
    closeClients();
    await Promise.all([closeServer(publicServer), closeServer(adminServer)]);
  }

  return {
    publicServer,
    adminServer,
    handle,
    onSimEvent,
    broadcast,
    listen,
    closeClients,
    close,
  };
}

async function main() {
  const env = process.env;
  const port = Number(env.PORT || 8080);
  const host = env.HOST || "0.0.0.0";
  const adminPort = Number(env.ADMIN_PORT || 8081);
  const adminHost = env.ADMIN_HOST || "127.0.0.1";

  if (adminPort === port) {
    throw new Error("ADMIN_PORT must be different from PORT");
  }
  if (!isLoopbackHost(adminHost)) {
    throw new Error("ADMIN_HOST must be a loopback address");
  }
  if (proxyMode(env) === "off" && host !== "127.0.0.1" && host !== "::1") {
    console.warn(
      "warning: PINO_TRUST_PROXY is off; behind a tunnel every visitor looks like 127.0.0.1 (per-IP limits and Secure cookies will not work).",
    );
  }

  let app;
  const sim = createSim({
    onEvent(type) {
      app?.onSimEvent(type);
    },
  });
  app = createApp({ sim, env });

  await sim.init();
  await app.listen(port, host, adminPort, adminHost);

  console.log(`Wamdarius public server running at http://${host}:${port}`);
  console.log(
    `Wamdarius admin server running at http://${adminHost}:${adminPort} (loopback only)`,
  );
  console.log(`Serving files from ${ROOT}`);
  console.log(`Brain mode: ${sim.snapshot().mode}`);
  sim.start();

  let closing = false;
  async function shutdown(signal) {
    if (closing) return;
    closing = true;
    console.log(`${signal}: saving world and exiting`);
    sim.stop();
    try {
      sim.saveNowSync();
    } catch (error) {
      console.error("final save failed:", error?.message || error);
    }
    app.closeClients();
    const force = setTimeout(() => process.exit(0), 1500);
    force.unref();
    await app.close();
    clearTimeout(force);
    process.exit(0);
  }

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

const isMain =
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMain) {
  main().catch((error) => {
    console.error("fatal:", error?.message || error);
    process.exit(1);
  });
}
