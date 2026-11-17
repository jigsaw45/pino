// Offerings: the replacement for chat. A visitor leaves a sentence, it spawns
// somewhere in the world, and the creature has to come across it before it can
// decide whether to keep it.
//
// This module owns the two stores, the four-state machine and the standing
// ladder. The judge (the model call) lives in src/judge.js so the state machine
// stays testable without a model.
import { CONFIG } from "./config.js";
import { addMemory } from "./memory.js";
import { fulfillWant } from "./wants.js";
import { distance } from "./physics.js";
import { readJson, writeJson } from "./persist.js";
import { offeringSpot } from "./world-manifest.js";

export const OFFERING_STATES = ["waiting", "noticed", "kept", "let_go"];
export const VISITOR_COOKIE = "pino_v";
export const TIER_COLORS = {
  new: "#9aa3b2",
  known: "#5b7cfa",
  familiar: "#8b6cff",
  own: "#f7a83c",
};

const OFFERING_ID = /^o-[a-z0-9]{3,12}-[a-z0-9]{3,8}$/;
const VISITOR_ID = /^v-[a-z0-9]{6,20}-[a-z0-9]{2,8}$/;
const MAX_OFFERINGS = 400;

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clockDay(now) {
  const date = new Date(now);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function cleanText(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, CONFIG.offering.textMax);
}

function newId(prefix, now) {
  const stamp = now.toString(36).slice(-5).padStart(3, "0");
  const random = Math.random().toString(36).slice(2, 7).padEnd(3, "0");
  return `${prefix}-${stamp}-${random}`;
}

