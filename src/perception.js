// What the creature has actually seen. He does not start with a map: a prop
// becomes a place he knows only after it enters his sight. Discovery is
// permanent for the life of the world, so wandering teaches him the district.
import { CONFIG } from "./config.js";
import { distance } from "./physics.js";

function angleDelta(a, b) {
  const full = Math.PI * 2;
  let delta = (a - b + Math.PI) % full;
  if (delta < 0) delta += full;
  return Math.abs(delta - Math.PI);
}

export function canSee(state, prop, config = CONFIG.world) {
  if (!prop?.at || !state?.body) return false;
  if ((Number(prop.level) || 0) !== (Number(state.body.level) || 0)) return false;
  const d = distance(state.body.x, state.body.z, prop.at.x, prop.at.z);
  if (d > config.sightRange) return false;
  // Close things do not need to be in front; farther things do.
  if (d <= config.sightNear) return true;
  const toProp = Math.atan2(
    prop.at.x - state.body.x,
    prop.at.z - state.body.z,
  );
  return angleDelta(toProp, Number(state.body.heading) || 0) <= config.sightHalfAngle;
}

// Record every prop in sight. Returns true only when a new prop is added, so
// the caller can mark the state dirty once instead of on every world step.
export function markSeen(state, world, now = Date.now()) {
  if (!state.seen || typeof state.seen !== "object") state.seen = {};
  if (!state.knownTags || typeof state.knownTags !== "object") {
    state.knownTags = {};
  }
  let changed = false;
  for (const prop of world?.props || []) {
    if (state.seen[prop.id]) continue;
    if (!canSee(state, prop)) continue;
    state.seen[prop.id] = now;
    for (const tag of prop.tags || []) state.knownTags[tag] = now;
    changed = true;
  }
  return changed;
}

export function rebuildKnownTags(state, world) {
  const tags = {};
  const seen = state?.seen || {};
  for (const prop of world?.props || []) {
    if (!seen[prop.id]) continue;
    for (const tag of prop.tags || []) tags[tag] = seen[prop.id];
  }
  state.knownTags = tags;
  return tags;
}

export function knownTagNames(state) {
  return Object.keys(state?.knownTags || {});
}

export function seenProps(state, world) {
  const seen = state?.seen || {};
  return (world?.props || []).filter((prop) => Boolean(seen[prop.id]));
}

export function seenTags(state, world) {
  const tags = new Set();
  for (const prop of seenProps(state, world)) {
    for (const tag of prop.tags || []) tags.add(tag);
  }
  return tags;
}

export function nearestSeenProp(state, world, tag) {
  return (
    seenProps(state, world)
      .filter((prop) => (prop.tags || []).includes(tag))
      .map((prop) => ({
        prop,
        d: distance(state.body.x, state.body.z, prop.at.x, prop.at.z),
      }))
      .sort((a, b) => a.d - b.d)[0]?.prop || null
  );
}

export function pruneSeen(state, world) {
  if (!state.seen || typeof state.seen !== "object") state.seen = {};
  const ids = new Set((world?.props || []).map((prop) => prop.id));
  for (const id of Object.keys(state.seen)) {
    if (!ids.has(id)) delete state.seen[id];
  }
  rebuildKnownTags(state, world);
}
