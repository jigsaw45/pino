import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../src/config.js";
import { createState } from "../src/state.js";
import { fakeDecide } from "../src/brain.js";
import {
  addWant,
  canAddWant,
  completeWant,
  fulfillWant,
  makeWant,
  tickWants,
  wantFor,
  wantLine,
  wantMatches,
} from "../src/wants.js";

function fresh() {
  const state = createState(1000);
  state.wants = [];
  state.wantHistory = [];
  state.lastWantAt = 0;
  state.needs = { hunger: 0.2, rest: 0.2, curiosity: 0.2 };
  state.emotions = {
    joy: 0.4,
    boredom: 0.3,
    anxiety: 0.3,
    loneliness: 0.3,
    anger: 0.2,
  };
  return state;
}

test("a want is cleaned into a specific desire with its reason", () => {
  const state = fresh();
  const want = addWant(
    state,
    {
      text: "I want a new feature that allows me to walk on water -- because it would be amazing to cross the pond",
      kind: "world",
    },
    1000,
  );
  assert.equal(want.text, "I want to walk on water");
  assert.equal(want.why, "it would be amazing to cross the pond");
  assert.equal(want.kind, "world");
  assert.equal(state.wants.length, 1);
  assert.equal(state.lastWantAt, 1000);
});

test("a bare phrase from a small model is turned into a first-person want", () => {
  assert.equal(
    makeWant({ text: "get some new seeds for my garden." }, 0).text,
    "I want to get some new seeds for my garden.",
  );
  assert.equal(
    makeWant({ text: "new seeds for my garden" }, 0).text,
    "I want new seeds for my garden",
  );
  assert.equal(
    makeWant({ text: "I want join a Creative Community of Writers" }, 0).text,
    "I want to join a Creative Community of Writers",
  );
});

test("one new want per day, but unresolved wants stack", () => {
  const state = fresh();
  addWant(state, { text: "I want to walk on water", why: "The pond looks close." }, 1000);
  assert.equal(canAddWant(state, 1000 + 60 * 60 * 1000), false);
  assert.equal(
    addWant(state, { text: "I want a red kite", why: "The sky is empty." }, 1000 + 60 * 60 * 1000),
    null,
  );
  assert.equal(state.wants.length, 1);

  const next = addWant(
    state,
    { text: "I want a red kite", why: "The sky is empty." },
    1000 + CONFIG.want.everyMs + 1,
  );
  assert.ok(next);
  assert.equal(state.wants.length, 2);
  assert.equal(state.wants[0].text, "I want to walk on water");
  assert.equal(state.wants[1].text, "I want a red kite");
});

test("a want already in recent history is not repeated", () => {
  const state = fresh();
  addWant(state, { text: "I want to walk on water", why: "The pond." }, 1000);
  fulfillWant(state, { text: "walk on water" }, 2000);
  assert.equal(state.wants.length, 0);
  const repeat = addWant(
    state,
    { text: "I want to walk on water", why: "Still the pond." },
    1000 + CONFIG.want.everyMs + 1,
  );
  assert.equal(repeat, null);
  assert.equal(state.wants.length, 0);
});

test("vague model text is rejected", () => {
  const state = fresh();
  assert.equal(makeWant({ text: "nothing" }, 0), null);
  assert.equal(makeWant({ text: "a new feature or object in the world" }, 0), null);
  assert.equal(
    makeWant({ text: "I want a meal that exists in the food field" }, 0),
    null,
  );
  assert.equal(makeWant({ text: "I want two things" }, 0), null);
  assert.equal(
    makeWant({ text: "it's been a while since I've had any real excitement" }, 0),
    null,
  );
  assert.equal(state.wants.length, 0);
});

test("wants expire after a real day", () => {
  const state = fresh();
  addWant(state, { text: "I want to know what is beyond the fence." }, 0);
  assert.equal(tickWants(state, CONFIG.want.ttlMs - 1), false);
  assert.equal(tickWants(state, CONFIG.want.ttlMs + 1), true);
  assert.equal(state.wants.length, 0);
  assert.equal(state.wantHistory.at(-1).expired, true);
});

