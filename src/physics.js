// Pure geometry for the world. No DOM, no three.js: the server and the browser
// must agree on exactly one definition of "walkable".
//
// The world is a union of convex polygons plus circular prop colliders. That is
// deliberately less than a physics engine: a small creature walking on a flat
// template does not need one, and this stays testable with plain node.

export function distance(ax, az, bx, bz) {
  return Math.hypot(bx - ax, bz - az);
}

// Standard ray casting. Works for convex and concave polygons; the manifest
// validator separately rejects concave areas so the movement code stays simple.
export function pointInPolygon(points, x, z) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, zi] = points[i];
    const [xj, zj] = points[j];
    const crosses =
      zi > z !== zj > z &&
      x < ((xj - xi) * (z - zi)) / (zj - zi || Number.EPSILON) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

export function polygonSignedArea(points) {
  let area = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [x1, z1] = points[i];
    const [x2, z2] = points[(i + 1) % points.length];
    area += x1 * z2 - x2 * z1;
  }
  return area / 2;
}

// A convex polygon turns consistently. A concave one changes sign somewhere.
export function isConvex(points) {
  if (points.length < 3) return false;
  let sign = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [x1, z1] = points[i];
    const [x2, z2] = points[(i + 1) % points.length];
    const [x3, z3] = points[(i + 2) % points.length];
    const cross = (x2 - x1) * (z3 - z2) - (z2 - z1) * (x3 - x2);
    if (Math.abs(cross) < 1e-9) continue;
    const next = Math.sign(cross);
    if (sign === 0) sign = next;
    else if (sign !== next) return false;
  }
  return true;
}

export function nearestPointOnSegment(ax, az, bx, bz, x, z) {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  if (lengthSq <= 1e-12) return { x: ax, z: az, t: 0 };
  let t = ((x - ax) * dx + (z - az) * dz) / lengthSq;
  t = Math.max(0, Math.min(1, t));
  return { x: ax + dx * t, z: az + dz * t, t };
}

export function distanceToPolygonEdge(points, x, z) {
  let best = Infinity;
  for (let i = 0; i < points.length; i += 1) {
    const [ax, az] = points[i];
    const [bx, bz] = points[(i + 1) % points.length];
    const hit = nearestPointOnSegment(ax, az, bx, bz, x, z);
    best = Math.min(best, distance(x, z, hit.x, hit.z));
  }
  return best;
}

export function levelOf(object) {
  return Math.max(0, Math.floor(Number(object?.level) || 0));
}

export function areaAt(world, x, z, level = 0) {
  const wanted = Math.max(0, Math.floor(Number(level) || 0));
  for (const area of world?.areas || []) {
    if ((Number(area.level) || 0) !== wanted) continue;
    if (pointInPolygon(area.walk, x, z)) return area;
  }
  return null;
}

export function propRadius(prop) {
  return prop?.collider?.kind === "circle" ? Number(prop.collider.r) || 0 : 0;
}

export function circleHitsProps(world, x, z, radius = 0.22, level = 0) {
  const wanted = Math.max(0, Math.floor(Number(level) || 0));
  for (const prop of world?.props || []) {
    if ((Number(prop.level) || 0) !== wanted) continue;
    const r = propRadius(prop);
    if (r <= 0) continue;
    if (distance(x, z, prop.at.x, prop.at.z) < r + radius) return prop;
  }
  return null;
}

// The body radius is only applied to prop colliders. The polygon edge is a hard
// boundary for the centre point, which keeps the random-walk test unambiguous.
export function isWalkable(world, x, z, radius = 0.22, level = 0) {
  if (!areaAt(world, x, z, level)) return false;
  return !circleHitsProps(world, x, z, radius, level);
}

// Used by the camera and by hydration: pull a point back into the world rather
// than trusting a saved position. Returns the nearest edge point nudged inward.
export function clampToWorld(world, x, z, nudge = 0.08, level = 0) {
  if (areaAt(world, x, z, level)) return { x, z, clamped: false };
  const wanted = Math.max(0, Math.floor(Number(level) || 0));
  let best = null;
  for (const area of world?.areas || []) {
    if ((Number(area.level) || 0) !== wanted) continue;
    for (let i = 0; i < area.walk.length; i += 1) {
      const [ax, az] = area.walk[i];
      const [bx, bz] = area.walk[(i + 1) % area.walk.length];
      const hit = nearestPointOnSegment(ax, az, bx, bz, x, z);
      const d = distance(x, z, hit.x, hit.z);
      if (!best || d < best.d) best = { ...hit, d, area };
    }
  }
  if (!best) {
    const spawn = world?.spawn || { x: 0, z: 0 };
    return { x: spawn.x, z: spawn.z, clamped: true };
  }
  const area = best.area;
  const cx = area.walk.reduce((sum, p) => sum + p[0], 0) / area.walk.length;
  const cz = area.walk.reduce((sum, p) => sum + p[1], 0) / area.walk.length;
  const dx = cx - best.x;
  const dz = cz - best.z;
  const len = Math.hypot(dx, dz) || 1;
  return {
    x: best.x + (dx / len) * nudge,
    z: best.z + (dz / len) * nudge,
    clamped: true,
  };
}

// One step from (fromX, fromZ) toward (toX, toZ), sliding along whichever axis
// is free when the diagonal is blocked. The caller owns the step length; this
// function never jumps a collider.
export function resolveMove(world, fromX, fromZ, toX, toZ, radius = 0.22, level = 0) {
  if (isWalkable(world, toX, toZ, radius, level)) {
    return { x: toX, z: toZ, blocked: false };
  }
  let x = fromX;
  let z = fromZ;
  if (isWalkable(world, toX, fromZ, radius, level)) x = toX;
  if (isWalkable(world, x, toZ, radius, level)) z = toZ;
  return { x, z, blocked: x !== toX || z !== toZ };
}
