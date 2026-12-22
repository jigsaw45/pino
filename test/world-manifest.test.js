import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  FALLBACK_NAMES,
  WorldError,
  describeProps,
  offeringSpot,
  placesOf,
  spawnPoint,
  tagsOf,
  targetFor,
  validateWorld,
} from "../src/world-manifest.js";
import { isWalkable } from "../src/physics.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const fixture = JSON.parse(
  readFileSync(join(here, "fixtures", "world-basic.json"), "utf8"),
);
const shipped = JSON.parse(
  readFileSync(join(root, "world", "world.json"), "utf8"),
);

function problemsOf(raw) {
  try {
    validateWorld(raw);
  } catch (error) {
    assert.ok(error instanceof WorldError, error.message);
    return error.problems;
  }
  assert.fail("expected validation to fail");
}

test("the shipped template validates", () => {
  const world = validateWorld(shipped);
  assert.ok(world.areas.length >= 5);
  assert.ok(world.props.length >= 6);
  assert.deepEqual(spawnPoint(world), { x: shipped.spawn.x, z: shipped.spawn.z });
  assert.equal(isWalkable(world, world.spawn.x, world.spawn.z, 0.2, 0), true);
  for (const tag of [
    "path",
    "tree",
    "rock",
    "fence",
    "window",
    "bench",
    "puddle",
    "internet-cafe",
    "restaurant",
    "post-office",
  ]) {
    assert.ok(tagsOf(world).has(tag), `missing action tag ${tag}`);
  }
});

test("every GLB-backed prop keeps a class-matching fallback", () => {
  const world = validateWorld(shipped);
  for (const prop of world.props) {
    if (prop.model) assert.notEqual(prop.fallback, "generic", `${prop.id} still uses generic`);
  }
  for (const name of ["shop", "tower", "street-prop", "internet-cafe", "restaurant"]) {
    assert.ok(FALLBACK_NAMES.includes(name), `missing fallback name ${name}`);
  }
  for (const [index, name] of ["shop", "tower", "street-prop"].entries()) {
    const clone = structuredClone(fixture);
    clone.props[0].id = `probe-${index}`;
    clone.props[0].fallback = name;
    assert.equal(validateWorld(clone).props[0].fallback, name);
  }
});

test("the test fixture validates and shorthands are normalized", () => {
  const world = validateWorld(fixture);
  assert.equal(world.name, "test room");
  assert.equal(world.places.length, 2);
  assert.deepEqual(placesOf(world).sort(), ["bench", "rock"]);
  assert.equal(world.props[0].interact.radius, 1.1);
  assert.equal(world.props[1].collider.kind, "none");
  assert.equal(world.props[0].tags.length, 2);
});

test("targetFor picks the nearest prop with a shared tag", () => {
  const world = validateWorld(fixture);
  const nearB = targetFor(world, "bench", { x: -1.9, z: 0 });
  assert.equal(nearB.id, "bench-b");
  assert.equal(nearB.kind, "tag");
  assert.ok(nearB.gap >= 0.4);

  const nearA = targetFor(world, "bench", { x: 1.9, z: 0 });
  assert.equal(nearA.id, "bench-a");
  // The collider adds its radius to the stopping distance.
  assert.ok(nearA.gap > nearB.gap);
});

test("pseudo targets resolve from the body", () => {
  const world = validateWorld(fixture);
  const here = targetFor(world, "here", { x: 1, z: 2 });
  assert.deepEqual({ x: here.x, z: here.z, gap: here.gap }, { x: 1, z: 2, gap: 0 });
  assert.equal(targetFor(world, "sky", { x: 1, z: 2 }).air, true);
  const ground = targetFor(world, "ground", { x: 1, z: 2 });
  assert.equal(ground.kind, "point");
});

test("unknown tags return null", () => {
  const world = validateWorld(fixture);
  assert.equal(targetFor(world, "moon", { x: 0, z: 0 }), null);
});

test("describeProps is the render contract", () => {
  const world = validateWorld(fixture);
  const described = describeProps(world);
  assert.equal(described.length, world.props.length);
  assert.deepEqual(described[0].at, { x: 2, z: 0 });
  assert.equal(described[0].fallback, "bench");
  assert.equal(described[0].model, null);
});

