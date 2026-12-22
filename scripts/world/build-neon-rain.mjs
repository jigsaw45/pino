// Authored layout recipe for the "Neon Rain" district (world/world.json).
// Run: node scripts/world/build-neon-rain.mjs
// world/world.json stays the single runtime source; this script is the tidy
// authoring recipe so the 160 x 160 m district can be regenerated and audited.
import { writeFileSync, readFileSync } from "node:fs";
import { validateWorld, tagsOf, placesOf, offeringSpot } from "../../src/world-manifest.js";
import { isWalkable } from "../../src/physics.js";

const OUT = new URL("../../world/world.json", import.meta.url);

/* ------------------------------------------------------------------ areas */

const areas = [
  // Level 0 walkable ground (first = primary; other level-0 areas are bridges/quay).
  { id: "main", ground: "asphalt", height: 0, level: 0, walk: [[-80, -80], [80, -80], [80, 56], [-80, 56]] },
  { id: "quay", ground: "concrete", height: 0.02, level: 0, walk: [[-80, 66], [80, 66], [80, 80], [-80, 80]] },
  { id: "bridge-w", ground: "concrete", height: 0.03, level: 0, walk: [[-55, 56], [-47, 56], [-47, 66], [-55, 66]] },
  { id: "bridge-m", ground: "concrete", height: 0.03, level: 0, walk: [[-4, 56], [4, 56], [4, 66], [-4, 66]] },
  { id: "bridge-e", ground: "concrete", height: 0.03, level: 0, walk: [[44, 56], [52, 56], [52, 66], [44, 66]] },
  // Decorative ground patches (walkability comes from "main" above them).
  { id: "plaza-floor", ground: "plaza", height: 0.012, level: 0, walk: [[-25, -11], [17, -11], [17, 27], [-25, 27]] },
  { id: "plaza-mirror", ground: "water", height: 0.022, level: 0, walk: [[-19, -5], [11, -5], [11, 21], [-19, 21]] },
  { id: "lane-market", ground: "pavement", height: 0.014, level: 0, walk: [[-74, -2], [-25, -2], [-25, 12], [-74, 12]] },
  { id: "lane-electric", ground: "pavement", height: 0.014, level: 0, walk: [[-12, -54], [12, -54], [12, -11], [-12, -11]] },
  { id: "hollow-ground", ground: "stone", height: 0.014, level: 0, walk: [[-58, 20], [-34, 20], [-34, 44], [-58, 44]] },
  // Elevated tram deck (reached by stair portals).
  { id: "rail-deck", ground: "deck", height: 6.0, level: 1, walk: [[-56, -44], [24, -44], [24, -34], [-56, -34]] },
  // Water + far backdrop (unreachable levels).
  { id: "canal", ground: "water", height: -1.3, level: 2, walk: [[-80, 56], [80, 56], [80, 66], [-80, 66]] },
  { id: "backdrop", ground: "void", height: -0.2, level: 3, walk: [[-240, -240], [240, -240], [240, 240], [-240, 240]] },
];

const portals = [
  { id: "rail-west-up", at: { x: -50, z: -30 }, r: 1.35, level: 0, label: "stairs to the rail", to: { x: -50, z: -36.4, level: 1 } },
  { id: "rail-west-down", at: { x: -46.5, z: -38.6 }, r: 1.1, level: 1, label: "stairs down", to: { x: -46.5, z: -29.6, level: 0 } },
  { id: "rail-east-up", at: { x: 20, z: -30 }, r: 1.35, level: 0, label: "stairs to the rail", to: { x: 20, z: -36.4, level: 1 } },
  { id: "rail-east-down", at: { x: 16.5, z: -38.6 }, r: 1.1, level: 1, label: "stairs down", to: { x: 16.5, z: -29.6, level: 0 } },
];

/* ------------------------------------------------------------------ props */

const props = [];
const ids = new Set();

function add(id, opts) {
  if (ids.has(id)) throw new Error("duplicate id " + id);
  ids.add(id);
  const r = opts.collider === undefined ? 0 : opts.collider;
  props.push({
    id,
    model: opts.model || null,
    modelNode: opts.modelNode || null,
    normalize: opts.normalize === true,
    fallback: opts.fallback || "street-prop",
    at: { x: opts.x, z: opts.z },
    rotY: opts.rotY || 0,
    scale: opts.scale === undefined ? 1 : opts.scale,
    offsetY: opts.offsetY || 0,
    level: opts.level || 0,
    anim: opts.anim || "",
    collider: r > 0 ? { kind: "circle", r } : { kind: "none" },
    interact: {
      radius: opts.interact || 1.6,
      affordances: opts.affordances || ["inspect", "look"],
    },
    tags: opts.tags || ["prop", "decor"],
    label: opts.label || "",
    ...(opts.harvest ? { harvest: opts.harvest } : {}),
  });
}