test("matching uses keywords and the subject", () => {
  const want = makeWant(
    { text: "I want something warm to eat.", about: "food", keywords: ["berry"] },
    0,
  );
  assert.equal(wantMatches(want, "a handful of berries"), true);
  assert.equal(wantMatches(want, "a blue ribbon"), false);
  assert.equal(wantMatches({ ...want, keywords: [], about: "food" }, "some food"), true);
});

test("fulfilling the want clears it and lifts joy", () => {
  const state = fresh();
  addWant(state, { text: "I want a blue ribbon.", keywords: ["ribbon"] }, 0);
  const before = state.emotions.joy;
  const fulfilled = fulfillWant(
    state,
    { text: "a blue ribbon for you", by: "v-testvisitor-01" },
    5000,
  );
  assert.ok(fulfilled);
  assert.equal(state.wants.length, 0);
  assert.equal(state.wantHistory.at(-1).fulfilled, true);
  assert.equal(state.wantHistory.at(-1).fulfilledBy, "v-testvisitor-01");
  assert.ok(state.emotions.joy > before);
});

test("the fake brain asks from the loudest need, with a reason and kind", () => {
  const state = fresh();
  state.needs.hunger = 0.8;
  const food = wantFor(state);
  assert.equal(food.about, "food");
  assert.ok(food.why.length > 5);
  assert.ok(food.kind);
  state.needs.hunger = 0.1;
  state.emotions.loneliness = 0.8;
  assert.equal(wantFor(state).about, "company");
  state.emotions.loneliness = 0.1;
  state.needs.curiosity = 0.8;
  assert.equal(wantFor(state).about, "fence");
});

test("the fake brain only asks while today's want is open", () => {
  const state = fresh();
  state.needs.hunger = 0.8;
  const now = 10 * 60 * 1000;
  const original = Math.random;
  Math.random = () => 0;
  try {
    const decision = fakeDecide(state, now);
    assert.equal(decision.wants.length, 1);
    assert.equal(decision.wants[0].text, "I want a bowl of something warm to eat.");
    addWant(state, decision.wants[0], now);
    assert.deepEqual(fakeDecide(state, now).wants, []);
  } finally {
    Math.random = original;
  }
});

test("resolving a want records the note and leaves the other wants active", () => {
  const state = fresh();
  addWant(state, { text: "I want to walk on water", why: "The pond." }, 1000);
  addWant(
    state,
    { text: "I want a red kite", why: "The sky." },
    1000 + CONFIG.want.everyMs + 1,
  );
  const done = completeWant(
    state,
    { id: state.wants[0].id, note: "Someone built a little bridge over the pond.", by: "a visitor" },
    2000,
  );
  assert.ok(done);
  assert.equal(state.wants.length, 1);
  assert.equal(state.wants[0].text, "I want a red kite");
  assert.equal(state.wantHistory.at(-1).fulfilled, true);
  assert.match(state.wantHistory.at(-1).resolution, /bridge/);
});

test("the active shelf is capped", () => {
  const state = fresh();
  for (let i = 0; i < CONFIG.want.maxActive; i += 1) {
    addWant(
      state,
      { text: `I want a numbered stone ${i}` },
      1000 + i * CONFIG.want.everyMs,
    );
  }
  assert.equal(state.wants.length, CONFIG.want.maxActive);
  assert.equal(
    addWant(
      state,
      { text: "I want one more numbered stone" },
      1000 + (CONFIG.want.maxActive + 1) * CONFIG.want.everyMs,
    ),
    null,
  );
});

test("wantLine explains the once-a-day rule", () => {
  const state = fresh();
  assert.match(wantLine(state, 1000), /one new want/);
  addWant(
    state,
    { text: "I want a quiet place.", why: "The yard is loud today.", kind: "world" },
    1000,
  );
  const line = wantLine(state, 2000);
  assert.match(line, /cannot add another until tomorrow/);
  assert.match(line, /I want a quiet place/);
  const tomorrow = wantLine(state, CONFIG.want.everyMs + 2000);
  assert.match(tomorrow, /one new want is still open/);
  assert.match(tomorrow, /still carrying/);
  state.wants = [];
  assert.match(wantLine(state, 2000), /cannot add another until tomorrow/);
});
