import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { CONFIG } from "../src/config.js";
import { createState } from "../src/state.js";
import { markSeen } from "../src/perception.js";
import { validateWorld } from "../src/world-manifest.js";
import {
  applyNeedAction,
  availableNeedActions,
  ensureHarvest,
  isNight,
  needsOffer,
  tickNeeds,
} from "../src/needs.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const world = validateWorld(
  JSON.parse(readFileSync(join(root, "world", "world.json"), "utf8")),
);

function fresh(now = 1000) {
  const state = createState(now);
  state.body.x = world.spawn.x;
  state.body.z = world.spawn.z;
  state.clockMinutes = 12 * 60;
  state.needs = { hunger: 0.3, rest: 0.2, curiosity: 0.4 };
  state.inventory = { berry: 0 };
  state.harvest = {};
  state.lastForageAt = 0;
  state.lastDrinkAt = 0;
  ensureHarvest(state, world);
  markSeen(state, world, now);
  // The berry bush stands in the Hollow, beyond sight of the plaza spawn.
  // These tests exercise the food tools directly, so mark it seen.
  state.seen["bush-1"] = now;
  return state;
}

test("harvest state starts from the manifest and regrows", () => {
  const state = fresh();
  const bush = world.props.find((prop) => prop.id === "bush-1");
  assert.equal(state.harvest[bush.id].stock, bush.harvest.stock);
  state.harvest[bush.id].stock = 0;
  state.harvest[bush.id].regrowAt = 0;
  const before = state.harvest[bush.id].stock;
  tickNeeds(state, world, 1, 1000);
  assert.ok(state.harvest[bush.id].stock > before);
});

test("needs rise with time and clamp at one", () => {
  const state = fresh();
  tickNeeds(state, world, 600, 1000);
  assert.ok(state.needs.hunger > 0.3);
  assert.ok(state.needs.rest > 0.2);
  assert.ok(state.needs.curiosity > 0.4);
  tickNeeds(state, world, 100000, 2000);
  assert.equal(state.needs.hunger, 1);
  assert.equal(state.needs.rest, 1);
  assert.equal(state.needs.curiosity, 1);
});

test("food tools are offered only when they can run", () => {
  const state = fresh(100000);
  const empty = needsOffer(state, world, 100000);
  assert.equal(empty.eat.ok, false);
  assert.equal(empty.forage.ok, true);

  state.inventory.berry = 1;
  const withBerry = needsOffer(state, world, 100000);
  assert.equal(withBerry.eat.ok, true);

  state.lastForageAt = 100000;
  assert.equal(needsOffer(state, world, 100000).forage.ok, false);
});

test("forage takes a berry from a bush and fills the inventory", () => {
  const state = fresh(100000);
  const result = applyNeedAction(state, world, { action: "forage" }, 100000);
  assert.equal(result.ok, true);
  assert.equal(state.inventory.berry, 1);
  const total = Object.values(state.harvest).reduce(
    (sum, entry) => sum + entry.stock,
    0,
  );
  assert.equal(total, 5, "one berry was taken from the six starting stock");
});

test("eating when hungry rewards, eating when full consumes without reward", () => {
  const hungry = fresh(100000);
  hungry.inventory.berry = 1;
  hungry.needs.hunger = 0.8;
  const fed = applyNeedAction(hungry, world, { action: "eat" }, 100000);
  assert.equal(fed.ok, true);
  assert.equal(fed.reward, true);
  assert.equal(hungry.inventory.berry, 0);
  assert.ok(hungry.needs.hunger < 0.5);

  const full = fresh(100000);
  full.inventory.berry = 1;
  full.needs.hunger = CONFIG.needs.eatBelow - 0.05;
  const ate = applyNeedAction(full, world, { action: "eat" }, 100000);
  assert.equal(ate.ok, true);
  assert.equal(ate.reward, false);
  assert.equal(full.inventory.berry, 0, "the berry is still consumed");
});

test("eating with no berries is refused", () => {
  const state = fresh(100000);
  const result = applyNeedAction(state, world, { action: "eat" }, 100000);
  assert.equal(result.ok, false);
  assert.match(result.reason, /no berries/);
});

test("drink and sleep respect their cooldowns and conditions", () => {
  const state = fresh(100000);
  const drink = applyNeedAction(state, world, { action: "drink" }, 100000);
  assert.equal(drink.ok, true);
  const again = applyNeedAction(state, world, { action: "drink" }, 100000);
  assert.equal(again.ok, false);

  state.needs.rest = 0.2;
  state.clockMinutes = 12 * 60;
  const day = needsOffer(state, world, 200000);
  assert.equal(day.sleep.ok, false);

  state.clockMinutes = 23 * 60;
  const night = needsOffer(state, world, 200000);
  assert.equal(night.sleep.ok, true);
  const slept = applyNeedAction(state, world, { action: "sleep" }, 200000);
  assert.equal(slept.ok, true);
  assert.equal(slept.reward, true);
  assert.ok(state.needs.rest < 0.1);
});

test("availableNeedActions mirrors the offers", () => {
  const state = fresh(100000);
  state.inventory.berry = 1;
  const actions = availableNeedActions(state, world, 100000);
  assert.ok(actions.includes("eat"));
  assert.ok(actions.includes("forage"));
  assert.ok(!actions.includes("sleep"));
});

test("the restaurant serves any food when he is hungry and has seen it", () => {
  const state = fresh(100000);
  state.needs.hunger = 0.82;
  state.seen["restaurant-1"] = 1;
  const offer = needsOffer(state, world, 100000);
  assert.equal(offer.order_food.ok, true);
  assert.deepEqual(offer.order_food.targets, ["restaurant"]);

  const result = applyNeedAction(
    state,
    world,
    { action: "order_food", food: "a bowl of ramen" },
    100000,
  );
  assert.equal(result.ok, true);
  assert.match(result.text, /ramen/);
  assert.ok(state.needs.hunger < 0.2);
  assert.equal(state.lastOrderAt, 100000);

  const again = applyNeedAction(
    state,
    world,
    { action: "order_food", food: "pancakes" },
    110000,
  );
  assert.equal(again.ok, false);
});

test("the restaurant is not offered when it has not been seen", () => {
  const state = fresh(100000);
  state.needs.hunger = 0.9;
  delete state.seen["restaurant-1"];
  assert.equal(needsOffer(state, world, 100000).order_food.ok, false);
});

test("night is the dark part of the in-world clock", () => {
  assert.equal(isNight(0), true);
  assert.equal(isNight(5 * 60), true);
  assert.equal(isNight(7 * 60), false);
  assert.equal(isNight(20 * 60), false);
  assert.equal(isNight(22 * 60), true);
});