const NEON = "neon/";
const PI = Math.PI;

function building(id, model, x, z, rotY, r, tags, opts = {}) {
  add(id, {
    model: NEON + model + ".glb",
    fallback: opts.fallback || "shop",
    x, z, rotY, scale: opts.scale || 1,
    collider: r, interact: opts.interact || Math.max(4, r + 2.5),
    tags, label: opts.label || "",
    affordances: ["inspect", "look"],
  });
}

function lamp(id, x, z, opts = {}) {
  add(id, {
    model: NEON + "lamp-post.glb",
    fallback: "neon-lamp",
    x, z, rotY: opts.rotY || 0, level: opts.level || 0,
    collider: 0.25, interact: 1.6, tags: ["lamp", "neon", ...(opts.tags || [])], affordances: ["look"],
  });
}

function totem(id, model, x, z, rotY, opts = {}) {
  add(id, {
    model: NEON + model + ".glb",
    fallback: "neon-sign",
    x, z, rotY, level: opts.level || 0,
    collider: 0.35, interact: 1.8, tags: ["neon", "sign", "decor", ...(opts.tags || [])],
    affordances: ["look"], label: opts.label || "",
  });
}

function bench(id, x, z, rotY, opts = {}) {
  add(id, {
    model: "street/painted-wooden-bench.glb",
    normalize: true, fallback: "bench",
    x, z, rotY, scale: 1, level: opts.level || 0,
    collider: 0.65, interact: 1.6, tags: ["bench", "rest", ...(opts.tags || [])],
    affordances: ["inspect", "look"], label: opts.label || "",
  });
}

function puddle(id, x, z, scale = 1.2, opts = {}) {
  add(id, {
    fallback: "puddle", x, z, rotY: opts.rotY || 0, scale, level: opts.level || 0,
    collider: 0, interact: 1.4, tags: ["puddle", "water", ...(opts.tags || [])],
    affordances: ["inspect", "look"], label: opts.label || "",
  });
}

function tree(id, x, z, scale = 1, opts = {}) {
  add(id, {
    model: NEON + "tree-neon.glb", fallback: "tree",
    x, z, rotY: opts.rotY || 0, scale, level: opts.level || 0,
    collider: 0.55, interact: 1.8, tags: ["tree", "planter", ...(opts.tags || [])],
    affordances: ["inspect", "look"], label: opts.label || "",
  });
}

function planter(id, x, z, rotY = 0, opts = {}) {
  add(id, {
    model: NEON + "planter.glb", fallback: "street-prop",
    x, z, rotY, level: opts.level || 0,
    collider: 0.7, interact: 1.4, tags: ["planter", "decor", ...(opts.tags || [])],
    affordances: ["look"],
  });
}

function stall(id, model, x, z, rotY, tags = ["food", "stall", "market"]) {
  add(id, {
    model: NEON + model + ".glb", fallback: "street-prop",
    x, z, rotY, collider: 1.85, interact: 2.6, tags,
    affordances: ["inspect", "look"],
  });
}

function signString(id, x, z, rotY, scale, opts = {}) {
  add(id, {
    model: NEON + "lantern-string.glb", fallback: "neon-sign",
    x, z, rotY, scale, level: opts.level || 0, anim: "sway",
    collider: 0, interact: 1.5, tags: ["neon", "lantern", "decor", ...(opts.tags || [])],
    affordances: ["look"],
  });
}

