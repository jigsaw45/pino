// The view server. It owns the simulation (see src/sim.js), serves the page,
// and exposes a small HTTP API. Nothing in the browser drives the world: the
// viewer POSTs intents and receives snapshots over SSE.
import { createServer } from "node:http";
import { copyFile, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { CONFIG, validateConfig } from "./src/config.js";
import { lookupTopic, lookupUrl } from "./src/fetch-page.js";
import { recallMemories } from "./src/memory.js";
import { newVisitorId } from "./src/offerings.js";
import { DATA_DIR, ROOT } from "./src/persist.js";
import { createSim } from "./src/sim.js";
import { validateWorld } from "./src/world-manifest.js";

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "0.0.0.0";
const MAX_BODY_BYTES = 512 * 1024;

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
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

const clients = new Set();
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

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function libraryPage(entries) {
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
<style>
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

function writingsPage(pieces) {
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
<style>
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

const VISITOR_COOKIE = "pino_v";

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
  res.setHeader(
    "Set-Cookie",
    `${VISITOR_COOKIE}=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000`,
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

function isLoopback(req) {
  const address = req.socket.remoteAddress || "";
  return (
    address === "127.0.0.1" ||
    address === "::1" ||
    address === "::ffff:127.0.0.1"
  );
}

// Admin routes are a local authoring surface, not auth. Loopback is the real
// boundary; PINO_ADMIN_TOKEN adds a second lock for a machine that is shared.
function requireAdmin(req, res) {
  if (!isLoopback(req)) {
    sendJson(res, 403, {
      ok: false,
      error: "admin routes are loopback-only",
    });
    return false;
  }
  const expected = process.env.PINO_ADMIN_TOKEN;
  if (expected && String(req.headers["x-pino-token"] || "") !== expected) {
    sendJson(res, 401, { ok: false, error: "admin token required" });
    return false;
  }
  return true;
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

const sim = createSim({
  onEvent(type) {
    if (!sim) return;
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
    }
  },
});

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

function handleStream(req, res) {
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
  req.on("close", () => {
    clearInterval(heartbeat);
    clients.delete(res);
  });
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

  try {
    if (
      (url.pathname.startsWith("/api/admin/") ||
        (url.pathname === "/api/config" && req.method === "POST")) &&
      !requireAdmin(req, res)
    ) {
      return;
    }

    if (url.pathname === "/api/health") {
      sendJson(res, 200, {
        ok: true,
        service: "pino",
        ready: sim.ready,
        mode: sim.snapshot().mode,
        root: ROOT,
      });
      return;
    }

    if (url.pathname === "/api/stream") {
      handleStream(req, res);
      return;
    }

    // The manifest is authored source, served to the renderer so the browser
    // and the simulation cannot drift. The browser never imports the JSON
    // directly.
    if (url.pathname === "/api/world") {
      if (req.method !== "GET") {
        sendJson(res, 405, { ok: false, error: "use GET" });
        return;
      }
      sendJson(res, 200, { ok: true, world: sim.world });
      return;
    }

    // Everything the viewer needs for a first paint, including the two stores
    // that are too big to repeat in every 1 Hz snapshot.
    if (url.pathname === "/api/state") {
      sendJson(res, 200, statePayload());
      return;
    }

    if (url.pathname === "/api/journal") {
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

    if (url.pathname === "/api/writings") {
      sendJson(res, 200, sim.writingsPayload());
      return;
    }

    if (url.pathname === "/api/library") {
      sendJson(res, 200, sim.libraryPayload());
      return;
    }

    // Memory is owned by the simulation. GET is read-only; writes go through
    // learning or the explicit admin action, never through this route.
    if (url.pathname === "/api/memory") {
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

    if (url.pathname === "/api/memory/recall") {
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
    if (url.pathname === "/api/memory/ask") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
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

    if (url.pathname === "/api/message") {
      // Chat was removed in M8. Keep the explicit 404 instead of falling
      // through to "no such route" so the removal is legible to old clients.
      sendJson(res, 404, {
        ok: false,
        error: "chat was removed; leave an offering instead",
      });
      return;
    }

    if (url.pathname === "/api/wants/resolve") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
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

    if (url.pathname === "/api/offering") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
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

    if (url.pathname === "/api/offerings") {
      if (req.method !== "GET") {
        sendJson(res, 405, { ok: false, error: "use GET" });
        return;
      }
      const visitor = visitorFor(req, res);
      sendJson(res, 200, { ok: true, ...sim.offeringsPayload(visitor) });
      return;
    }

    if (url.pathname === "/api/admin/offering") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      const body = await readBody(req);
      sendJson(res, 200, sim.adminRemoveOffering(String(body?.id || "")));
      return;
    }

    if (url.pathname === "/api/admin/memory") {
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

    if (url.pathname === "/api/admin/fetch-log") {
      if (req.method !== "GET") {
        sendJson(res, 405, { ok: false, error: "use GET" });
        return;
      }
      const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit")) || 50));
      sendJson(res, 200, { ok: true, entries: await sim.fetchLog(limit) });
      return;
    }

    if (url.pathname === "/api/admin/assets") {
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

    if (url.pathname === "/api/admin/world") {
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
    if (url.pathname === "/api/world/lookup") {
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
    const artMatch = url.pathname.match(/^\/api\/created\/([^/]+)\.svg$/);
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
    if (url.pathname === "/api/market/buy") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      const body = await readBody(req);
      const result = sim.buyFromMarket(String(body?.id || ""));
      sendJson(res, result.ok ? 200 : 400, result);
      return;
    }

    if (url.pathname === "/api/admin/approval") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      const body = await readBody(req);
      const result = sim.decideApproval(body?.id, body?.decision);
      sendJson(res, result.ok ? 200 : 400, result);
      return;
    }

    if (url.pathname === "/api/config") {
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

    if (url.pathname === "/api/admin/brain") {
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

    if (url.pathname === "/api/admin/action") {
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
    if (url.pathname === "/api/lookup") {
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

    if (url.pathname.startsWith("/api/")) {
      sendJson(res, 404, { ok: false, error: "no such route" });
      return;
    }

    if (url.pathname === "/writings" || url.pathname === "/writings/") {
      sendHtml(res, 200, writingsPage(sim.publishedWritings()));
      return;
    }

    if (url.pathname === "/library" || url.pathname === "/library/") {
      sendHtml(res, 200, libraryPage(sim.libraryPayload().entries));
      return;
    }

    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/") pathname = "/index.html";
    // Runtime state lives under data/ and is only reachable through the API,
    // so memory, journal and world snapshots are not served as plain files.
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
  } catch (error) {
    sendJson(res, 500, { ok: false, error: String(error?.message || error) });
  }
});

let closing = false;
function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`${signal}: saving world and exiting`);
  sim.stop();
  try {
    sim.saveNowSync();
  } catch (error) {
    console.error("final save failed:", error?.message || error);
  }
  for (const client of clients) {
    try {
      client.end();
    } catch {
      // The client is already gone.
    }
  }
  clients.clear();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

await sim.init();
server.listen(PORT, HOST, () => {
  console.log(`Wamdarius server running at http://${HOST}:${PORT}`);
  console.log(`Serving files from ${ROOT}`);
  console.log(`Brain mode: ${sim.snapshot().mode}`);
});
sim.start();
