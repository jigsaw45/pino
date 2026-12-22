import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { WorldError, validateWorld } from "../src/world-manifest.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const shipped = JSON.parse(
  readFileSync(join(root, "world", "world.json"), "utf8"),
);

function clone() {
  return JSON.parse(JSON.stringify(shipped));
}

function problemsOf(raw) {
  try {
    validateWorld(raw);
  } catch (error) {
    assert.ok(error instanceof WorldError, error.message);
    return error.problems;
  }
  assert.fail("expected validation to fail");
}

test("an editor-shaped new prop validates", () => {
  const raw = clone();
  raw.props.push({
    id: "bench-2",
    model: null,
    fallback: "bench",
    at: { x: 2.5, z: 3.5 },
    rotY: Math.PI / 12,
    scale: 1.1,
    collider: { kind: "circle", r: 0.45 },
    interact: { radius: 1.2, affordances: ["inspect", "sit"] },
    tags: ["bench", "rest"],
    label: "bench",
  });
  const world = validateWorld(raw);
  assert.equal(world.props.length, shipped.props.length + 1);
  assert.equal(world.props.at(-1).id, "bench-2");
});

test("moving a prop and changing its affordances validates", () => {
  const raw = clone();
  raw.props[0].at = { x: 1.25, z: -2.5 };
  raw.props[0].interact.affordances = ["inspect", "look"];
  raw.props[0].collider = { kind: "none" };
  const world = validateWorld(raw);
  assert.deepEqual(world.props[0].at, { x: 1.25, z: -2.5 });
  assert.equal(world.props[0].collider.kind, "none");
});

test("the editor cannot save a dead affordance or a prop without tags", () => {
  const raw = clone();
  raw.props[0].interact.affordances = ["use"];
  assert.ok(problemsOf(raw).some((problem) => /affordance/.test(problem)));

  const second = clone();
  second.props[0].tags = [];
  assert.ok(problemsOf(second).some((problem) => /tag/.test(problem)));
});

test("a prop cannot be dragged outside the area or onto the spawn", () => {
  const outside = clone();
  outside.props[0].at = { x: 220, z: 0 };
  assert.ok(problemsOf(outside).some((problem) => /outside/.test(problem)));

  const onSpawn = clone();
  onSpawn.props[0].at = { ...onSpawn.spawn };
  onSpawn.props[0].collider = { kind: "circle", r: 0.5 };
  assert.ok(problemsOf(onSpawn).some((problem) => /spawn/.test(problem)));
});

test("a payload with derived top-level tags still validates", () => {
  const raw = clone();
  raw.tags = ["ignored"];
  const world = validateWorld(raw);
  assert.ok(world.tags.includes("bench"));
  assert.equal(world.tags.includes("ignored"), false);
});