/* --- The Mirror: plaza, spire, benches, puddles, lamps ---------------- */
add("mirror-spire", {
  model: NEON + "lantern-spire.glb", fallback: "tower",
  x: -4, z: 4, collider: 3.0, interact: 7, tags: ["spire", "neon", "tower", "mirror"],
  label: "lantern spire",
});
bench("mirror-bench-1", -21.5, 2, PI / 2, { tags: ["mirror"], label: "bench" });
bench("mirror-bench-2", 13.5, 2, -PI / 2, { tags: ["mirror"] });
bench("mirror-bench-3", -21.5, 16, PI / 2, { tags: ["mirror"] });
bench("mirror-bench-4", 13.5, 16, -PI / 2, { tags: ["mirror"] });
planter("mirror-planter-1", -23, -8, 0, { tags: ["mirror"] });
planter("mirror-planter-2", 15, -8, 0, { tags: ["mirror"] });
planter("mirror-planter-3", -23, 24.5, 0, { tags: ["mirror"] });
planter("mirror-planter-4", 15, 24.5, 0, { tags: ["mirror"] });
lamp("mirror-lamp-1", -23.5, -10, { rotY: 0.78, tags: ["mirror"] });
lamp("mirror-lamp-2", 15.5, -10, { rotY: -0.78, tags: ["mirror"] });
lamp("mirror-lamp-3", -23.5, 26, { rotY: 2.4, tags: ["mirror"] });
lamp("mirror-lamp-4", 15.5, 26, { rotY: -2.4, tags: ["mirror"] });
totem("mirror-sign-noodle", "sign-noodle", -21.5, 21.5, 0.8, { tags: ["mirror"] });
totem("mirror-sign-arcade", "sign-arcade", 13.5, 21.5, -0.8, { tags: ["mirror"] });
totem("mirror-sign-karaoke", "sign-karaoke", 13.5, -4.5, -2.3, { tags: ["mirror"] });
totem("mirror-sign-cafe", "sign-cafe", -21.5, -4.5, 2.3, { tags: ["mirror"] });
puddle("mirror-puddle-1", -9, 23.5, 1.5, { tags: ["mirror"], label: "puddle" });
puddle("mirror-puddle-2", 6, -9, 1.2, { tags: ["mirror"] });
puddle("mirror-puddle-3", 15.8, 9.5, 1.0, { tags: ["mirror"] });
tree("mirror-tree-1", -21.5, -9.8, 1.05, { tags: ["mirror"], label: "neon tree" });
tree("mirror-tree-2", 13.8, 26.5, 1.0, { tags: ["mirror"] });
signString("mirror-string-1", -4, -2.5, 0, 1.7, { tags: ["mirror"] });
signString("mirror-string-2", -4, 17.5, 0, 1.7, { tags: ["mirror"] });

/* --- Electric Lane: arcade, pachinko, karaoke, capsule, internet cafe -- */
building("internet-cafe-1", "cyber-cafe", 0, -64, 0, 7.4,
  ["internet-cafe", "cafe", "building", "neon", "electric-lane"], { fallback: "internet-cafe", label: "internet cafe", interact: 9 });
building("arcade-hall-1", "arcade-hall", -19, -38, PI / 2, 7.6,
  ["arcade", "shop", "building", "neon", "electric-lane"], { interact: 8 });
building("pachinko-1", "pachinko", 19, -38, -PI / 2, 6.6,
  ["arcade", "shop", "building", "neon", "electric-lane"], { interact: 8 });
building("karaoke-1", "karaoke-tower", 18, -21, -PI / 2, 5.2,
  ["karaoke", "shop", "building", "neon", "electric-lane"], { interact: 6 });
building("capsule-hotel-1", "capsule-hotel", -19, -20, PI / 2, 6.4,
  ["hotel", "building", "neon", "electric-lane"], { interact: 7 });
