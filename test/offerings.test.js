import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createState } from "../src/state.js";
import {
  applyVerdict,
  canOffer,
  createOffering,
  fakeVerdict,
  getVisitor,
  hydrateStores,
  inspectTags,
  makeStores,
  noticeNearby,
  offeringsFor,
  standingFor,
  tierOf,
  worldMarkers,
} from "../src/offerings.js";
import { judgeOffering } from "../src/judge.js";
import { parseVerdict } from "../src/brain.js";
import { validateWorld } from "../src/world-manifest.js";
import { isWalkable } from "../src/physics.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const world = validateWorld(
  JSON.parse(readFileSync(join(root, "world", "world.json"), "utf8")),
);
const VISITOR = "v-testvisitor-01";

function rngFrom(seed = 7) {
  let value = seed;
  return () => {
    value = (value * 1664525 + 1013904223) % 4294967296;
    return value / 4294967296;
  };
}

function fresh() {
  const stores = makeStores();
  const state = createState(0);
  state.body.x = world.spawn.x;
  state.body.z = world.spawn.z;
  state.goal = null;
  state.phase = "acting";
  state.memory = [];
  return { stores, state };
}

test("tier thresholds and daily caps match the 3EYES ladder", () => {
  assert.equal(tierOf(0).key, "new");
  assert.equal(tierOf(1).key, "known");
  assert.equal(tierOf(3).key, "familiar");
  assert.equal(tierOf(10).key, "own");
  assert.equal(tierOf(999).key, "own");
  assert.equal(tierOf(0).nextAt, 1);
  assert.equal(tierOf(1).nextAt, 3);
  assert.equal(tierOf(3).nextAt, 10);
});

test("a visitor can leave up to the tier cap and then is refused", () => {
  const { stores, state } = fresh();
  getVisitor(stores, VISITOR, 1000);
  let now = 1000;
  for (let i = 0; i < 3; i += 1) {
    const result = createOffering({
      state,
      world,
      stores,
      visitorId: VISITOR,
      text: `offering number ${i}`,
      now,
      rng: rngFrom(i + 1),
    });
    assert.equal(result.ok, true, result.error);
    now += 10000;
  }
  const fourth = createOffering({
    state,
    world,
    stores,
    visitorId: VISITOR,
    text: "one too many",
    now,
    rng: rngFrom(9),
  });
  assert.equal(fourth.ok, false);
  assert.match(fourth.error, /a day/);
  assert.equal(stores.offerings.length, 3);
});

test("a created offering is reachable, far away and waiting", () => {
  const { stores, state } = fresh();
  getVisitor(stores, VISITOR, 0);
  const result = createOffering({
    state,
    world,
    stores,
    visitorId: VISITOR,
    text: "I found a smooth stone by the river.",
    now: 0,
    rng: rngFrom(3),
  });
  assert.equal(result.ok, true);
  const offering = result.offering;
  assert.equal(offering.state, "waiting");
  assert.ok(isWalkable(world, offering.x, offering.z, 0.2));
  const away = Math.hypot(offering.x - state.body.x, offering.z - state.body.z);
  assert.ok(away >= 8, `only ${away.toFixed(1)}m away`);
  assert.equal(result.standing.used, 1);
  assert.equal(result.standing.remaining, 2);
});

test("perception notices the nearest waiting offering and fills inspect tags", () => {
  const { stores, state } = fresh();
  getVisitor(stores, VISITOR, 0);
  const result = createOffering({
    state,
    world,
    stores,
    visitorId: VISITOR,
    text: "a tiny blue feather",
    now: 0,
    rng: rngFrom(5),
  });
  assert.equal(result.ok, true);
  const offering = result.offering;
  state.body.x = offering.x;
  state.body.z = offering.z;
  const noticed = noticeNearby(state, world, stores, 500);
  assert.equal(noticed.id, offering.id);
  assert.equal(offering.state, "noticed");
  assert.ok(offering.seenAt > 0);
  assert.equal(state.focusOffering.id, offering.id);
  assert.ok(state.dynamicTargets.inspect.length > 0);
  assert.ok(inspectTags(world).includes("bench"));
});

test("a kept verdict raises standing, colours the crystal and writes memory", () => {
  const { stores, state } = fresh();
  getVisitor(stores, VISITOR, 0);
  const result = createOffering({
    state,
    world,
    stores,
    visitorId: VISITOR,
    text: "a small painted shell",
    now: 0,
    rng: rngFrom(6),
  });
  const offering = result.offering;
  offering.state = "noticed";
  const applied = applyVerdict(state, stores, offering.id, {
    verdict: "kept",
    line: "It belongs here, with me.",
  }, 1000);
  assert.equal(applied.offering.state, "kept");
  assert.equal(applied.memoryAdded, true);
  assert.equal(stores.visitors[VISITOR].kept, 1);
  assert.equal(applied.offering.color, "#5b7cfa");
  const memory = state.memory.find((item) => item.source === `offering:${offering.id}`);
  assert.ok(memory, "no memory written");
  assert.match(memory.text, /painted shell/);
  assert.equal(memory.section, "memory");
  assert.equal(standingFor(stores, VISITOR, 1000).tier.name, "someone he knows");
});

