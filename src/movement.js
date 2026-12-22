// Planning and stepping the creature's body. Kept out of sim.js so the movement
// rules can be tested without a server, a timer or a model.
import { ACTIONS, CONFIG } from "./config.js";
import {
  distance,
  isWalkable,
  propRadius,
  resolveMove,
} from "./physics.js";
import { nearestSeenProp } from "./perception.js";

function walkSpeed(action) {
  return action === "explore"
    ? CONFIG.world.exploreSpeed
    : CONFIG.world.walkSpeed;
}

function pathClear(world, fromX, fromZ, toX, toZ, radius, level = 0) {
  const span = distance(fromX, fromZ, toX, toZ);
  const steps = Math.max(1, Math.ceil(span / 0.6));
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const x = fromX + (toX - fromX) * t;
    const z = fromZ + (toZ - fromZ) * t;
    if (!isWalkable(world, x, z, radius, level)) return false;
  }
  return true;
}

// A free destination with no landmark attached. He picks a direction and a
// distance, then accepts it only if the whole straight path is walkable. This
// is what "explore" means before he has seen the world.
export function wanderPoint(world, body, options = {}) {
  if (!world || !body) return null;
  const rng = options.rng || Math.random;
  const min = CONFIG.world.wander.minDistance;
  const max = Math.max(
    min,
    options.maxDistance ||
      (options.action === "explore"
        ? CONFIG.world.wander.exploreMaxDistance
        : CONFIG.world.wander.maxDistance),
  );
  const level = Number(body.level) || 0;
  for (let i = 0; i < CONFIG.world.wander.tries; i += 1) {
    const angle = rng() * Math.PI * 2;
    const d = min + rng() * (max - min);
    const x = body.x + Math.sin(angle) * d;
    const z = body.z + Math.cos(angle) * d;
    if (!isWalkable(world, x, z, CONFIG.world.bodyRadius, level)) continue;
    if (!pathClear(world, body.x, body.z, x, z, CONFIG.world.bodyRadius, level)) {
      continue;
    }
    return {
      kind: "wander",
      id: "",
      target: "somewhere",
      x,
      z,
      gap: 0,
    };
  }
  return null;
}

function knownTargetFor(state, world, tag) {
  const prop = nearestSeenProp(state, world, tag);
  if (!prop) return null;
  return {
    kind: "tag",
    tag,
    id: prop.id,
    x: prop.at.x,
    z: prop.at.z,
    gap: Math.max(0.4, propRadius(prop) + 0.55),
    prop,
  };
}

/**
 * Turn a committed decision into a place to walk to. Returns null for actions
 * that do not travel, unknown targets and wasted turns. The effect itself is
 * still applied by the scorer; arrival only changes the pose and lets
 * perception see that the body really got there.
 */
export function beginTravel(state, world, decision, overridePoint = null) {
  const spec = ACTIONS[decision.action];
  if (!world || !spec?.travel || decision.wasted) return null;

  const point =
    overridePoint ||
    (spec.wander
      ? wanderPoint(world, state.body, { action: decision.action })
      : knownTargetFor(state, world, spec.place || decision.target));
  if (!point || point.air) return null;

  const goal = {
    kind: point.kind || "point",
    id: point.id || "",
    target: decision.target || "",
    action: decision.action,
    x: point.x,
    z: point.z,
    gap: Math.max(0, point.gap || 0),
    speed: walkSpeed(decision.action),
    startedAt: Date.now(),
  };
  state.goal = goal;
  state.phase = "moving";
  state.body.stuck = 0;
  return goal;
}

/**
 * One fixed-step update. Returns true when the goal was reached or abandoned,
 * so the caller can emit a motion frame and reset the pose clock.
 */
export function stepBody(state, world, dt) {
  const body = state.body;
  const goal = state.goal;
  if (!goal) {
    body.speed = 0;
    return false;
  }

  const dx = goal.x - body.x;
  const dz = goal.z - body.z;
  const dist = Math.hypot(dx, dz);
  const remain = dist - (goal.gap || 0);
  if (remain <= CONFIG.world.arriveEpsilon) {
    body.x = goal.x - (dx / (dist || 1)) * (goal.gap || 0);
    body.z = goal.z - (dz / (dist || 1)) * (goal.gap || 0);
    body.speed = 0;
    body.stuck = 0;
    state.goal = null;
    state.phase = "acting";
    state.arrivedAt = Date.now();
    return true;
  }

  const step = Math.min(remain, Math.max(0.001, goal.speed) * dt);
  const proposedX = body.x + (dx / dist) * step;
  const proposedZ = body.z + (dz / dist) * step;
  const moved = resolveMove(
    world,
    body.x,
    body.z,
    proposedX,
    proposedZ,
    CONFIG.world.bodyRadius,
    Number(body.level) || 0,
  );
  const travelled = distance(body.x, body.z, moved.x, moved.z);

  body.x = moved.x;
  body.z = moved.z;
  body.heading = Math.atan2(dx, dz);
  body.speed = travelled / Math.max(dt, 1e-6);

  if (travelled < 0.001) {
    body.stuck += 1;
    if (body.stuck > 30) {
      // Give up on an unreachable target instead of grinding into a collider
      // forever. The next thought can choose something else.
      body.stuck = 0;
      body.speed = 0;
      state.goal = null;
      state.phase = "acting";
      state.arrivedAt = Date.now();
      return true;
    }
  } else {
    body.stuck = 0;
  }
  return false;
}

export function motionFrame(state, seq) {
  return {
    seq,
    at: Date.now(),
    body: {
      x: state.body.x,
      z: state.body.z,
      heading: state.body.heading,
      speed: state.body.speed,
      level: Number(state.body.level) || 0,
    },
    goal: state.goal ? { x: state.goal.x, z: state.goal.z } : null,
    phase: state.phase,
    action: state.current?.action || "",
  };
}

// A cheap change key: rounded enough that floating-point noise does not emit
// ten frames a second while the body is resting.
export function motionKey(state) {
  const body = state.body;
  return [
    state.phase,
    state.current?.action || "",
    body.level || 0,
    body.x.toFixed(3),
    body.z.toFixed(3),
    body.heading.toFixed(3),
    body.speed.toFixed(2),
    state.goal ? `${state.goal.x.toFixed(2)},${state.goal.z.toFixed(2)}` : "",
  ].join("|");
}

/**
 * Stair houses and doors teleport the body between levels. A portal fires when
 * the body stands inside its trigger circle; a short cooldown stops the
 * destination from bouncing straight back out.
 */
export function stepPortals(state, world, now = Date.now()) {
  const portals = world?.portals || [];
  if (!portals.length) return null;
  const body = state.body;
  if ((body.portalCooldownUntil || 0) > now) return null;
  const level = Number(body.level) || 0;
  for (const portal of portals) {
    if ((Number(portal.level) || 0) !== level) continue;
    if (distance(body.x, body.z, portal.at.x, portal.at.z) > portal.r) continue;
    body.x = portal.to.x;
    body.z = portal.to.z;
    body.level = Number(portal.to.level) || 0;
    body.speed = 0;
    body.stuck = 0;
    body.portalCooldownUntil = now + 2500;
    if (state.goal) {
      state.goal = null;
      state.phase = "acting";
      state.arrivedAt = now;
    }
    return portal;
  }
  return null;
}