// north-east / north-west fillers around the cafe
building("electric-fill-1", "apartment-a", -22, -64, 0, 6.2, ["building", "neon", "tower", "electric-lane"], { fallback: "tower" });
building("electric-fill-2", "apartment-b", 23, -64, 0, 6.2, ["building", "neon", "tower", "electric-lane"], { fallback: "tower" });
building("electric-fill-3", "storefront-a", -44, -64, 0, 4.2, ["shop", "building", "neon"]);
building("electric-fill-4", "storefront-b", 46, -64, 0, 4.2, ["shop", "building", "neon"]);
building("electric-fill-5", "storefront-c", -66, -64, 0, 4.2, ["shop", "building", "neon"]);
building("electric-fill-6", "storefront-a", 68, -64, 0, 4.2, ["shop", "building", "neon"]);
// vending wall along Electric Lane
const vendingSpots = [
  ["vending-1", "vending-a", 11.0, -31.5, -PI / 2],
  ["vending-2", "vending-b", 11.0, -30.2, -PI / 2],
  ["vending-3", "vending-a", 11.0, -28.9, -PI / 2],
  ["vending-4", "vending-b", 11.0, -27.6, -PI / 2],
  ["vending-5", "vending-a", -11.0, -45.2, PI / 2],
  ["vending-6", "vending-b", -11.0, -43.9, PI / 2],
];
for (const [id, model, x, z, rotY] of vendingSpots) {
  add(id, {
    model: NEON + model + ".glb", fallback: "street-prop",
    x, z, rotY, collider: 0.55, interact: 1.6, tags: ["vending", "prop", "neon", "electric-lane"],
    affordances: ["inspect", "look"],
  });
}
// stalls & clutter in the lane
stall("electric-stall-1", "stall-a", -9.6, -49, PI / 2, ["food", "stall", "street", "electric-lane"]);
stall("electric-stall-2", "stall-b", 9.6, -49, -PI / 2, ["food", "stall", "street", "electric-lane"]);
stall("electric-stall-3", "stall-c", -10.2, -13.5, PI / 2, ["food", "stall", "street", "electric-lane"]);
lamp("electric-lamp-1", -11.2, -16, { rotY: 1.57, tags: ["electric-lane"] });
lamp("electric-lamp-2", 11.2, -16, { rotY: -1.57, tags: ["electric-lane"] });
lamp("electric-lamp-3", -11.2, -41.5, { rotY: 1.57, tags: ["electric-lane"] });
lamp("electric-lamp-4", 11.2, -41.5, { rotY: -1.57, tags: ["electric-lane"] });
lamp("electric-lamp-5", -8, -57.5, { rotY: 0.2, tags: ["electric-lane"] });
totem("electric-sign-1", "sign-arcade", 10.2, -35.5, -1.2, { tags: ["electric-lane"] });
totem("electric-sign-2", "sign-pachinko", 10.2, -37.2, -1.1, { tags: ["electric-lane"] });
totem("electric-sign-3", "sign-karaoke", 10.2, -21.5, -1.2, { tags: ["electric-lane"] });
totem("electric-sign-4", "sign-24h", -10.2, -24, 1.2, { tags: ["electric-lane"] });
totem("electric-sign-5", "sign-cafe", 6.5, -56.5, 0.15, { tags: ["electric-lane"] });
signString("electric-string-1", 0, -24, 0, 1.9);
signString("electric-string-2", 0, -31, 0, 1.9);
signString("electric-string-3", 0, -46, 0, 1.9);
signString("electric-string-4", 0, -53, 0, 1.9);
puddle("electric-puddle-1", -3.4, -20.5, 1.35);
puddle("electric-puddle-2", 4.2, -46.5, 1.2);
tree("electric-tree-1", 9.6, -55.5, 1.0, { tags: ["electric-lane"] });
add("electric-tyre", { model: "street/old-tyre.glb", normalize: true, fallback: "street-prop", x: 9.6, z: -46.2, rotY: 0.6, collider: 0.34, interact: 1.4, tags: ["prop", "street", "electric-lane"] });
add("electric-trash", { model: "street/trashbag.glb", normalize: true, fallback: "street-prop", x: -9.9, z: -17.8, rotY: 0.3, collider: 0.35, interact: 1.4, tags: ["prop", "street", "electric-lane"] });
add("electric-barrel", { model: "street/barrel-stove.glb", normalize: true, fallback: "street-prop", x: 8.2, z: -11.8, rotY: 0.4, collider: 0.42, interact: 1.5, tags: ["prop", "street", "electric-lane"] });
add("electric-utility", { model: "street/utility-box-02.glb", normalize: true, fallback: "street-prop", x: -8.6, z: -52.2, rotY: -0.3, collider: 0.55, interact: 1.5, tags: ["prop", "street", "electric-lane"] });

/* --- Lantern Row: market lane, noodle bar, stalls, lanterns ---------- */
building("restaurant-1", "noodle-bar", -72, 5, PI / 2, 6.0,
  ["restaurant", "market", "building", "neon", "lantern-row"], { fallback: "restaurant", label: "noodle bar", interact: 8 });
