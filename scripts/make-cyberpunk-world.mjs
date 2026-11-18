// One-off layout generator for the 96 × 96 m cyberpunk district. The output is
// ordinary world/world.json: edit it afterward with ?edit=1 if needed.
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const worldPath = join(root, "world", "world.json");

const areas = [
  {
    id: "district",
    ground: "asphalt",
    walk: [[-48, -48], [48, -48], [48, 48], [-48, 48]],
    height: 0,
  },
  {
    id: "nw-block",
    ground: "concrete",
    walk: [[-46, -46], [-9, -46], [-9, -9], [-46, -9]],
    height: 0.015,
  },
  {
    id: "ne-block",
    ground: "concrete",
    walk: [[9, -46], [46, -46], [46, -9], [9, -9]],
    height: 0.015,
  },
  {
    id: "sw-block",
    ground: "concrete",
    walk: [[-46, 9], [-9, 9], [-9, 46], [-46, 46]],
    height: 0.015,
  },
  {
    id: "se-block",
    ground: "concrete",
    walk: [[9, 9], [46, 9], [46, 46], [9, 46]],
    height: 0.015,
  },
];

const props = [];
let seq = 0;
function prop(data) {
  seq += 1;
  props.push({
    id: data.id || `p-${String(seq).padStart(3, "0")}`,
    model: data.model || null,
    modelNode: data.modelNode || null,
    normalize: data.model ? true : undefined,
    fallback: data.fallback || "generic",
    at: { x: data.x, z: data.z },
    rotY: data.rotY || 0,
    scale: data.scale || 1,
    offsetY: 0,
    collider: data.collider || { kind: "none" },
    interact: {
      radius: data.radius || 1.4,
      affordances: data.affordances || ["inspect", "look"],
    },
    tags: data.tags,
    label: data.label ?? "",
    ...(data.harvest ? { harvest: data.harvest } : {}),
  });
}

const shops = [1, 2, 3, 4, 5];
const shop = (n) =>
  `cyberpunk/buildings/shops/shop-${shops[(n - 1) % shops.length]}.glb`;

// Hero anchors.
prop({
  id: "internet-cafe-1",
  model: "cyberpunk/buildings/hero/metro-cafe.glb",
  fallback: "generic",
  x: -16,
  z: -12,
  rotY: 0,
  collider: { kind: "circle", r: 6.2 },
  radius: 8,
  tags: ["internet-cafe", "cafe", "building"],
  label: "internet cafe",
});
prop({
  id: "restaurant-1",
  model: "cyberpunk/buildings/hero/chinese-market.glb",
  fallback: "generic",
  x: 28,
  z: 29,
  rotY: 0,
  collider: { kind: "circle", r: 6 },
  radius: 15,
  tags: ["restaurant", "market", "building"],
  label: "night market",
});

// Shops along the main avenue and the cross street.
const shopRows = [
  // west side of the main avenue, facing east
  { x: -13, z: -32, rotY: Math.PI / 2, r: 3.1 },
  { x: -13, z: -44, rotY: Math.PI / 2, r: 3.1 },
  { x: -13, z: 22, rotY: Math.PI / 2, r: 3.1 },
  { x: -13, z: 38, rotY: Math.PI / 2, r: 3.1 },
  // east side, facing west
  { x: 13, z: -32, rotY: -Math.PI / 2, r: 3.1 },
  { x: 13, z: -44, rotY: -Math.PI / 2, r: 3.1 },
  { x: 13, z: 22, rotY: -Math.PI / 2, r: 3.1 },
  { x: 13, z: 38, rotY: -Math.PI / 2, r: 3.1 },
  // infill storefronts on the avenue
  { x: -13, z: 8, rotY: Math.PI / 2, r: 3.1 },
  { x: 13, z: 8, rotY: -Math.PI / 2, r: 3.1 },
  // north side of the cross street, facing south
  { x: -25, z: -13, rotY: 0, r: 3.2 },
  { x: -37, z: -13, rotY: 0, r: 3.2 },
  { x: 13, z: -13, rotY: 0, r: 3.2 },
  { x: 25, z: -13, rotY: 0, r: 3.2 },
  { x: 37, z: -13, rotY: 0, r: 3.2 },
  // south side, facing north
  { x: -25, z: 13, rotY: Math.PI, r: 3.2 },
  { x: -37, z: 13, rotY: Math.PI, r: 3.2 },
];
shopRows.forEach((row, index) => {
  prop({
    id: `shop-${String(index + 1).padStart(2, "0")}`,
    model: shop(index + 1),
    fallback: "generic",
    x: row.x,
    z: row.z,
    rotY: row.rotY,
    collider: { kind: "circle", r: 4.2 },
    radius: 4,
    tags: ["shop", "building", "neon"],
  });
});

