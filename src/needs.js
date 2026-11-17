// Needs and the food chain. Hunger, rest and curiosity are drives, not
// emotions; they rise with real time and gate the body tools. Forage fills an
// inventory, eat consumes it, and eating when full still costs the berry
// without granting a reward. Sleep is offered at night or when rest is urgent.
import { CONFIG, clamp01 } from "./config.js";
import { nearestSeenProp, seenProps } from "./perception.js";

export const NEED_ACTIONS = ["eat", "forage", "drink", "sleep", "order_food"];

export function isNight(clockMinutes) {
  const minutes = ((Number(clockMinutes) || 0) % 1440 + 1440) % 1440;
  return minutes < 6 * 60 || minutes >= 21 * 60;
}

export function ensureHarvest(state, world) {
  if (!state.harvest || typeof state.harvest !== "object") state.harvest = {};
  for (const prop of world?.props || []) {
    if (!prop.harvest) continue;
    const existing = state.harvest[prop.id];
    if (!existing || typeof existing !== "object") {
      state.harvest[prop.id] = {
        stock: prop.harvest.stock,
        regrowAt: 0,
      };
      continue;
    }
    existing.stock = Math.max(
      0,
      Math.min(prop.harvest.maxStock, Math.floor(Number(existing.stock) || 0)),
    );
    existing.regrowAt = Math.max(0, Number(existing.regrowAt) || 0);
  }
}

export function tickNeeds(state, world, dt, now = Date.now()) {
  state.needs.hunger = clamp01(
    state.needs.hunger + CONFIG.needs.hungerRate * dt,
  );
  state.needs.rest = clamp01(state.needs.rest + CONFIG.needs.restRate * dt);
  state.needs.curiosity = clamp01(
    state.needs.curiosity + CONFIG.needs.curiosityRate * dt,
  );

  let changed = false;
  for (const prop of world?.props || []) {
    if (!prop.harvest) continue;
    const entry = state.harvest[prop.id];
    if (!entry) continue;
    if (entry.stock >= prop.harvest.maxStock) continue;
    if (entry.regrowAt && now < entry.regrowAt) continue;
    entry.stock += 1;
    entry.regrowAt = now + prop.harvest.regrowMs;
    changed = true;
  }
  return changed;
}

function harvestOf(state, prop) {
  const entry = state.harvest?.[prop.id];
  return entry ? Math.max(0, Number(entry.stock) || 0) : 0;
}

function nearestHarvest(state, world) {
  const bushes = seenProps(state, world).filter(
    (prop) =>
      (prop.tags || []).includes("berry-bush") && harvestOf(state, prop) > 0,
  );
  if (!bushes.length) return null;
  return bushes
    .map((prop) => ({
      prop,
      d: Math.hypot(
        prop.at.x - state.body.x,
        prop.at.z - state.body.z,
      ),
    }))
    .sort((a, b) => a.d - b.d)[0].prop;
}

export function needsOffer(state, world, now = Date.now()) {
  const berries = Math.max(0, Number(state.inventory?.berry) || 0);
  const bush = nearestHarvest(state, world);
  const puddle = nearestSeenProp(state, world, "puddle");
  const restaurant = nearestSeenProp(state, world, "restaurant");
  const canSleep =
    isNight(state.clockMinutes) || state.needs.rest > CONFIG.needs.sleepAbove;
  return {
    eat: {
      ok: berries > 0,
      targets: ["berry"],
      reason: berries > 0 ? "" : "no berries in the inventory",
    },
    forage: {
      ok:
        Boolean(bush) &&
        now - (state.lastForageAt || 0) >= CONFIG.needs.forageCooldownMs,
      targets: ["berry-bush"],
      reason: bush ? "still full from the last forage" : "no bush in sight",
    },
    drink: {
      ok:
        Boolean(puddle) &&
        now - (state.lastDrinkAt || 0) >= CONFIG.needs.drinkCooldownMs,
      targets: ["puddle"],
      reason: puddle ? "still thirsty from the last drink" : "no water in sight",
    },
    order_food: {
      ok:
        Boolean(restaurant) &&
        !state.pendingMeal &&
        (state.needs.hunger || 0) > CONFIG.needs.orderHungerAbove &&
        now - (state.lastOrderAt || 0) >= CONFIG.needs.restaurantCooldownMs,
      targets: ["restaurant"],
      reason: restaurant
        ? state.pendingMeal
          ? "already on the way to a meal"
          : state.needs.hunger > CONFIG.needs.orderHungerAbove
            ? "still full from the last meal"
            : "not hungry enough to order"
        : "no restaurant in sight",
    },
    sleep: {
      ok: canSleep,
      targets: ["bench", "ground"],
      reason: canSleep ? "" : "not tired yet",
    },
  };
}

