import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server.js";

const silent = { log() {}, warn() {}, error() {} };

// A tiny stand-in for the simulation. These tests are about HTTP policy, not
// creature behaviour, so every reply is deterministic and nothing touches
// data/ on disk.
function fakeSim() {
  const state = { journal: [], journalBuffer: [], memory: [] };
  return {
    ready: true,
    world: { props: [] },
    state,
    journal: { entries: [], buffer: [], nextAt: 0, days: [], cycles: 0 },
    mind: { dayLog: [] },
    snapshot: () => ({ mode: "fake", config: {}, memory: {} }),
    health: () => ({ ticking: true, lastTickAt: Date.now() }),
    offeringsPayload: () => ({
      standing: {
        kept: 0,
        cap: 3,
        used: 0,
        remaining: 3,
        tier: { key: "new", name: "a new face", from: 0, nextAt: 1 },
        color: "#9aa3b2",
        offerings: [],
      },
      mine: [],
      world: [],
      wants: [],
      want: null,
    }),
    placeOffering: () => ({
      ok: true,
      offering: { id: "o-1-2", state: "waiting" },
    }),
    buyFromMarket: () => ({ ok: true }),
    ask: async () => [],
    resolveWant: () => ({ ok: true }),
    writingsPayload: () => ({ ok: true, pieces: [] }),
    publishedWritings: () => [],
    libraryPayload: () => ({ ok: true, entries: [] }),
    fetchLog: async () => [],
    setTuning: () => ({ applied: true }),
    nextMotion: () => ({}),
    adminRemoveOffering: () => ({ ok: true }),
    forgetMemory: () => ({ ok: true }),
    startLookup: () => ({ ok: true }),
    reloadWorld: () => ({ ok: true }),
    decideApproval: () => ({ ok: true }),
    setBrainMode: (mode) => mode,
    think: () => {},
    flushJournal: () => {},
    newsletter: () => ({}),
    lock: () => ({}),
    sweepMemory: () => ({ decayed: [], forgotten: [] }),
    clearJournal: () => ({ ok: true }),
    resetTuning: () => ({}),
    act: () => ({ ok: true }),
    debugOffer: () => ({ ok: true }),
    debugInspect: () => ({ ok: true }),
    saveAll: async () => ({ ok: true }),
    resetCreature: () => ({ ok: true }),
    consolidateNow: async () => ({ ok: true }),
    makeHungry: () => ({ ok: true }),
    setClock: () => ({ ok: true }),
    artFor: async () => null,
  };
}

function listen(server) {
  return new Promise((resolvePort, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolvePort(server.address().port));
  });
}

async function withApp(env, fn) {
  const app = createApp({
    sim: fakeSim(),
    env: { PINO_TRUST_PROXY: "", ...env },
    log: silent,
  });
  const pubPort = await listen(app.publicServer);
  const admPort = await listen(app.adminServer);
  try {
    await fn({
      app,
      pub: `http://127.0.0.1:${pubPort}`,
      adm: `http://127.0.0.1:${admPort}`,
    });
  } finally {
    await app.close();
  }
}

// --- admin isolation -------------------------------------------------------

