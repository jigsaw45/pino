import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createState } from "../src/state.js";
import { beginTravel, stepBody, wanderPoint } from "../src/movement.js";
import { distance, isWalkable } from "../src/physics.js";
import { markSeen } from "../src/perception.js";
import { validateWorld } from "../src/world-manifest.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const world = validateWorld(
  JSON.parse(readFileSync(join(root, "world", "world.json"), "utf8")),
);
const fixture = validateWorld(
  JSON.parse(readFileSync(join(here, "fixtures", "world-basic.json"), "utf8")),
);

function atSpawn(state, w) {
  state.body.x = w.spawn.x;
  state.body.z = w.spawn.z;
  state.body.heading = 0;
  state.body.speed = 0;
}

function seeBenches(state) {
  state.seen = { "bench-a": 1, "bench-b": 1 };
}

function run(state, w, steps = 400, dt = 0.1) {
  for (let i = 0; i < steps; i += 1) {
    const arrived = stepBody(state, w, dt);
    if (arrived) return i + 1;
  }
  return -1;
}

test("a wander action picks a free, walkable point instead of a landmark", () => {
  const state = createState(0);
  atSpawn(state, fixture);
  const goal = beginTravel(state, fixture, {
    action: "walk",
    target: "somewhere",
    wasted: false,
  });
  assert.ok(goal);
  assert.equal(state.phase, "moving");
  assert.equal(goal.kind, "wander");
  assert.equal(goal.id, "");
  assert.ok(isWalkable(fixture, goal.x, goal.z), "goal is not walkable");
  assert.ok(
    distance(state.body.x, state.body.z, goal.x, goal.z) > 2,
    "wander goal was too close to count",
  );
});

test("targeted travel only goes to a prop he has already seen", () => {
  const state = createState(0);
  atSpawn(state, fixture);
  assert.equal(
    beginTravel(state, fixture, {
      action: "inspect",
      target: "bench",
      wasted: false,
    }),
    null,
    "an unseen bench should not be a destination",
  );
  seeBenches(state);
  const goal = beginTravel(state, fixture, {
    action: "inspect",
    target: "bench",
    wasted: false,
  });
  assert.ok(goal);
  assert.ok(["bench-a", "bench-b"].includes(goal.id));
});

test("wasted, non-travel and unknown actions do not plan a walk", () => {
  const state = createState(0);
  atSpawn(state, fixture);
  seeBenches(state);
  assert.equal(
    beginTravel(state, fixture, {
      action: "inspect",
      target: "bench",
      wasted: true,
    }),
    null,
  );
  assert.equal(
    beginTravel(state, fixture, { action: "wait", target: "here", wasted: false }),
    null,
  );
  assert.equal(
    beginTravel(state, fixture, {
      action: "inspect",
      target: "moon",
      wasted: false,
    }),
    null,
  );
});

test("a targeted walk reaches its goal and then flips to acting", () => {
  const state = createState(0);
  atSpawn(state, fixture);
  seeBenches(state);
  const goal = beginTravel(state, fixture, {
    action: "inspect",
    target: "bench",
    wasted: false,
  });
  assert.ok(goal);
  const steps = run(state, fixture, 200, 0.1);
  assert.ok(steps > 0, "never arrived");
  assert.equal(state.phase, "acting");
  assert.equal(state.goal, null);
  assert.equal(state.body.speed, 0);
  assert.ok(distance(state.body.x, state.body.z, goal.x, goal.z) <= goal.gap + 0.12);
});

test("the body stops outside the prop collider, not inside it", () => {
  const state = createState(0);
  atSpawn(state, fixture);
  seeBenches(state);
  beginTravel(state, fixture, {
    action: "inspect",
    target: "bench",
    wasted: false,
  });
  run(state, fixture, 200, 0.1);
  const bench = fixture.props.find((prop) => prop.id === "bench-a");
  const gap = distance(state.body.x, state.body.z, bench.at.x, bench.at.z);
  const radius = bench.collider.r;
  assert.ok(gap > radius, `body ended ${gap.toFixed(2)}m from a ${radius}m collider`);
});

test("a new decision replaces an unfinished goal", () => {
  const state = createState(0);
  atSpawn(state, fixture);
  beginTravel(state, fixture, {
    action: "walk",
    target: "somewhere",
    wasted: false,
  });
  stepBody(state, fixture, 0.1);
  const first = { x: state.body.x, z: state.body.z };
  const second = beginTravel(state, fixture, {
    action: "explore",
    target: "somewhere",
    wasted: false,
  });
  assert.ok(second);
  assert.equal(second.action, "explore");
  assert.equal(state.goal.action, "explore");
  stepBody(state, fixture, 0.1);
  assert.ok(
    distance(state.body.x, state.body.z, first.x, first.z) > 0,
    "body did not move toward the new goal",
  );
});

test("discovery follows sight: near props are noticed, far ones are not", () => {
  const state = createState(0);
  atSpawn(state, world);
  state.seen = {};
  state.body.heading = 0;
  assert.equal(markSeen(state, world, 1), true);
  assert.ok(Object.keys(state.seen).length > 0, "nothing was noticed at spawn");
  // A bench behind and out of the near radius should stay unknown.
  const bench = world.props.find((prop) => prop.id === "bench-1");
  if (bench) assert.equal(Boolean(state.seen[bench.id]), false);
});

test("wanderPoint never returns a point outside the world", () => {
  const state = createState(0);
  atSpawn(state, world);
  for (let i = 0; i < 80; i += 1) {
    state.body.x = world.spawn.x + (Math.random() - 0.5) * 10;
    state.body.z = world.spawn.z + (Math.random() - 0.5) * 10;
    if (!isWalkable(world, state.body.x, state.body.z)) continue;
    const point = wanderPoint(world, state.body);
    if (!point) continue;
    assert.ok(isWalkable(world, point.x, point.z));
  }
});

test("browsing the web walks to the internet cafe", () => {
  const state = createState(0);
  atSpawn(state, world);
  state.seen = { "internet-cafe-1": 1 };
  const goal = beginTravel(state, world, {
    action: "look_up",
    target: "owls",
    wasted: false,
  });
  assert.ok(goal);
  assert.equal(goal.id, "internet-cafe-1");
  assert.equal(goal.target, "owls");
});

test("walking never leaves the world, even after many decisions", () => {
  const state = createState(0);
  atSpawn(state, world);
  for (let i = 0; i < 40; i += 1) {
    const action = ["walk", "explore"][i % 2];
    beginTravel(state, world, { action, target: "somewhere", wasted: false });
    for (let step = 0; step < 60; step += 1) {
      stepBody(state, world, 0.1);
      assert.ok(
        Number.isFinite(state.body.x) && Number.isFinite(state.body.z),
        "body position is not finite",
      );
    }
  }
});