add("restaurant-front-1", {
  model: NEON + "noodle-front.glb", fallback: "restaurant",
  x: -72, z: 5, rotY: PI / 2, collider: 0, interact: 3,
  tags: ["decor", "food", "lantern-row"], affordances: ["look"],
});
stall("market-stall-1", "stall-a", -58, 10.4, PI, ["food", "stall", "market", "lantern-row"]);
stall("market-stall-2", "stall-b", -47.5, 10.4, PI, ["food", "stall", "market", "lantern-row"]);
stall("market-stall-3", "stall-c", -37, 10.4, PI, ["food", "stall", "market", "lantern-row"]);
stall("market-stall-4", "stall-b", -54, 0.9, 0, ["food", "stall", "market", "lantern-row"]);
stall("market-stall-5", "stall-a", -43, 0.9, 0, ["food", "stall", "market", "lantern-row"]);
stall("market-stall-6", "stall-c", -33, 0.9, 0, ["food", "stall", "market", "lantern-row"]);
lamp("market-lamp-1", -62, 11.2, { rotY: 2.6, tags: ["lantern-row"] });
lamp("market-lamp-2", -40, 11.2, { rotY: 2.6, tags: ["lantern-row"] });
lamp("market-lamp-3", -49, -1.4, { rotY: 0.5, tags: ["lantern-row"] });
lamp("market-lamp-4", -30, -1.4, { rotY: 0.5, tags: ["lantern-row"] });
totem("market-sign-1", "sign-noodle", -64, 1.4, 0.35, { tags: ["lantern-row"] });
totem("market-sign-2", "sign-market", -42, 8.6, PI, { tags: ["lantern-row"] });
totem("market-sign-3", "sign-bar", -28.5, 7.5, 1.4, { tags: ["lantern-row"] });
signString("market-string-1", -62, 5, PI / 2, 1.3);
signString("market-string-2", -50, 5, PI / 2, 1.3);
signString("market-string-3", -39, 5, PI / 2, 1.3);
signString("market-string-4", -32, 5, PI / 2, 1.3);
bench("market-bench-1", -55, 6.2, 0.2, { tags: ["lantern-row"], label: "bench" });
bench("market-bench-2", -41.5, 5.8, -0.3, { tags: ["lantern-row"] });
tree("market-tree-1", -46.5, 5.6, 0.9, { tags: ["lantern-row"] });
planter("market-planter-1", -60.5, 11.3, PI, { tags: ["lantern-row"] });
planter("market-planter-2", -30.5, 11.3, PI, { tags: ["lantern-row"] });
puddle("market-puddle-1", -45, 7.6, 1.25, { tags: ["lantern-row"] });
puddle("market-puddle-2", -35, 3.4, 1.1, { tags: ["lantern-row"] });
add("market-trash", { model: "street/trashbag.glb", normalize: true, fallback: "street-prop", x: -60, z: 1.9, rotY: 0.8, collider: 0.35, interact: 1.4, tags: ["prop", "street", "lantern-row"] });
// walls around Lantern Row (north and south sides)
building("market-wall-1", "storefront-a", -36, 16.5, PI, 4.2, ["shop", "building", "neon"]);
building("market-wall-2", "storefront-b", -50, 16.5, PI, 4.2, ["shop", "building", "neon"]);
building("market-wall-3", "storefront-c", -62, 17.5, PI, 4.2, ["shop", "building", "neon"]);
building("market-wall-4", "storefront-c", -38, -8.5, 0, 4.2, ["shop", "building", "neon"]);
building("market-wall-5", "storefront-a", -52, -8.5, 0, 4.2, ["shop", "building", "neon"]);
building("market-wall-6", "storefront-b", -66, -8.5, 0, 4.2, ["shop", "building", "neon"]);
building("market-wall-7", "storefront-b", -34, -20, PI / 2, 4.2, ["shop", "building", "neon"]);
building("market-wall-8", "storefront-a", -68, -28, 0, 4.2, ["shop", "building", "neon"]);

/* --- The Hollow: nook, berry bush, rain barrel, tree, benches -------- */
building("hollow-wall-1", "apartment-a", -64, 30, PI / 2, 6.2, ["building", "neon", "tower"], { fallback: "tower" });
building("hollow-wall-2", "storefront-a", -40.5, 47.5, PI, 4.2, ["shop", "building", "neon"]);
building("hollow-wall-3", "storefront-b", -56, 47.5, PI, 4.2, ["shop", "building", "neon"]);
building("hollow-wall-4", "storefront-c", -34.5, 30, -PI / 2, 4.2, ["shop", "building", "neon"]);
tree("hollow-tree", -46, 32, 1.35, { tags: ["hollow"], label: "neon tree" });
add("bush-1", {
  fallback: "bush", x: -52, z: 38, scale: 1.25, collider: 0.5, interact: 1.5,
  tags: ["berry-bush", "bush", "planter", "hollow"], label: "berry planter",
  harvest: { stock: 6, maxStock: 6, regrowMs: 180000 },
});
add("hollow-rain-barrel", {
  model: NEON + "rain-barrel.glb", fallback: "street-prop",
  x: -39.5, z: 36.5, collider: 0.5, interact: 1.6,
  tags: ["puddle", "water", "barrel", "hollow"], label: "rain barrel",
});
bench("hollow-bench-1", -46, 38.5, 0.2, { tags: ["hollow"], label: "bench" });
bench("hollow-bench-2", -53.5, 27.5, PI / 2, { tags: ["hollow"] });
signString("hollow-string-1", -46, 29.5, 0, 0.9, { tags: ["hollow"] });
signString("hollow-string-2", -46, 36, 0, 0.9, { tags: ["hollow"] });
planter("hollow-planter-1", -57, 24, 0, { tags: ["hollow"] });
planter("hollow-planter-2", -36, 41, PI / 2, { tags: ["hollow"] });
puddle("hollow-puddle-1", -48.5, 24.5, 1.2, { tags: ["hollow"] });
add("hollow-rock-1", { fallback: "rock", x: -36.5, z: 24.5, scale: 0.8, collider: 0.42, interact: 1.2, tags: ["rock", "rubble", "hollow"] });
add("hollow-rock-2", { fallback: "rock", x: -55, z: 41.5, scale: 0.7, collider: 0.38, interact: 1.2, tags: ["rock", "rubble", "hollow"] });
add("hollow-fence-1", { fallback: "fence", x: -58.4, z: 35.5, rotY: PI / 2, scale: 1.2, interact: 1.4, tags: ["fence", "boundary", "hollow"] });
add("hollow-window-1", { fallback: "window", x: -41.2, z: 43.5, rotY: -0.8, interact: 1.5, tags: ["window", "display", "hollow"] });
totem("hollow-sign-1", "sign-open", -42.5, 22.5, 0.5, { tags: ["hollow"] });

