import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  areaAt,
  clampToWorld,
  distanceToPolygonEdge,
  isConvex,
  isWalkable,
  pointInPolygon,
  polygonSignedArea,
  resolveMove,
} from "../src/physics.js";
import { validateWorld } from "../src/world-manifest.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const shipped = validateWorld(
  JSON.parse(readFileSync(join(root, "world", "world.json"), "utf8")),
);

const square = [
  [-5, -5],
  [5, -5],
  [5, 5],
  [-5, 5],
];

test("pointInPolygon and areaAt agree", () => {
  assert.equal(pointInPolygon(square, 0, 0), true);
  assert.equal(pointInPolygon(square, 4.9, -4.9), true);
  assert.equal(pointInPolygon(square, 5.1, 0), false);
  assert.equal(pointInPolygon(square, 0, -6), false);
  assert.equal(areaAt({ areas: [{ id: "a", walk: square }] }, 0, 0).id, "a");
  assert.equal(areaAt({ areas: [{ id: "a", walk: square }] }, 9, 9), null);
});

test("convexity and winding", () => {
  assert.equal(isConvex(square), true);
  assert.ok(polygonSignedArea(square) > 0, "fixture winding is counter-clockwise");
  const concave = [
    [-5, -5],
    [5, -5],
    [0, 0],
    [5, 5],
    [-5, 5],
  ];
  assert.equal(isConvex(concave), false);
});

test("edge distance is measured to the nearest segment", () => {
  assert.ok(Math.abs(distanceToPolygonEdge(square, 0, 0) - 5) < 1e-6);
  assert.ok(Math.abs(distanceToPolygonEdge(square, 4.5, 0) - 0.5) < 1e-6);
  assert.ok(Math.abs(distanceToPolygonEdge(square, -5, 5) - 0) < 1e-6);
});

test("a prop collider blocks its own radius plus the body radius", () => {
  const world = {
    areas: [{ id: "a", walk: square }],
    props: [
      {
        id: "rock",
        at: { x: 1, z: 0 },
        collider: { kind: "circle", r: 0.4 },
        tags: ["rock"],
      },
    ],
  };
  assert.equal(isWalkable(world, 0, 0, 0.2), true);
  assert.equal(isWalkable(world, 0.45, 0, 0.2), false);
  assert.equal(isWalkable(world, 1.7, 0, 0.2), true);
});

test("resolveMove slides along a free axis instead of sticking", () => {
  const world = {
    areas: [{ id: "a", walk: square }],
    props: [
      {
        id: "rock",
        at: { x: 1, z: 0 },
        collider: { kind: "circle", r: 0.3 },
        tags: ["rock"],
      },
    ],
  };
  const diagonal = resolveMove(world, 0, 0, 1, 0.1, 0.2);
  assert.equal(diagonal.blocked, true);
  assert.ok(diagonal.z > 0, "expected to slide along z");
  assert.equal(diagonal.x, 0, "x should stay blocked");

  const free = resolveMove(world, 0, 0, 0.2, 0.2, 0.2);
  assert.equal(free.blocked, false);
  assert.equal(free.x, 0.2);
  assert.equal(free.z, 0.2);
});

test("clampToWorld pulls an outside point back in", () => {
  const world = { areas: [{ id: "a", walk: square }], spawn: { x: 0, z: 0 } };
  const clamped = clampToWorld(world, 20, 0);
  assert.equal(clamped.clamped, true);
  assert.ok(pointInPolygon(square, clamped.x, clamped.z), "still outside");
});

test("levels keep areas and colliders separate", () => {
  const world = {
    areas: [
      { id: "ground", walk: square, level: 0, height: 0 },
      { id: "deck", walk: [[-3, -3], [3, -3], [3, 3], [-3, 3]], level: 1, height: 6 },
    ],
    props: [
      { id: "ground-rock", at: { x: 0, z: 0 }, collider: { kind: "circle", r: 1 }, level: 0 },
      { id: "deck-post", at: { x: 2, z: 0 }, collider: { kind: "circle", r: 0.4 }, level: 1 },
    ],
  };
  assert.equal(areaAt(world, 0, 0, 0).id, "ground");
  assert.equal(areaAt(world, 0, 0, 1).id, "deck");
  assert.equal(isWalkable(world, 0, 0, 0.2, 0), false, "ground rock blocks");
  assert.equal(isWalkable(world, 0, 0, 0.2, 1), true, "deck ignores ground rock");
  assert.equal(isWalkable(world, 2, 0, 0.2, 1), false, "deck post blocks");
  assert.equal(isWalkable(world, 2, 0, 0.2, 0), true, "ground ignores deck post");
  const moved = resolveMove(world, 0, -1, 0, 1, 0.2, 1);
  assert.equal(moved.z, 1);
  assert.equal(moved.blocked, false);
  // A deck point outside the deck polygon is not walkable at level 1.
  assert.equal(isWalkable(world, 3.1, 0, 0.2, 1), false);
});

test("500 random moves never leave the template area", () => {
  let seed = 1234567;
  const rng = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  let x = 0.2;
  let z = 0.8;
  const radius = 0.22;
  for (let i = 0; i < 500; i += 1) {
    const angle = rng() * Math.PI * 2;
    const step = 0.1 + rng() * 1.2;
    const moved = resolveMove(
      shipped,
      x,
      z,
      x + Math.cos(angle) * step,
      z + Math.sin(angle) * step,
      radius,
    );
    x = moved.x;
    z = moved.z;
    assert.ok(areaAt(shipped, x, z), `left the world at step ${i} (${x}, ${z})`);
    assert.equal(isWalkable(shipped, x, z, radius), true);
  }
});