// Four long apartment slabs make the block walls and the skyline.
const towers = [
  { x: -31, z: -34, rotY: 0 },
  { x: 31, z: -34, rotY: 0 },
  { x: -31, z: 34, rotY: Math.PI },
];
towers.forEach((row, index) => {
  prop({
    id: `tower-${index + 1}`,
    model: "cyberpunk/buildings/tower/high-rise-1.glb",
    fallback: "generic",
    x: row.x,
    z: row.z,
    rotY: row.rotY,
    collider: { kind: "circle", r: 12 },
    radius: 12,
    tags: ["tower", "building"],
  });
});

// Street furniture built from the supplied object scene, split by node. The
// source scene is authored at roughly 2-4x life size, so every node gets its
// own scale factor measured against its real-world counterpart.
const street = [
  // id, node, x, z, rotY, scale, collider r, interact radius
  ["vending", "Object_2", -9.5, -5.5, -Math.PI / 2, 0.24, 0.55, 1.5],
  ["bench-street", "Object_3", -19, 8, 0.15, 0.3, 0.9, 1.6],
  ["car-door", "Object_4", -34, -17, 2.1, 0.34, 0.5, 1.2],
  ["metal-arch", "Object_5", -10, 14, 0.2, 0.58, 1.1, 2.2],
  ["vestibule-table", "Object_6", 18, 14, 0.3, 0.35, 0.8, 1.6],
  ["dumpster", "Object_7", -28, -20, -0.35, 0.16, 1.1, 1.8],
  ["barrier", "Object_8", 9, -8.5, 0.15, 0.24, 1.2, 1.6],
  ["barrel", "Object_9", -22, -23, 0, 0.2, 0.45, 1.2],
  ["cone", "Object_10", 7, -9.5, 0, 0.23, 0.3, 1],
  ["awning", "Object_11", -19, 22, 0.3, 0.75, 1.4, 2.2],
  ["street-sign", "Object_16", -12, 18, 0.4, 0.4, 0.6, 1.6],
  ["cinder-blocks", "Object_15", -24, -30, 0.2, 1, 0.7, 1.2],
  ["fire-ladder", "Object_13", -40, -20, 0, 0.36, 0.5, 1.6],
];
for (const [id, modelNode, x, z, rotY, scale, r, radius] of street) {
  prop({
    id: `street-${id}`,
    model: "cyberpunk/props/street-objects.glb",
    modelNode,
    fallback: "generic",
    x,
    z,
    rotY,
    scale,
    collider: { kind: "circle", r },
    radius,
    tags: ["prop", "street"],
  });
}

// Chain-link runs in the two far corners, leaving the avenue open.
prop({
  id: "fence-north",
  model: "cyberpunk/props/street-objects.glb",
  modelNode: "Object_12",
  fallback: "fence",
  x: -34,
  z: -45,
  rotY: Math.PI / 2,
  scale: 0.3,
  collider: { kind: "none" },
  radius: 1,
  tags: ["fence", "boundary"],
});
prop({
  id: "fence-south",
  model: "cyberpunk/props/street-objects.glb",
  modelNode: "Object_14",
  fallback: "fence",
  x: 34,
  z: 45,
  rotY: Math.PI / 2,
  scale: 0.3,
  collider: { kind: "none" },
  radius: 1,
  tags: ["fence", "boundary"],
});

// A real metal bench near the cafe.
prop({
  id: "bench-plaza",
  model: "cyberpunk/props/bench.glb",
  fallback: "bench",
  x: -8,
  z: 6,
  rotY: Math.PI / 2,
  collider: { kind: "circle", r: 1.5 },
  radius: 2,
  tags: ["bench", "rest"],
  label: "bench",
});

// Pocket plazas in the four block interiors. These break up the empty lots
// with the same furniture that made the old yard feel lived in.
const plazas = [
  [-24, -22, -0.5],
  [24, 20, 0.6],
  [-24, 24, 0.3],
  [12, 28, -0.4],
];
for (const [index, [x, z, rotY]] of plazas.entries()) {
  prop({
    id: `plaza-bench-${index + 1}`,
    fallback: "bench",
    x,
    z,
    rotY,
    collider: { kind: "circle", r: 0.9 },
    radius: 1.6,
    tags: ["bench", "rest"],
    label: "bench",
  });
  prop({
    id: `plaza-tree-${index + 1}`,
    fallback: "tree",
    x: x + 2,
    z: z + 2,
    collider: { kind: "circle", r: 0.4 },
    radius: 1.5,
    tags: ["tree", "planter"],
    label: "neon tree",
  });
  prop({
    id: `plaza-sign-${index + 1}`,
    fallback: "neon-sign",
    x: x - 2,
    z: z - 2,
    rotY,
    collider: { kind: "none" },
    radius: 1.4,
    tags: ["neon", "sign", "decor"],
    affordances: ["look"],
  });
}

// A broken pipe keeps a drinkable puddle in the street.
prop({
  id: "puddle-1",
  fallback: "puddle",
  x: 6,
  z: 3,
  collider: { kind: "none" },
  radius: 1.2,
  tags: ["puddle", "water"],
  label: "puddle",
});