test("the public listener never routes admin paths", async () => {
  await withApp({}, async ({ pub }) => {
    const log = await fetch(`${pub}/api/admin/fetch-log`);
    assert.equal(log.status, 404);

    const config = await fetch(`${pub}/api/config`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.9",
      },
      body: JSON.stringify({ patch: {} }),
    });
    assert.equal(config.status, 404);

    const lookup = await fetch(`${pub}/api/world/lookup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ topic: "peat" }),
    });
    assert.equal(lookup.status, 404);

    const manual = await fetch(`${pub}/api/lookup?topic=peat`);
    assert.equal(manual.status, 404);
  });
});

test("the admin listener rejects a request carrying proxy headers", async () => {
  await withApp({}, async ({ adm }) => {
    const direct = await fetch(`${adm}/api/admin/fetch-log`);
    assert.equal(direct.status, 200);

    for (const header of [
      { "x-forwarded-for": "203.0.113.9" },
      { "x-forwarded-proto": "https" },
      { "cf-connecting-ip": "203.0.113.9" },
      { "tailscale-user-login": "owner@example.com" },
    ]) {
      const res = await fetch(`${adm}/api/admin/fetch-log`, { headers: header });
      assert.equal(res.status, 403, JSON.stringify(header));
    }
  });
});

test("the admin token is required when one is configured", async () => {
  await withApp({ PINO_ADMIN_TOKEN: "s3cret" }, async ({ adm }) => {
    const missing = await fetch(`${adm}/api/admin/fetch-log`);
    assert.equal(missing.status, 401);
    const wrong = await fetch(`${adm}/api/admin/fetch-log`, {
      headers: { "x-pino-token": "nope" },
    });
    assert.equal(wrong.status, 401);
    const good = await fetch(`${adm}/api/admin/fetch-log`, {
      headers: { "x-pino-token": "s3cret" },
    });
    assert.equal(good.status, 200);
  });
});

// --- health ---------------------------------------------------------------

test("health does not reveal a filesystem path", async () => {
  await withApp({}, async ({ pub, adm }) => {
    const res = await fetch(`${pub}/api/health`);
    assert.equal(res.status, 200);
    const text = await res.text();
    const data = JSON.parse(text);
    assert.equal("root" in data, false);
    assert.doesNotMatch(text, /\/Users|\/opt\/|server\.js|data\//);

    const adminRes = await fetch(`${adm}/api/health`);
    assert.equal(adminRes.status, 200);
    assert.equal("root" in (await adminRes.json()), false);
  });
});

// --- cookies --------------------------------------------------------------

test("the visitor cookie is Secure only over trusted HTTPS", async () => {
  await withApp({ PINO_TRUST_PROXY: "1" }, async ({ pub }) => {
    const secureRes = await fetch(`${pub}/api/offerings`, {
      headers: { "x-forwarded-proto": "https" },
    });
    const secureCookie = secureRes.headers.get("set-cookie") || "";
    assert.match(secureCookie, /pino_v=/);
    assert.match(secureCookie, /HttpOnly/i);
    assert.match(secureCookie, /SameSite=Lax/i);
    assert.match(secureCookie, /;\s*Secure/i);

    const plainRes = await fetch(`${pub}/api/offerings`);
    const plainCookie = plainRes.headers.get("set-cookie") || "";
    assert.match(plainCookie, /pino_v=/);
    assert.doesNotMatch(plainCookie, /Secure/i);
  });
});

// --- rate limits and bodies ----------------------------------------------

test("offering POSTs are limited per IP, not per cookie", async () => {
  await withApp({ PINO_TRUST_PROXY: "1" }, async ({ pub }) => {
    const post = (ip) =>
      fetch(`${pub}/api/offering`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": ip,
        },
        body: JSON.stringify({ text: "a smooth stone" }),
      });

    for (let i = 0; i < 6; i += 1) {
      const res = await post("203.0.113.7");
      assert.equal(res.status, 200, `request ${i + 1}`);
    }
    const limited = await post("203.0.113.7");
    assert.equal(limited.status, 429);
    assert.ok(limited.headers.get("retry-after"));

    // A different address has its own bucket.
    const other = await post("203.0.113.8");
    assert.equal(other.status, 200);
  });
});

test("non-JSON request bodies are rejected with 415", async () => {
  await withApp({}, async ({ pub }) => {
    const res = await fetch(`${pub}/api/offering`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "a stone",
    });
    assert.equal(res.status, 415);
  });
});

test("the 512 KB body cap is enforced with 413", async () => {
  await withApp({}, async ({ pub }) => {
    const body = JSON.stringify({ text: "a".repeat(600 * 1024) });
    const res = await fetch(`${pub}/api/offering`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });
    assert.equal(res.status, 413);
  });
});

// --- static files and headers --------------------------------------------

test("the public static allowlist blocks repo and state files", async () => {
  await withApp({}, async ({ pub }) => {
    for (const path of [
      "/server.js",
      "/package.json",
      "/data/world.json",
      "/.env",
      "/RUNBOOK.md",
      "/world/world.json",
      "/deploy/Caddyfile",
      "/test/server.test.js",
      "/src/editor.js",
      "/%2e%2e/server.js",
      "/src/%2e%2e/%2e%2e/server.js",
      "/assets/../server.js",
    ]) {
      const res = await fetch(`${pub}${path}`);
      assert.equal(res.status, 404, path);
    }

    const viewer = await fetch(`${pub}/src/viewer.js`);
    assert.equal(viewer.status, 200);
    const three = await fetch(`${pub}/vendor/three/three.module.js`);
    assert.equal(three.status, 200);
  });
});

test("the editor script is served only on the admin listener", async () => {
  await withApp({}, async ({ pub, adm }) => {
    assert.equal((await fetch(`${pub}/src/editor.js`)).status, 404);
    assert.equal((await fetch(`${adm}/src/editor.js`)).status, 200);
  });
});

test("HTML carries a nonce CSP and only the admin listener marks itself admin", async () => {
  await withApp({}, async ({ pub, adm }) => {
    const res = await fetch(`${pub}/`);
    const csp = res.headers.get("content-security-policy") || "";
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /nonce-/);
    assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("x-frame-options"), "DENY");

    const html = await res.text();
    assert.match(html, /window\.PINO_ADMIN=false/);
    assert.match(html, /<script nonce=/);
    assert.doesNotMatch(html, /<html[^>]*data-admin="true"/);

    const adminRes = await fetch(`${adm}/`);
    const adminHtml = await adminRes.text();
    assert.match(adminHtml, /window\.PINO_ADMIN=true/);
    assert.match(adminHtml, /<html[^>]*data-admin="true"/);
  });
});