/* --- The Cut: quay, post office, benches, lamps, skiff --------------- */
building("post-office-1", "post-office", 28, 73, PI, 5.4,
  ["post-office", "mail", "building", "neon", "cut"], { fallback: "post-office", label: "post office", interact: 7 });
building("quay-fill-1", "apartment-b", -40, 73, PI, 6.2, ["building", "neon", "tower", "cut"], { fallback: "tower" });
building("quay-fill-2", "storefront-a", -66, 73, PI, 4.2, ["shop", "building", "neon"]);
building("quay-fill-3", "storefront-c", 62, 73, PI, 4.2, ["shop", "building", "neon"]);
bench("quay-bench-1", -52, 71.5, 0, { tags: ["cut", "street"], label: "bench" });
bench("quay-bench-2", -4, 71.5, 0, { tags: ["cut", "street"] });
bench("quay-bench-3", 48, 71.5, 0, { tags: ["cut", "street"] });
lamp("quay-lamp-1", -72, 69.5, { rotY: 0, tags: ["cut"] });
lamp("quay-lamp-2", -30, 69.5, { rotY: 0, tags: ["cut"] });
lamp("quay-lamp-3", 8, 69.5, { rotY: 0, tags: ["cut"] });
lamp("quay-lamp-4", 44, 69.5, { rotY: 0, tags: ["cut"] });
lamp("quay-lamp-5", 74, 69.5, { rotY: 0, tags: ["cut"] });
planter("quay-planter-1", -16, 78.8, 0, { tags: ["cut"] });
planter("quay-planter-2", 40, 78.8, 0, { tags: ["cut"] });
planter("quay-planter-3", 12, 78.8, 0, { tags: ["cut"] });
puddle("quay-puddle-1", 10, 76.5, 1.35);
puddle("quay-puddle-2", -54, 76, 1.2);
add("quay-rain-barrel", {
  model: NEON + "rain-barrel.glb", fallback: "street-prop",
  x: -12, z: 69.6, collider: 0.5, interact: 1.6,
  tags: ["puddle", "water", "barrel", "cut"], label: "rain barrel",
});
add("quay-utility", { model: "street/utility-box-02.glb", normalize: true, fallback: "street-prop", x: 46, z: 78.2, rotY: 0.2, collider: 0.55, interact: 1.5, tags: ["prop", "street", "cut"] });
totem("quay-sign-1", "sign-market", 20, 68.8, PI, { tags: ["cut"] });
totem("quay-sign-2", "sign-24h", 36, 68.8, PI, { tags: ["cut"] });
tree("quay-tree-1", -22, 76, 1.1, { tags: ["cut"] });
add("canal-skiff", {
  model: NEON + "skiff.glb", fallback: "street-prop",
  x: 8, z: 61, level: 2, rotY: 0.35, scale: 1.2, collider: 0, interact: 3,
  tags: ["boat", "decor", "canal", "cut"], affordances: ["look", "inspect"], label: "",
});

