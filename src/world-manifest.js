// The world manifest is the single source of truth for what exists and where.
// It is plain JSON, authored by hand or by the in-page editor, validated here,
// and served to the browser by `/api/world`.
//
// Keep this module free of three.js and the DOM: the server, the editor and the
// tests all import it.
import {
  areaAt,
  clampToWorld,
  distance,
  distanceToPolygonEdge,
  isConvex,
  isWalkable,
  polygonSignedArea,
  propRadius,
} from "./physics.js";

export const FALLBACK_NAMES = [
  "bench",
  "tree",
  "rock",
  "puddle",
  "fence",
  "window",
  "path",
  "plinth",
  "lamp",
  "bush",
  "internet-cafe",
  "restaurant",
  "post-office",
  "shop",
  "tower",
  "street-prop",
  "sidewalk",
  "crosswalk",
  "road-lines",
  "neon-lamp",
  "neon-lamp-dim",
  "neon-sign",
  "slab",
  "generic",
];

// What an asset can be used for today. `eat` and `drink` arrive with M9, when
// the tools that handle them exist; adding one without a handler is a
// validation error on purpose.
export const AFFORDANCES = ["inspect", "sit", "look", "reach"];

const SLUG = /^[a-z0-9][a-z0-9-]*$/;
const MODEL = /^[a-z0-9][a-z0-9._/-]*\.glb$/;
const MAX_PROPS = 2000;
const MAX_LEVEL = 9;

export class WorldError extends Error {
  constructor(problems) {
    super(`world problem:\n- ${problems.join("\n- ")}`);
    this.name = "WorldError";
    this.problems = problems;
  }
}