test("a kept offering can fulfil the current want", () => {
  const { stores, state } = fresh();
  getVisitor(stores, VISITOR, 0);
  const result = createOffering({
    state,
    world,
    stores,
    visitorId: VISITOR,
    text: "a blue ribbon",
    now: 0,
    rng: rngFrom(11),
  });
  result.offering.state = "noticed";
  state.wants = [
    {
      text: "I want a blue ribbon.",
      about: "ribbon",
      keywords: ["ribbon"],
      at: 0,
      fulfilledAt: 0,
    },
  ];
  const applied = applyVerdict(state, stores, result.offering.id, {
    verdict: "kept",
    line: "It is exactly what I asked for.",
  }, 1000);
  assert.ok(applied.wantFulfilled);
  assert.equal(state.wants.length, 0);
  assert.equal(state.wantHistory.at(-1).fulfilled, true);
});

test("a let-go verdict never raises standing", () => {
  const { stores, state } = fresh();
  getVisitor(stores, VISITOR, 0);
  const result = createOffering({
    state,
    world,
    stores,
    visitorId: VISITOR,
    text: "a loud noise in a box",
    now: 0,
    rng: rngFrom(8),
  });
  result.offering.state = "noticed";
  applyVerdict(state, stores, result.offering.id, {
    verdict: "let_go",
    line: "Not for me.",
  }, 1000);
  assert.equal(result.offering.state, "let_go");
  assert.equal(result.offering.verdict, "Not for me.");
  assert.equal(stores.visitors[VISITOR].kept, 0);
  assert.equal(tierOf(stores.visitors[VISITOR].kept).key, "new");
});

test("world markers show kept crystals and the visitor's own waiting offer", () => {
  const { stores, state } = fresh();
  getVisitor(stores, VISITOR, 0);
  const result = createOffering({
    state,
    world,
    stores,
    visitorId: VISITOR,
    text: "a ribbon",
    now: 0,
    rng: rngFrom(4),
  });
  result.offering.state = "noticed";
  applyVerdict(state, stores, result.offering.id, { verdict: "kept", line: "kept" }, 1);
  const second = createOffering({
    state,
    world,
    stores,
    visitorId: VISITOR,
    text: "a second thing",
    now: 20000,
    rng: rngFrom(12),
  });
  const markers = worldMarkers(stores, VISITOR);
  assert.equal(markers.length, 2);
  assert.ok(markers.some((item) => item.state === "kept" && item.mine));
  assert.ok(markers.some((item) => item.state === "waiting" && item.mine));
  const other = worldMarkers(stores, "v-someoneelse-01");
  assert.equal(other.length, 1, "a visitor should only see public kept markers");
});

test("hydrate drops malformed offerings and visitors instead of crashing", () => {
  const stores = hydrateStores(
    {
      offerings: [
        { id: "nope", state: "waiting", x: 0, z: 0, from: "bad" },
        { id: "o-abc12-def34", kind: "word", text: "ok", from: VISITOR, x: 1, z: 2, at: 3, state: "kept" },
      ],
    },
    { visitors: { [VISITOR]: { kept: 2, offeredToday: 1, day: "x" }, bad: {} } },
  );
  assert.equal(stores.offerings.length, 1);
  assert.equal(stores.offerings[0].text, "ok");
  assert.ok(stores.visitors[VISITOR]);
  assert.equal(stores.visitors.bad, undefined);
});

test("fake verdicts are deterministic and only return the two states", () => {
  const offering = { id: "o-abc12-def34", text: "a small shell" };
  const a = fakeVerdict(offering, 0);
  const b = fakeVerdict(offering, 0);
  assert.deepEqual(a, b);
  assert.ok(["kept", "let_go"].includes(a.verdict));
  assert.ok(a.line.length > 0);
});

test("the judge clamps model output and falls back when the model is off", async () => {
  const offering = { id: "o-abc12-def34", text: "hello" };
  const state = createState(0);
  const fake = fakeVerdict(offering, 0);
  const local = await judgeOffering({ offering, state, standing: { kept: 0, tier: { name: "a new face" } }, brain: { mode: "fake" } });
  assert.deepEqual(local, fake);

  const weird = await judgeOffering({
    offering,
    state,
    standing: { kept: 0, tier: { name: "a new face" } },
    brain: {
      mode: "ollama",
      judge: async () => ({ verdict: "banana", line: "" }),
    },
  });
  assert.ok(["kept", "let_go"].includes(weird.verdict));

  assert.deepEqual(parseVerdict('{"verdict":"kept","line":"mine"}'), {
    verdict: "kept",
    line: "mine",
  });
  assert.equal(parseVerdict("not json"), null);
  assert.equal(parseVerdict('{"verdict":"banana"}'), null);
});

test("canOffer reports the next remaining slot", () => {
  const { stores } = fresh();
  getVisitor(stores, VISITOR, 0);
  const first = canOffer(stores, VISITOR, 0);
  assert.equal(first.ok, true);
  assert.equal(first.remaining, 3);
  stores.visitors[VISITOR].offeredToday = 3;
  const blocked = canOffer(stores, VISITOR, 10000);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.remaining, 0);
});