/* --- Backdrop buildings: more city walls / depth --------------------- */
const fillers = [
  ["fill-a1", "apartment-a", -46, -75.3, 0, 6.2, "tower"],
  ["fill-a2", "apartment-b", 46, -75.3, 0, 6.2, "tower"],
  ["fill-a3", "storefront-b", -72, -75.3, 0, 4.2, "shop"],
  ["fill-a4", "storefront-c", 72, -75.3, 0, 4.2, "shop"],
  ["fill-a5", "storefront-a", -74, -16, PI / 2, 4.2, "shop"],
  ["fill-a6", "apartment-b", -64, -40, 0, 6.2, "tower"],
  ["fill-a7", "storefront-c", 46, -16, 0, 4.2, "shop"],
  ["fill-a8", "apartment-a", 58, -34, PI / 2, 6.2, "tower"],
  ["fill-a9", "storefront-b", 66, -8, -PI / 2, 4.2, "shop"],
  ["fill-b1", "storefront-b", 30, 4, -PI / 2, 4.2, "shop"],
  ["fill-b2", "apartment-b", 36, 22, -PI / 2, 6.2, "tower"],
  ["fill-b3", "storefront-c", 36, 44, -PI / 2, 4.2, "shop"],
  ["fill-b4", "apartment-a", 62, 8, -PI / 2, 6.2, "tower"],
  ["fill-b5", "storefront-a", 62, 34, -PI / 2, 4.2, "shop"],
  ["fill-b6", "storefront-b", 52, 48, PI, 4.2, "shop"],
  ["fill-b7", "apartment-b", 74, 24, -PI / 2, 6.2, "tower"],
  ["fill-b8", "storefront-c", 66, 46, PI, 4.2, "shop"],
];
for (const [id, model, x, z, rotY, r, fb] of fillers) {
  building(id, model, x, z, rotY, r, ["building", "neon", fb === "tower" ? "tower" : "shop"], { fallback: fb });
}

/* --- The Rail: deck props (level 1) + stair houses + tram ------------ */
add("stairs-west-ground", { model: NEON + "stair-house.glb", fallback: "shop", x: -50, z: -30, collider: 0, interact: 2.5, tags: ["stairs", "decor", "neon", "rail"], affordances: ["look"] });
add("stairs-east-ground", { model: NEON + "stair-house.glb", fallback: "shop", x: 20, z: -30, collider: 0, interact: 2.5, tags: ["stairs", "decor", "neon", "rail"], affordances: ["look"] });
add("stairs-west-deck", { model: NEON + "stair-house.glb", fallback: "shop", x: -46.5, z: -38.6, level: 1, scale: 0.8, collider: 0, interact: 2.5, tags: ["stairs", "decor", "neon", "rail"], affordances: ["look"] });
add("stairs-east-deck", { model: NEON + "stair-house.glb", fallback: "shop", x: 16.5, z: -38.6, level: 1, scale: 0.8, collider: 0, interact: 2.5, tags: ["stairs", "decor", "neon", "rail"], affordances: ["look"] });
add("rail-tram", {
  model: NEON + "tram.glb", fallback: "street-prop",
  x: -6, z: -39, level: 1, collider: 0, interact: 5, anim: "tram",
  tags: ["tram", "rail", "neon", "decor"], affordances: ["look", "inspect"],
});
bench("rail-bench-1", -30, -42.6, 0, { level: 1, tags: ["rail"], label: "bench" });
bench("rail-bench-2", 2, -42.6, 0, { level: 1, tags: ["rail"] });
bench("rail-bench-3", -16, -35.4, PI, { level: 1, tags: ["rail"] });
lamp("rail-lamp-1", -52, -43.4, { level: 1, rotY: 0.5, tags: ["rail"] });
lamp("rail-lamp-2", -22, -34.6, { level: 1, rotY: -2.4, tags: ["rail"] });
lamp("rail-lamp-3", 8, -43.4, { level: 1, rotY: 0.5, tags: ["rail"] });
lamp("rail-lamp-4", 21, -34.8, { level: 1, rotY: -2.4, tags: ["rail"] });
planter("rail-planter-1", -40, -43.1, 0, { level: 1, tags: ["rail"] });
planter("rail-planter-2", 12, -43.1, 0, { level: 1, tags: ["rail"] });
signString("rail-string-1", -36, -39, PI / 2, 0.75, { level: 1, tags: ["rail"] });
signString("rail-string-2", 10, -39, PI / 2, 0.75, { level: 1, tags: ["rail"] });
totem("rail-sign-1", "sign-open", -20, -35.6, PI, { level: 1, tags: ["rail"] });
totem("rail-sign-2", "sign-24h", 14, -42.4, 0, { level: 1, tags: ["rail"] });