export function availableNeedActions(state, world, now = Date.now()) {
  const offers = needsOffer(state, world, now);
  return NEED_ACTIONS.filter((action) => offers[action]?.ok);
}

// Apply the body part of a need action. Scoring still owns mood and repetition;
// this owns the inventory, needs and the conditional reward.
export function applyNeedAction(state, world, decision, now = Date.now()) {
  const action = decision.action;
  if (action === "forage") {
    if (now - (state.lastForageAt || 0) < CONFIG.needs.forageCooldownMs) {
      return { ok: false, reason: "still full from the last forage" };
    }
    const prop = nearestHarvest(state, world);
    if (!prop) return { ok: false, reason: "the bushes are bare" };
    state.harvest[prop.id].stock -= 1;
    state.harvest[prop.id].regrowAt = now + prop.harvest.regrowMs;
    state.inventory.berry = Math.max(0, Number(state.inventory.berry) || 0) + 1;
    state.lastForageAt = now;
    return {
      ok: true,
      reward: true,
      effects: { boredom: -0.03, curiosity: -0.06 },
      text: "I found a berry under the bush.",
    };
  }

  if (action === "eat") {
    const berries = Math.max(0, Number(state.inventory.berry) || 0);
    if (berries <= 0) return { ok: false, reason: "no berries to eat" };
    state.inventory.berry = berries - 1;
    const hungry = state.needs.hunger > CONFIG.needs.eatBelow;
    state.needs.hunger = clamp01(state.needs.hunger - 0.4);
    return {
      ok: true,
      reward: hungry,
      effects: hungry ? { joy: 0.03 } : {},
      energyBonus: hungry ? 0.04 : 0,
      text: hungry
        ? "The berry was worth the walk."
        : "I ate it, but I was not hungry.",
    };
  }

  if (action === "drink") {
    if (now - (state.lastDrinkAt || 0) < CONFIG.needs.drinkCooldownMs) {
      return { ok: false, reason: "still thirsty from the last drink" };
    }
    if (!nearestSeenProp(state, world, "puddle")) {
      return { ok: false, reason: "no water in sight" };
    }
    state.lastDrinkAt = now;
    state.needs.hunger = clamp01(state.needs.hunger - 0.03);
    return {
      ok: true,
      reward: true,
      effects: { joy: 0.02, anxiety: -0.01 },
      text: "The puddle tasted like the sky and a little like dirt.",
    };
  }

  if (action === "order_food") {
    if (now - (state.lastOrderAt || 0) < CONFIG.needs.restaurantCooldownMs) {
      return { ok: false, reason: "still full from the last meal" };
    }
    if (!nearestSeenProp(state, world, "restaurant")) {
      return { ok: false, reason: "no restaurant in sight" };
    }
    if ((state.needs.hunger || 0) <= CONFIG.needs.orderHungerAbove) {
      return { ok: false, reason: "not hungry enough to order" };
    }
    const food =
      String(decision.food || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 60) || "something good";
    state.lastOrderAt = now;
    state.needs.hunger = clamp01(state.needs.hunger - 0.75);
    return {
      ok: true,
      reward: true,
      effects: { joy: 0.05, boredom: -0.02 },
      energyBonus: 0.06,
      text: `I ordered ${food} at the restaurant. It was exactly what I wanted.`,
    };
  }

  if (action === "sleep") {
    const before = state.needs.rest;
    const tired = before > 0.3 || isNight(state.clockMinutes);
    state.needs.rest = clamp01(before - 0.75);
    return {
      ok: true,
      reward: tired,
      effects: tired ? { anxiety: -0.05, joy: 0.02 } : {},
      energyBonus: tired ? 0.15 : 0,
      text: tired ? "I slept for a while." : "I lay down, but I was not tired.",
    };
  }

  return { ok: false, reason: "that is not a body action" };
}

export function needsLine(state) {
  const needs = state.needs || {};
  const berries = Math.max(0, Number(state.inventory?.berry) || 0);
  return `body: hunger ${(needs.hunger || 0).toFixed(2)}, rest ${(
    needs.rest || 0
  ).toFixed(2)}, curiosity ${(needs.curiosity || 0).toFixed(2)}; berries ${berries}`;
}