export function newVisitorId(now = Date.now()) {
  return `v-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/* --------------------------------------------------------------- standing -- */

export function tierOf(kept) {
  const count = Math.max(0, Math.floor(finite(kept, 0)));
  if (count >= CONFIG.offering.standing[3]) {
    return {
      key: "own",
      name: "one of his own",
      from: CONFIG.offering.standing[3],
      nextAt: null,
    };
  }
  if (count >= CONFIG.offering.standing[2]) {
    return {
      key: "familiar",
      name: "a familiar face",
      from: CONFIG.offering.standing[2],
      nextAt: CONFIG.offering.standing[3],
    };
  }
  if (count >= CONFIG.offering.standing[1]) {
    return {
      key: "known",
      name: "someone he knows",
      from: CONFIG.offering.standing[1],
      nextAt: CONFIG.offering.standing[2],
    };
  }
  return {
    key: "new",
    name: "a new face",
    from: 0,
    nextAt: CONFIG.offering.standing[1],
  };
}

export function capFor(kept) {
  const count = Math.max(0, Math.floor(finite(kept, 0)));
  if (count >= 10) return CONFIG.offering.dailyCaps[3];
  if (count >= 3) return CONFIG.offering.dailyCaps[2];
  if (count >= 1) return CONFIG.offering.dailyCaps[1];
  return CONFIG.offering.dailyCaps[0];
}

export function rollDay(visitor, now) {
  const day = clockDay(now);
  if (!visitor || visitor.day === day) return visitor;
  visitor.day = day;
  visitor.offeredToday = 0;
  return visitor;
}

export function getVisitor(stores, id, now = Date.now()) {
  const clean = String(id || "");
  if (!VISITOR_ID.test(clean)) return null;
  if (!stores.visitors[clean]) {
    stores.visitors[clean] = {
      id: clean,
      createdAt: now,
      lastAt: now,
      lastOfferAt: 0,
      kept: 0,
      offeredToday: 0,
      day: clockDay(now),
    };
  }
  const visitor = rollDay(stores.visitors[clean], now);
  visitor.lastAt = now;
  return visitor;
}

export function canOffer(stores, visitorId, now = Date.now()) {
  const visitor = getVisitor(stores, visitorId, now);
  if (!visitor) return { ok: false, reason: "unknown visitor", remaining: 0 };
  const cap = capFor(visitor.kept);
  const remaining = Math.max(0, cap - visitor.offeredToday);
  if (remaining <= 0) {
    return {
      ok: false,
      remaining: 0,
      reason: `you can leave ${cap} offering${cap === 1 ? "" : "s"} a day at your standing`,
    };
  }
  if (visitor.lastOfferAt > 0 && now - visitor.lastOfferAt < CONFIG.offering.minGapMs) {
    return { ok: false, remaining, reason: "give it a moment before the next one" };
  }
  return { ok: true, remaining, cap, visitor };
}

export function standingFor(stores, visitorId, now = Date.now()) {
  const visitor = getVisitor(stores, visitorId, now);
  if (!visitor) return null;
  const tier = tierOf(visitor.kept);
  const cap = capFor(visitor.kept);
  return {
    kept: visitor.kept,
    tier: {
      key: tier.key,
      name: tier.name,
      from: tier.from,
      nextAt: tier.nextAt,
    },
    color: TIER_COLORS[tier.key],
    cap,
    used: visitor.offeredToday,
    remaining: Math.max(0, cap - visitor.offeredToday),
    offerings: ownOfferings(stores, visitorId),
  };
}

/* ----------------------------------------------------------------- stores -- */

export function makeStores() {
  return { offerings: [], visitors: {} };
}

function normalizeOffering(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "");
  if (!OFFERING_ID.test(id)) return null;
  const state = String(raw.state || "waiting");
  if (!OFFERING_STATES.includes(state)) return null;
  const x = Number(raw.x);
  const z = Number(raw.z);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const from = String(raw.from || "");
  if (!VISITOR_ID.test(from)) return null;
  return {
    id,
    kind: "word",
    text: String(raw.text || "").slice(0, CONFIG.offering.textMax),
    imageId: "",
    from,
    at: finite(raw.at, Date.now()),
    x,
    z,
    state,
    verdict: String(raw.verdict || "").slice(0, 120),
    seenAt: finite(raw.seenAt, 0),
    keptAt: finite(raw.keptAt, 0),
    keptAtDrop: Math.max(0, Math.floor(finite(raw.keptAtDrop, 0))),
    color: String(raw.color || TIER_COLORS.new),
  };
}

export function hydrateStores(rawOfferings, rawVisitors) {
  const stores = makeStores();
  const list = Array.isArray(rawOfferings)
    ? rawOfferings
    : Array.isArray(rawOfferings?.offerings)
      ? rawOfferings.offerings
      : [];
  const seen = new Set();
  for (const item of list) {
    const offering = normalizeOffering(item);
    if (!offering || seen.has(offering.id)) continue;
    seen.add(offering.id);
    stores.offerings.push(offering);
  }
  if (stores.offerings.length > MAX_OFFERINGS) {
    stores.offerings = stores.offerings
      .sort((a, b) => a.at - b.at)
      .slice(-MAX_OFFERINGS);
  }

  const visitors = rawVisitors?.visitors || rawVisitors;
  if (visitors && typeof visitors === "object") {
    for (const [id, value] of Object.entries(visitors)) {
      if (!VISITOR_ID.test(id) || !value || typeof value !== "object") continue;
      stores.visitors[id] = {
        id,
        createdAt: finite(value.createdAt, Date.now()),
        lastAt: finite(value.lastAt, 0),
        lastOfferAt: finite(value.lastOfferAt, 0),
        kept: Math.max(0, Math.floor(finite(value.kept, 0))),
        offeredToday: Math.max(0, Math.floor(finite(value.offeredToday, 0))),
        day: typeof value.day === "string" ? value.day : clockDay(Date.now()),
      };
    }
  }
  return stores;
}

export async function loadStores(now = Date.now()) {
  const [offerings, visitors] = await Promise.all([
    readJson("offerings.json", null),
    readJson("visitors.json", null),
  ]);
  const stores = hydrateStores(offerings, visitors);
  for (const visitor of Object.values(stores.visitors)) rollDay(visitor, now);
  return stores;
}

export async function saveStores(stores) {
  await Promise.all([
    writeJson("offerings.json", {
      version: 1,
      offerings: stores.offerings,
    }),
    writeJson("visitors.json", {
      version: 1,
      visitors: stores.visitors,
    }),
  ]);
}

/* --------------------------------------------------------------- lifecycle -- */

export function createOffering({
  state,
  world,
  stores,
  visitorId,
  text,
  now = Date.now(),
  rng = Math.random,
}) {
  const clean = cleanText(text);
  if (!clean) return { ok: false, error: "write something first" };
  const lower = clean.toLowerCase();
  if ((CONFIG.offering.blocklist || []).some((word) => word && lower.includes(String(word).toLowerCase()))) {
    return { ok: false, error: "that is not something he would keep" };
  }
  const gate = canOffer(stores, visitorId, now);
  if (!gate.ok) return { ok: false, error: gate.reason, standing: standingFor(stores, visitorId, now) };

  const taken = stores.offerings
    .filter((item) => item.state === "waiting" || item.state === "noticed")
    .map((item) => ({ x: item.x, z: item.z }));
  const spot = offeringSpot(world, state.body, rng, taken, {
    minDistance: CONFIG.offering.minSpawnDistance,
    maxDistance: CONFIG.offering.maxSpawnDistance,
  });
  if (!spot) return { ok: false, error: "there is no room in the world right now" };

  const visitor = gate.visitor;
  const tier = tierOf(visitor.kept);
  const offering = {
    id: newId("o", now),
    kind: "word",
    text: clean,
    imageId: "",
    from: visitorId,
    at: now,
    x: spot.x,
    z: spot.z,
    state: "waiting",
    verdict: "",
    seenAt: 0,
    keptAt: 0,
    keptAtDrop: visitor.kept,
    color: TIER_COLORS[tier.key],
  };
  stores.offerings.push(offering);
  visitor.offeredToday += 1;
  visitor.lastOfferAt = now;
  return {
    ok: true,
    offering,
    standing: standingFor(stores, visitorId, now),
  };
}

export function ownOfferings(stores, visitorId) {
  return stores.offerings
    .filter((item) => item.from === visitorId)
    .sort((a, b) => b.at - a.at);
}

export function worldMarkers(stores, visitorId) {
  return stores.offerings
    .filter(
      (item) =>
        item.state === "kept" ||
        (item.from === visitorId &&
          (item.state === "waiting" || item.state === "noticed")),
    )
    .map((item) => ({
      id: item.id,
      x: item.x,
      z: item.z,
      state: item.state,
      kind: item.kind,
      color: item.color,
      mine: item.from === visitorId,
    }));
}

export function offeringsFor(stores, visitorId, now = Date.now()) {
  const standing = standingFor(stores, visitorId, now);
  return {
    standing,
    mine: ownOfferings(stores, visitorId),
    world: worldMarkers(stores, visitorId),
  };
}

export function removeOffering(stores, id) {
  const clean = String(id || "");
  const before = stores.offerings.length;
  stores.offerings = stores.offerings.filter((item) => item.id !== clean);
  return stores.offerings.length !== before;
}

export function focusOffering(state, stores) {
  const id = state.focusOffering?.id;
  if (!id) return null;
  return stores.offerings.find((item) => item.id === id) || null;
}

export function inspectTags(world) {
  const tags = new Set();
  for (const prop of world.props || []) {
    if (!prop.interact?.affordances?.includes("inspect")) continue;
    for (const tag of prop.tags) tags.add(tag);
  }
  return [...tags].sort();
}

/**
 * Perception is continuous: when the body enters the sense radius, the nearest
 * waiting offering becomes noticed and the brief starts offering `inspect`.
 * This function never moves the body and never calls a model.
 */
export function noticeNearby(state, world, stores, now = Date.now()) {
  const current = focusOffering(state, stores);
  if (current && (current.state === "waiting" || current.state === "noticed")) {
    state.dynamicTargets.inspect = inspectTags(world);
    state.focusOffering.distance = distance(
      state.body.x,
      state.body.z,
      current.x,
      current.z,
    );
    return current;
  }
  if (current) {
    state.focusOffering = null;
  }

  let nearest = null;
  let best = CONFIG.offering.senseRadius;
  for (const item of stores.offerings) {
    if (item.state !== "waiting") continue;
    const d = distance(state.body.x, state.body.z, item.x, item.z);
    if (d <= best) {
      best = d;
      nearest = item;
    }
  }
  if (!nearest) {
    if (state.dynamicTargets.inspect.length) state.dynamicTargets.inspect = [];
    return null;
  }

  nearest.state = "noticed";
  nearest.seenAt = now;
  state.focusOffering = {
    id: nearest.id,
    at: now,
    distance: distance(state.body.x, state.body.z, nearest.x, nearest.z),
  };
  state.dynamicTargets.inspect = inspectTags(world);
  return nearest;
}

export function offeringDistance(state, offering) {
  if (!offering) return Infinity;
  return distance(state.body.x, state.body.z, offering.x, offering.z);
}

/**
 * Apply a verdict. `kept` is the only transition that raises standing or writes
 * a memory fact. Returns the updated offering and whether memory changed.
 */
export function applyVerdict(state, stores, offeringId, verdict, now = Date.now()) {
  const offering = stores.offerings.find((item) => item.id === offeringId);
  if (!offering) return null;
  if (offering.state === "kept") return { offering, memoryAdded: false, already: true };
  const clean = verdict?.verdict === "kept" ? "kept" : "let_go";
  offering.state = clean;
  offering.verdict = String(verdict?.line || "").slice(0, 120);
  offering.keptAt = now;

  let memoryAdded = false;
  let wantFulfilled = null;
  if (clean === "kept") {
    const visitor = stores.visitors[offering.from];
    if (visitor) {
      visitor.kept += 1;
      const tier = tierOf(visitor.kept);
      offering.color = TIER_COLORS[tier.key];
    }
    if (state.memory) {
      const result = addMemory(state.memory, {
        section: "memory",
        about: "offerings",
        text: `Someone left me ${offering.text}. I kept it. I want to remember who would leave something like that.`,
        source: `offering:${offering.id}`,
        strength: 0.8,
      });
      state.memory = result.memories;
      memoryAdded = result.added;
    }
    wantFulfilled = fulfillWant(
      state,
      { text: offering.text, by: offering.from },
      now,
    );
    if (wantFulfilled && state.memory) {
      const result = addMemory(state.memory, {
        section: "memory",
        about: "offerings",
        text: `I asked for ${wantFulfilled.text
          .replace(/^I want /i, "")
          .replace(/[.!?]+$/, "")} and someone actually left it for me.`,
        source: `offering:${offering.id}`,
        strength: 0.85,
      });
      state.memory = result.memories;
      if (result.added) memoryAdded = true;
    }
  }
  return { offering, memoryAdded, wantFulfilled };
}

// Deterministic by design: the same offering and standing always produce the
// same verdict, so tests and offline demos are reproducible.
export function fakeVerdict(offering, kept = 0, salt = 0) {
  const input = `${offering?.id || ""}|${offering?.text || ""}|${salt}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const score = (hash >>> 0) % 100;
  const threshold = 55 + Math.min(20, Math.max(0, kept) * 2);
  const keep = score < threshold;
  const lines = keep
    ? [
        "I think I'll keep this.",
        "This one is mine now.",
        "It belongs here, with me.",
        "I want to remember this.",
      ]
    : [
        "Not for me.",
        "I'll leave it where it is.",
        "I don't think so.",
        "Someone else might like it.",
      ];
  return {
    verdict: keep ? "kept" : "let_go",
    line: lines[(hash >>> 0) % lines.length],
  };
}