// Kept action targets: a hydroponic berry planter, low neon trees and rubble.
prop({
  id: "bush-1",
  fallback: "bush",
  x: 8,
  z: 6,
  collider: { kind: "circle", r: 0.5 },
  radius: 1.4,
  tags: ["berry-bush", "bush", "planter"],
  label: "berry planter",
  // @ts-ignore -- the generator writes the manifest shape directly.
  harvest: { stock: 6, maxStock: 6, regrowMs: 180000 },
});
prop({
  id: "tree-1",
  fallback: "tree",
  x: -6,
  z: 6,
  collider: { kind: "circle", r: 0.4 },
  radius: 1.5,
  tags: ["tree", "planter"],
  label: "neon tree",
});
prop({
  id: "tree-2",
  fallback: "tree",
  x: 12,
  z: -6,
  collider: { kind: "circle", r: 0.4 },
  radius: 1.5,
  tags: ["tree", "planter"],
  label: "neon tree",
});
prop({
  id: "rock-1",
  fallback: "rock",
  x: -5,
  z: -6,
  collider: { kind: "circle", r: 0.5 },
  radius: 1.2,
  tags: ["rock", "rubble"],
  label: "rubble",
});
prop({
  id: "rock-2",
  fallback: "rock",
  x: 6,
  z: -11,
  collider: { kind: "circle", r: 0.5 },
  radius: 1.2,
  tags: ["rock", "rubble"],
  label: "rubble",
});
prop({
  id: "window-1",
  fallback: "window",
  x: -7,
  z: 10,
  collider: { kind: "none" },
  radius: 1.5,
  tags: ["window", "display"],
  label: "lit window",
});
prop({
  id: "path-1",
  fallback: "sidewalk",
  x: 0,
  z: 12,
  collider: { kind: "none" },
  radius: 2,
  tags: ["path", "walkway"],
  label: "walkway",
});

// Dashed centre lines on both streets.
prop({
  id: "road-lines",
  fallback: "road-lines",
  x: 0,
  z: 0,
  collider: { kind: "none" },
  radius: 2,
  tags: ["street", "decor"],
  affordances: ["look"],
});

// Crosswalks at the four approaches to the intersection.
for (const [index, [x, z, rotY]] of [
  [0, -9, 0],
  [0, 9, 0],
  [-9, 0, Math.PI / 2],
  [9, 0, Math.PI / 2],
].entries()) {
  prop({
    id: `crosswalk-${index + 1}`,
    fallback: "crosswalk",
    x,
    z,
    rotY,
    collider: { kind: "none" },
    radius: 4,
    tags: ["street", "decor"],
    affordances: ["look"],
  });
}

// Procedural neon lamps along the avenue and the cross street.
for (const [index, [x, z]] of [
  [-8.5, -8.5],
  [8.5, -8.5],
  [-8.5, 8.5],
  [8.5, 8.5],
  [-8.5, -26],
  [8.5, -26],
  [-8.5, 26],
  [8.5, 26],
  [-8.5, -42],
  [8.5, -42],
  [-8.5, 42],
  [8.5, 42],
  [-26, -8.5],
  [-26, 8.5],
  [26, -8.5],
  [26, 8.5],
  // market corners
  [16, 17],
  [40, 17],
  [16, 43],
  [40, 43],
].entries()) {
  prop({
    id: `neon-lamp-${index + 1}`,
    fallback: index < 4 || index === 16 || index === 17 ? "neon-lamp" : "neon-lamp-dim",
    x,
    z,
    collider: { kind: "circle", r: 0.2 },
    radius: 1.4,
    tags: ["lamp", "neon"],
    affordances: ["look"],
  });
}

// Vertical neon blades on the street frontages.
const signRows = [
  [-10, -28, Math.PI / 2],
  [10, -36, -Math.PI / 2],
  [-10, 30, Math.PI / 2],
  [10, 30, -Math.PI / 2],
  [-30, -10, 0],
  [30, -10, 0],
  [-30, 10, Math.PI],
  [30, 10, Math.PI],
];
for (const [index, [x, z, rotY]] of signRows.entries()) {
  prop({
    id: `neon-sign-${index + 1}`,
    fallback: "neon-sign",
    x,
    z,
    rotY,
    collider: { kind: "none" },
    radius: 1.4,
    tags: ["neon", "sign", "decor"],
    affordances: ["look"],
  });
}

const world = {
  version: 1,
  name: "the neon district",
  spawn: { x: 0, z: 0 },
  areas,
  places: [
    "street",
    "internet-cafe",
    "restaurant",
    "market",
    "shop",
    "tower",
    "neon",
  ],
  props,
};

writeFileSync(worldPath, `${JSON.stringify(world, null, 2)}\n`);
console.log(`wrote ${props.length} props to ${worldPath}`);