/* --- Alleys / street clutter ----------------------------------------- */
add("alley-dumpster-1", { model: NEON + "dumpster.glb", fallback: "street-prop", x: -28.6, z: -50, rotY: 0.1, collider: 1.3, interact: 2.2, tags: ["prop", "alley", "street"] });
add("alley-dumpster-2", { model: NEON + "dumpster.glb", fallback: "street-prop", x: 27.6, z: -27.5, rotY: -0.2, collider: 1.3, interact: 2.2, tags: ["prop", "alley", "street"] });
add("alley-dumpster-3", { model: NEON + "dumpster.glb", fallback: "street-prop", x: 27.4, z: -50, rotY: 0.2, collider: 1.3, interact: 2.2, tags: ["prop", "alley", "street"] });
add("alley-dumpster-4", { model: NEON + "dumpster.glb", fallback: "street-prop", x: -28.4, z: -27, rotY: -0.1, collider: 1.3, interact: 2.2, tags: ["prop", "alley", "street"] });
puddle("alley-puddle-1", -27.5, -44, 1.3);
puddle("alley-puddle-2", 26.8, -36, 1.2);
puddle("alley-puddle-3", -59, 20.5, 1.2);
tree("plaza-edge-tree-1", 24, 38, 1.1, { tags: ["street"] });
tree("quay-edge-tree-1", 54, 62 - 9, 1.0, { tags: ["cut"] });
// Extra totems along main avenues
totem("avenue-sign-1", "sign-hotel", -26, -15, 0.6, { tags: ["street"] });
totem("avenue-sign-2", "sign-bar", 26, -15, -0.6, { tags: ["street"] });
totem("avenue-sign-3", "sign-market", -26, 40, -0.4, { tags: ["street"] });
totem("avenue-sign-4", "sign-open", 26, 42, 0.4, { tags: ["street"] });
// Path, crosswalk and road-line prop tags kept for the action/tag contract
add("path-plaza-1", { fallback: "path", x: -4, z: 25.5, collider: 0, interact: 2, tags: ["path", "walkway", "street"], affordances: ["look"] });
add("road-lines", { fallback: "road-lines", x: 0, z: -30, rotY: 0, level: 0, collider: 0, interact: 2, tags: ["street", "decor"], affordances: ["look"] });
add("crosswalk-1", { fallback: "crosswalk", x: 0, z: 32, rotY: 0, level: 0, collider: 0, interact: 2, tags: ["street", "decor"], affordances: ["look"] });
// a non-restaurant berry bush? only one is required; keep one.

/* --- Skyline ring (level 3 backdrop, non-walkable) ------------------- */
const skyTypes = ["skyline-a", "skyline-b", "skyline-c"];
for (let i = 0; i < 14; i += 1) {
  const angle = (i / 14) * Math.PI * 2 + 0.22;
  const radius = 112 + ((i * 37) % 46);
  const x = Math.cos(angle) * radius;
  const z = Math.sin(angle) * radius * 0.95;
  const scale = 1.05 + ((i * 13) % 7) * 0.11;
  add(`skyline-${String(i + 1).padStart(2, "0")}`, {
    model: NEON + skyTypes[i % 3] + ".glb", fallback: "tower",
    x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10,
    rotY: -angle + PI / 2, scale: Math.round(scale * 100) / 100,
    level: 3, collider: 0, interact: 4,
    tags: ["tower", "skyline", "neon"], affordances: ["look"],
  });
}

/* --------------------------------------------------------------- assemble */

const world = {
  version: 2,
  name: "neon rain",
  spawn: { x: -4, z: 22 },
  areas,
  portals,
  places: [
    "street",
    "neon",
    "mirror",
    "lantern-row",
    "electric-lane",
    "cut",
    "rail",
    "hollow",
    "alley",
    "internet-cafe",
    "restaurant",
    "post-office",
    "market",
    "shop",
    "tower",
  ],
  props,
};

const validated = validateWorld(world);
writeFileSync(OUT, JSON.stringify(validated, null, 2) + "\n");

let overlaps = 0;
const level0 = validated.props.filter((p) => (p.level || 0) === 0);
for (let i = 0; i < level0.length; i += 1) {
  const a = level0[i];
  if (a.collider.kind !== "circle") continue;
  for (let j = i + 1; j < level0.length; j += 1) {
    const b = level0[j];
    if (b.collider.kind !== "circle") continue;
    const d = Math.hypot(a.at.x - b.at.x, a.at.z - b.at.z) - a.collider.r - b.collider.r;
    if (d < -0.005) {
      overlaps += 1;
      console.log("OVERLAP level0", a.id, b.id, d.toFixed(2));
    }
  }
}
let seed = 7;
const rng = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
let spots = 0;
for (let i = 0; i < 120; i += 1) {
  const spot = offeringSpot(validated, { x: -4, z: 22 }, rng, []);
  if (spot && isWalkable(validated, spot.x, spot.z, 0.2, 0)) spots += 1;
}
console.log(`props ${validated.props.length} | places ${placesOf(validated).length} | tags ${tagsOf(validated).size} | level0 overlaps ${overlaps} | offeringSpot ${spots}/120`);
const missingModels = [];
for (const p of validated.props) {
  if (!p.model) continue;
  try { readFileSync(new URL("../../assets/world/" + p.model, import.meta.url)); }
  catch { missingModels.push(p.model); }
}
console.log("missing model files:", [...new Set(missingModels)]);