test("validation rejects structural mistakes", () => {
  const cases = [
    ["duplicate prop id", (raw) => (raw.props[1].id = raw.props[0].id)],
    ["prop outside every area", (raw) => (raw.props[0].at = { x: 30, z: 0 })],
    ["too close to the area edge", (raw) => (raw.props[0].at = { x: 5.95, z: 0 })],
    ["unknown fallback", (raw) => (raw.props[0].fallback = "castle")],
    ["missing tags", (raw) => (raw.props[0].tags = [])],
    ["unknown affordance", (raw) => (raw.props[0].interact.affordances = ["use"])],
    ["bad model path", (raw) => (raw.props[0].model = "../escape.glb")],
    ["spawn inside a collider", (raw) => (raw.spawn = { x: 2, z: 0 })],
    ["place with no tag", (raw) => raw.places.push("moon")],
    [
      "concave area",
      (raw) => {
        raw.areas[0].walk = [
          [-6, -6],
          [6, -6],
          [0, 0],
          [6, 6],
          [-6, 6],
        ];
      },
    ],
    [
      "duplicate area id",
      (raw) => raw.areas.push({ ...raw.areas[0] }),
    ],
  ];

  for (const [name, mutate] of cases) {
    const raw = structuredClone(fixture);
    mutate(raw);
    const problems = problemsOf(raw);
    assert.ok(problems.length > 0, `${name} was accepted`);
  }
});

test("a counter-clockwise requirement is normalized, not rejected", () => {
  const raw = structuredClone(fixture);
  raw.areas[0].walk.reverse();
  const world = validateWorld(raw);
  assert.ok(world.areas[0].walk.length === 4);
});

test("v2 manifests support levels, animated props and portals", async () => {
  const { stepPortals } = await import("../src/movement.js");
  const raw = structuredClone(fixture);
  raw.areas.push({
    id: "deck",
    ground: "deck",
    height: 6,
    level: 1,
    walk: [[-1, -1], [1, -1], [1, 1], [-1, 1]],
  });
  raw.portals = [
    { id: "stairs-up", at: { x: 0, z: 0 }, r: 1, level: 0, to: { x: 0, z: 0, level: 1 } },
    { id: "stairs-down", at: { x: 0.5, z: 0 }, r: 0.5, level: 1, to: { x: 0, z: 2, level: 0 } },
  ];
  raw.props.push({
    id: "deck-bench",
    fallback: "bench",
    at: { x: 0.5, z: 0.5 },
    level: 1,
    anim: "",
    collider: { kind: "none" },
    tags: ["bench"],
  });
  const world = validateWorld(raw);
  assert.equal(world.version, 2);
  assert.equal(world.portals.length, 2);
  assert.equal(world.props.find((prop) => prop.id === "deck-bench").level, 1);
  assert.equal(world.areas.find((area) => area.id === "deck").level, 1);

  // A prop on a level with no area at its spot is rejected.
  const outside = structuredClone(raw);
  outside.props[outside.props.length - 1].at = { x: 4, z: 0 };
  assert.ok(problemsOf(outside).length > 0, "prop outside its level was accepted");

  // A portal that leads nowhere is rejected.
  const broken = structuredClone(raw);
  broken.portals[0].to = { x: 9, z: 9, level: 1 };
  assert.ok(problemsOf(broken).length > 0, "broken portal was accepted");

  // targetFor ignores props on other levels.
  assert.equal(targetFor(world, "bench", { x: 0, z: 0, level: 1 })?.id, "deck-bench");
  assert.notEqual(targetFor(world, "bench", { x: 0, z: 0, level: 0 })?.id, "deck-bench");

  // Portals move the body between levels and cool down.
  const state = {
    body: { x: 0, z: 0, level: 0, speed: 1, stuck: 0 },
    goal: { x: 1, z: 1 },
    phase: "moving",
  };
  const portal = stepPortals(state, world, 1000);
  assert.equal(portal.id, "stairs-up");
  assert.equal(state.body.level, 1);
  assert.equal(state.goal, null);
  assert.equal(stepPortals(state, world, 1500), null, "cooldown should block an instant re-entry");
});

test("offeringSpot stays walkable, far enough and clear of taken spots", () => {
  const world = validateWorld(shipped);
  const from = { x: 0.2, z: 0.8 };
  let seed = 7;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const taken = [{ x: 5, z: 5 }];
  for (let i = 0; i < 30; i += 1) {
    const spot = offeringSpot(world, from, rng, taken);
    assert.ok(spot, "no spot found");
    assert.ok(isWalkable(world, spot.x, spot.z, 0.2), "spot is not walkable");
    const far = Math.hypot(spot.x - from.x, spot.z - from.z);
    assert.ok(far >= 8, `spot only ${far.toFixed(2)}m away`);
    const clash = Math.hypot(spot.x - 5, spot.z - 5) < 1.5;
    assert.equal(clash, false, "spot overlaps a taken one");
  }
});
