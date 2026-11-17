// The view server. It owns the simulation (see src/sim.js), serves the page,
// and exposes a small HTTP API. Nothing in the browser drives the world: the
// viewer POSTs intents and receives snapshots over SSE.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { CONFIG } from "./src/config.js";
import { lookupTopic, lookupUrl } from "./src/fetch-page.js";
import { recall } from "./src/memory.js";
import { DATA_DIR, ROOT } from "./src/persist.js";
import { createSim } from "./src/sim.js";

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
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

const clients = new Set();

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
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
      });
    } else if (type === "memory") {
      broadcast("memory", {
        facts: sim.memory.facts,
        sweepAt: sim.memory.sweepAt,
        forgotten: sim.memory.forgotten,
      });
    }
  },
});

function memoryPayload() {
  return {
    ok: true,
    facts: sim.memory.facts,
    sweepAt: sim.memory.sweepAt,
    forgotten: sim.memory.forgotten,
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
    },
    memory: {
      facts: sim.memory.facts,
      sweepAt: sim.memory.sweepAt,
      forgotten: sim.memory.forgotten,
    },
  };
}

function handleStream(req, res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write("retry: 2000\n\n");
  res.write(`event: state\ndata: ${JSON.stringify(sim.snapshot())}\n\n`);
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
      });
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
      const hits = recall(sim.memory.facts, query, { limit });
      sendJson(res, 200, { ok: true, query, count: hits.length, facts: hits });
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
      sendJson(res, 200, { ok: true, query, count: hits.length, facts: hits });
      return;
    }

    if (url.pathname === "/api/message") {
      if (req.method !== "POST") {
        sendJson(res, 405, { ok: false, error: "use POST" });
        return;
      }
      const body = await readBody(req);
      const text = String(body?.text || "").trim();
      if (!text) {
        sendJson(res, 400, { ok: false, error: "say something first" });
        return;
      }
      sendJson(res, 200, sim.sendMessage(text));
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
  console.log(`Pino server running at http://${HOST}:${PORT}`);
  console.log(`Serving files from ${ROOT}`);
  console.log(`Brain mode: ${sim.snapshot().mode}`);
});
sim.start();
