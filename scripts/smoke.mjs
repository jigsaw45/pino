// End-to-end smoke test. Starts a real server on a spare port, leaves an
// offering through the same HTTP routes the browser uses, forces the creature
// to inspect it, restarts the server, and checks the verdict and standing
// survived. Run with: node scripts/smoke.mjs
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const firstPort = 8300 + Math.floor(Math.random() * 200);
const firstAdminPort = firstPort + 100;
const secondPort = firstPort + 200;
const secondAdminPort = firstPort + 300;

let child = null;
let logs = "";

function start(port, adminPort) {
  logs = "";
  const env = {
    ...process.env,
    PORT: String(port),
    ADMIN_PORT: String(adminPort),
    ADMIN_HOST: "127.0.0.1",
    HOST: "127.0.0.1",
    PINO_BRAIN: "fake",
  };
  child = spawn(process.execPath, ["server.js"], {
    cwd: root,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => {
    logs += chunk;
  });
  child.stderr.on("data", (chunk) => {
    logs += chunk;
  });
}

async function waitFor(base) {
  for (let i = 0; i < 150; i += 1) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok && (await res.json()).ready) return;
    } catch {
      // not up yet
    }
    await sleep(100);
  }
  throw new Error(`server did not start on ${base}\n${logs}`);
}

async function stop() {
  if (!child) return;
  const exited = new Promise((resolveExit) => child.once("exit", resolveExit));
  child.kill("SIGTERM");
  await Promise.race([exited, sleep(4000)]);
  child = null;
}

async function json(base, path, options = {}) {
  const res = await fetch(`${base}${path}`, options);
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const base = `http://127.0.0.1:${firstPort}`;
const adminBase = `http://127.0.0.1:${firstAdminPort}`;
start(firstPort, firstAdminPort);
await waitFor(base);
await waitFor(adminBase);

try {
  // The public listener must not expose the admin surface, even from
  // loopback, because a tunnel or proxy connects from loopback too.
  const blocked = await fetch(`${base}/api/admin/fetch-log`);
  assert(blocked.status === 404, "admin route leaked on the public port");

  const world = await json(base, "/api/world");
  assert(world.res.ok && world.data.world.props.length > 0, "no world manifest");

  // First visit: create the cookie and a visitor record.
  const first = await fetch(`${base}/api/offerings`);
  const cookie = String(first.headers.get("set-cookie") || "").split(";")[0];
  assert(cookie.startsWith("pino_v="), "no visitor cookie");
  const initial = await first.json();
  assert(initial.standing.tier.key === "new", "visitor did not start as a new face");

  const headers = { Cookie: cookie, "Content-Type": "application/json" };

  const normal = await json(base, "/api/offering", {
    method: "POST",
    headers,
    body: JSON.stringify({ text: "a smooth stone from the river" }),
  });
  assert(normal.res.ok && normal.data.offering.state === "waiting", "offering was not accepted");

  // The second offering is a deliberate rate-limit test target; wait out the
  // minimum gap instead of bypassing the same rule the UI obeys.
  await sleep(5200);
  const test = await json(adminBase, "/api/admin/action", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "offer-test", text: "a smoke test feather" }),
  });
  assert(test.res.ok && test.data.ok, "debug offering failed");

  await sleep(400);
  const inspect = await json(adminBase, "/api/admin/action", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "inspect-offering" }),
  });
  assert(inspect.res.ok && inspect.data.ok, "inspect did not start");

  let verdict = null;
  for (let i = 0; i < 40; i += 1) {
    const current = await json(base, "/api/offerings", { headers });
    const item = (current.data.mine || []).find(
      (entry) => entry.text === "a smoke test feather",
    );
    if (item && (item.state === "kept" || item.state === "let_go")) {
      verdict = item;
      break;
    }
    await sleep(150);
  }
  assert(verdict, "the judge never produced a verdict");
  assert(verdict.verdict.length > 0, "the verdict has no line");

  const beforeRestart = await json(base, "/api/offerings", { headers });
  const keptBefore = beforeRestart.data.standing.kept;

  await json(adminBase, "/api/admin/action", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "save" }),
  });
  await stop();

  start(secondPort, secondAdminPort);
  const base2 = `http://127.0.0.1:${secondPort}`;
  const adminBase2 = `http://127.0.0.1:${secondAdminPort}`;
  await waitFor(base2);
  await waitFor(adminBase2);

  const afterRestart = await json(base2, "/api/offerings", { headers });
  const item = (afterRestart.data.mine || []).find(
    (entry) => entry.text === "a smoke test feather",
  );
  assert(item, "the offering did not survive the restart");
  assert(item.state === verdict.state, "the offering state changed across restart");
  assert(item.verdict === verdict.verdict, "the verdict changed across restart");
  assert(
    afterRestart.data.standing.kept === keptBefore,
    "standing changed across restart",
  );

  for (const entry of afterRestart.data.mine || []) {
    await json(adminBase2, "/api/admin/offering", {
      method: "POST",
      headers,
      body: JSON.stringify({ id: entry.id }),
    });
  }

  console.log(
    `smoke ok — ${world.data.world.props.length} props, verdict "${verdict.state}", standing kept=${keptBefore}`,
  );
} catch (error) {
  console.error(`smoke failed: ${error.message}`);
  if (logs) console.error(logs.trim());
  process.exitCode = 1;
} finally {
  await stop();
}