export function normalizeLevel(value) {
  const n = Math.floor(Number(value) || 0);
  return Math.max(0, Math.min(MAX_LEVEL, n));
}

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clean(value, max = 80) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function vector(value) {
  if (!isObject(value)) return null;
  const x = Number(value.x);
  const z = Number(value.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return { x, z };
}

/**
 * Validate and normalize a manifest. Throws a `WorldError` with `problems[]`;
 * nothing downstream should have to trust the raw JSON.
 */
export function validateWorld(raw) {
  const problems = [];
  if (!isObject(raw)) throw new WorldError(["the manifest is not an object"]);

  const name = clean(raw.name, 60) || "the world";
  const areas = [];
  const areaIds = new Set();

  if (!Array.isArray(raw.areas) || raw.areas.length === 0) {
    problems.push("areas must be a non-empty array");
  } else {
    for (const [index, input] of raw.areas.entries()) {
      const label = `area ${index}`;
      if (!isObject(input)) {
        problems.push(`${label} is not an object`);
        continue;
      }
      const id = clean(input.id, 40);
      if (!SLUG.test(id)) problems.push(`${label} has an invalid id`);
      else if (areaIds.has(id)) problems.push(`duplicate area id: ${id}`);
      areaIds.add(id);

      if (!Array.isArray(input.walk) || input.walk.length < 3) {
        problems.push(`${id || label} needs at least three walk points`);
        continue;
      }
      const walk = [];
      for (const point of input.walk) {
        if (!Array.isArray(point) || point.length !== 2) {
          problems.push(`${id || label} has a malformed walk point`);
          continue;
        }
        const x = Number(point[0]);
        const z = Number(point[1]);
        if (!Number.isFinite(x) || !Number.isFinite(z)) {
          problems.push(`${id || label} has a non-numeric walk point`);
          continue;
        }
        walk.push([x, z]);
      }
      if (walk.length < 3) continue;
      if (!isConvex(walk)) {
        problems.push(`${id || label} is not convex; split it into convex areas`);
      }
      // Accept either winding but store counter-clockwise, which is what the
      // ground triangulator and the editor both expect.
      if (polygonSignedArea(walk) < 0) walk.reverse();
      areas.push({
        id,
        ground: clean(input.ground, 20) || "grass",
        height: number(input.height, 0),
        level: normalizeLevel(input.level),
        walk,
      });
    }
  }

  const spawn = vector(raw.spawn) || { x: 0, z: 0 };
  if (areas.length && !areaAt({ areas }, spawn.x, spawn.z, 0)) {
    problems.push("spawn is outside every walkable area");
  }

  const props = [];
  const propIds = new Set();
  if (raw.props != null && !Array.isArray(raw.props)) {
    problems.push("props must be an array");
  }
  const rawProps = Array.isArray(raw.props) ? raw.props : [];
  if (rawProps.length > MAX_PROPS) {
    problems.push(`too many props (${rawProps.length} > ${MAX_PROPS})`);
  }

  for (const [index, input] of rawProps.entries()) {
    const label = `prop ${index}`;
    if (!isObject(input)) {
      problems.push(`${label} is not an object`);
      continue;
    }
    const id = clean(input.id, 40);
    if (!SLUG.test(id)) problems.push(`${label} has an invalid id`);
    else if (propIds.has(id)) problems.push(`duplicate prop id: ${id}`);
    propIds.add(id);

    const at = vector(input.at);
    if (!at) {
      problems.push(`${id || label} has no valid at {x,z}`);
      continue;
    }
    const level = normalizeLevel(input.level);
    const area = areas.length ? areaAt({ areas }, at.x, at.z, level) : null;
    if (!area) {
      problems.push(`${id || label} is outside every walkable area`);
    } else if (distanceToPolygonEdge(area.walk, at.x, at.z) < 0.3) {
      problems.push(`${id || label} is too close to the edge of ${area.id}`);
    }

    const fallback = clean(input.fallback, 20);
    if (!FALLBACK_NAMES.includes(fallback)) {
      problems.push(`${id || label} has an unknown fallback: ${fallback || "none"}`);
    }

    let model = null;
    if (input.model != null && input.model !== "") {
      const candidate = String(input.model);
      if (!MODEL.test(candidate) || candidate.includes("..") || candidate.startsWith("/")) {
        problems.push(`${id || label} has an unsafe model path`);
      } else {
        model = candidate;
      }
    }
    const modelNode = clean(input.modelNode, 60) || null;
    const normalize = input.normalize === true;

    const collider = isObject(input.collider) ? input.collider : { kind: "none" };
    let normalizedCollider = { kind: "none" };
    if (collider.kind === "circle") {
      const r = number(collider.r, 0);
      if (!(r > 0)) problems.push(`${id || label} has a circle collider with no radius`);
      else normalizedCollider = { kind: "circle", r };
    } else if (collider.kind !== "none" && collider.kind != null) {
      problems.push(`${id || label} has an unknown collider kind`);
    }

    const interact = isObject(input.interact) ? input.interact : {};
    const affordances = Array.isArray(interact.affordances)
      ? [...new Set(interact.affordances.map((value) => clean(value, 20)))]
      : ["inspect"];
    for (const affordance of affordances) {
      if (!AFFORDANCES.includes(affordance)) {
        problems.push(`${id || label} has an unknown affordance: ${affordance}`);
      }
    }
    const radius = number(interact.radius, 1.1);
    if (!(radius > 0)) problems.push(`${id || label} has a bad interaction radius`);

    const tags = Array.isArray(input.tags)
      ? [...new Set(input.tags.map((value) => clean(value, 24)).filter(Boolean))]
      : [];
    for (const tag of tags) {
      if (!SLUG.test(tag)) problems.push(`${id || label} has an invalid tag: ${tag}`);
    }
    if (tags.length === 0) problems.push(`${id || label} needs at least one tag`);

    let harvest = null;
    if (isObject(input.harvest)) {
      const maxStock = Math.max(1, Math.floor(number(input.harvest.maxStock, 1)));
      const stock = Math.max(0, Math.floor(number(input.harvest.stock, maxStock)));
      const regrowMs = Math.max(1000, number(input.harvest.regrowMs, 180000));
      if (stock > maxStock) {
        problems.push(`${id || label} starts with more stock than maxStock`);
      }
      harvest = {
        stock: Math.min(stock, maxStock),
        maxStock,
        regrowMs,
      };
    }

    props.push({
      id,
      model,
      modelNode,
      normalize,
      fallback,
      at,
      rotY: number(input.rotY, 0),
      scale: number(input.scale, 1) || 1,
      // A GLB authored with a centred origin can be lifted to sit on the
      // ground without editing the asset. Feet-origin exports leave this 0.
      offsetY: number(input.offsetY, 0),
      level,
      anim: clean(input.anim, 32),
      collider: normalizedCollider,
      interact: { radius, affordances },
      tags,
      label: clean(input.label, 40),
      harvest,
    });
  }

  // Portals move the body between levels (stair houses, doors, interiors).
  const portals = [];
  if (raw.portals != null && !Array.isArray(raw.portals)) {
    problems.push("portals must be an array");
  }
  const portalIds = new Set();
  for (const [index, input] of (Array.isArray(raw.portals) ? raw.portals : []).entries()) {
    const label = `portal ${index}`;
    if (!isObject(input)) {
      problems.push(`${label} is not an object`);
      continue;
    }
    const id = clean(input.id, 40);
    if (!SLUG.test(id)) problems.push(`${label} has an invalid id`);
    else if (portalIds.has(id)) problems.push(`duplicate portal id: ${id}`);
    portalIds.add(id);
    const at = vector(input.at);
    const level = normalizeLevel(input.level);
    const r = number(input.r, 1.2);
    if (!at) {
      problems.push(`${id || label} has no valid at {x,z}`);
      continue;
    }
    const fromArea = areas.length ? areaAt({ areas }, at.x, at.z, level) : null;
    if (!fromArea) problems.push(`${id || label} is on no walkable area at level ${level}`);
    if (!(r > 0.3 && r <= 6)) problems.push(`${id || label} has a bad radius`);
    const to = isObject(input.to) ? vector(input.to) : null;
    const toLevel = normalizeLevel(input.to?.level);
    if (!to) {
      problems.push(`${id || label} has no valid to {x,z}`);
      continue;
    }
    const toArea = areas.length ? areaAt({ areas }, to.x, to.z, toLevel) : null;
    if (!toArea) problems.push(`${id || label} leads to no walkable area at level ${toLevel}`);
    portals.push({
      id,
      at,
      r: r > 0 ? r : 1.2,
      level,
      to: { x: to.x, z: to.z, level: toLevel },
      label: clean(input.label, 40),
    });
  }

  // A spawn inside a collider is a soft lock: the creature can never walk out
  // of the prop. Check it after props are normalized.
  for (const prop of props) {
    const r = propRadius(prop);
    if (r > 0 && distance(spawn.x, spawn.z, prop.at.x, prop.at.z) < r + 0.35) {
      problems.push(`spawn is inside the collider of ${prop.id}`);
    }
  }

  const tags = new Set(props.flatMap((prop) => prop.tags));
  let places = [];
  if (raw.places != null) {
    if (!Array.isArray(raw.places)) {
      problems.push("places must be an array of tags");
    } else {
      places = [...new Set(raw.places.map((value) => clean(value, 24)).filter(Boolean))];
      for (const place of places) {
        if (!tags.has(place)) problems.push(`place ${place} is not a prop tag`);
      }
    }
  }
  if (places.length === 0) places = [...tags];

  if (problems.length) throw new WorldError(problems);

  return {
    version: 2,
    name,
    spawn,
    areas,
    props,
    portals,
    places,
    tags: [...tags],
  };
}

export function tagsOf(world) {
  return new Set(world?.tags || []);
}

export function placesOf(world) {
  return world?.places?.length ? world.places : [...tagsOf(world)];
}

export function spawnPoint(world) {
  return world?.spawn || { x: 0, z: 0 };
}

export function propsWithTag(world, tag) {
  return (world?.props || []).filter((prop) => prop.tags.includes(tag));
}

/**
 * Resolve an action target to a point. `from` is the creature (or camera).
 * `here`, `sky` and `ground` are pseudo-targets resolved from the body, never
 * from a prop. Returns null when no prop carries the tag.
 */
export function targetFor(world, tag, from = spawnPoint(world)) {
  const origin = from || spawnPoint(world);
  if (tag === "here") {
    return { kind: "point", tag, x: origin.x, z: origin.z, gap: 0 };
  }
  if (tag === "sky") {
    return {
      kind: "point",
      tag,
      x: origin.x,
      z: origin.z,
      air: true,
      gap: 0,
    };
  }
  if (tag === "ground") {
    const spot = clampToWorld(world, origin.x, origin.z, 0.08, normalizeLevel(origin?.level));
    return { kind: "point", tag, x: spot.x, z: spot.z, gap: 0 };
  }
  const wantedLevel = normalizeLevel(origin?.level);
  const candidates = propsWithTag(world, tag).filter(
    (prop) => normalizeLevel(prop.level) === wantedLevel,
  );
  if (!candidates.length) return null;
  const nearest = candidates
    .map((prop) => ({ prop, d: distance(origin.x, origin.z, prop.at.x, prop.at.z) }))
    .sort((a, b) => a.d - b.d)[0].prop;
  return {
    kind: "tag",
    tag,
    id: nearest.id,
    x: nearest.at.x,
    z: nearest.at.z,
    gap: Math.max(0.4, propRadius(nearest) + 0.55),
    prop: nearest,
  };
}

// A pure description of the scene contract. Tests and the editor use this; the
// renderer is the only thing that needs three.js.
export function describeProps(world) {
  return (world?.props || []).map((prop) => ({
    id: prop.id,
    fallback: prop.fallback,
    model: prop.model,
    modelNode: prop.modelNode || null,
    normalize: Boolean(prop.normalize),
    at: { ...prop.at },
    rotY: prop.rotY,
    scale: prop.scale,
    offsetY: prop.offsetY || 0,
    level: prop.level || 0,
    anim: prop.anim || "",
    label: prop.label || prop.tags[0] || prop.id,
  }));
}

function isFree(world, x, z, taken, radius = 0.35) {
  if (!isWalkable(world, x, z, radius)) return false;
  for (const spot of taken || []) {
    if (distance(x, z, spot.x, spot.z) < 1.5) return false;
  }
  return true;
}

function randomInArea(area, rng) {
  const xs = area.walk.map((point) => point[0]);
  const zs = area.walk.map((point) => point[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  return {
    x: minX + rng() * (maxX - minX),
    z: minZ + rng() * (maxZ - minZ),
  };
}

/**
 * Pick a reachable spot for a new offering. It is biased to 1.5–3 m from a prop
 * because pure random placement in an open area may never enter the creature's
 * sense radius. It is at least `minDistance` from the creature so discovery
 * still takes a walk.
 */
export function offeringSpot(
  world,
  from = spawnPoint(world),
  rng = Math.random,
  taken = [],
  { minDistance = 8, maxDistance = 20 } = {},
) {
  const origin = from || spawnPoint(world);
  const props = (world?.props || []).filter((prop) => {
    if (normalizeLevel(prop.level) !== 0) return false;
    const d = distance(origin.x, origin.z, prop.at.x, prop.at.z);
    return d >= minDistance && d <= maxDistance;
  });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const prop = props.length ? props[Math.floor(rng() * props.length)] : null;
    const angle = rng() * Math.PI * 2;
    const radius = 1.5 + rng() * 1.5;
    const base = prop ? prop.at : origin;
    const x = base.x + Math.cos(angle) * radius;
    const z = base.z + Math.sin(angle) * radius;
    if (distance(origin.x, origin.z, x, z) < minDistance) continue;
    if (isFree(world, x, z, taken)) return { x, z };
  }

  // Fallback: random points, then anything walkable that is far enough.
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const area = world.areas[Math.floor(rng() * world.areas.length)];
    const point = randomInArea(area, rng);
    if (distance(origin.x, origin.z, point.x, point.z) < minDistance) continue;
    if (isFree(world, point.x, point.z, taken)) return point;
  }
  for (const area of world.areas) {
    for (let i = 0; i < area.walk.length; i += 1) {
      const [x, z] = area.walk[i];
      const point = clampToWorld(world, x, z);
      if (isFree(world, point.x, point.z, taken, 0.2)) return point;
    }
  }
  return null;
}
