import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../src/config.js";
import { createState } from "../src/state.js";
import { fakeDecide } from "../src/brain.js";
import {
  addWant,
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

test("wants are a list, and a repeated want refreshes instead of duplicating", () => {
  const state = fresh();
  const first = addWant(
    state,
    {
      text: "I want a blue ribbon.",
      why: "It would look good on the fence.",
      kind: "object",
      keywords: ["ribbon"],
    },
    1000,
  );
  assert.equal(state.wants.length, 1);
  assert.equal(state.wants[0].text, first.text);
  assert.equal(state.wants[0].why, "It would look good on the fence.");
  assert.equal(state.wants[0].kind, "object");

  const again = addWant(
    state,
    { text: "I want a blue ribbon.", why: "I keep thinking about the colour.", kind: "object" },
    2000,
  );
  assert.equal(state.wants.length, 1);
  assert.equal(again.why, "I keep thinking about the colour.");

  addWant(state, { text: "I want somewhere quiet to sleep.", why: "The ground is cold.", kind: "world" }, 3000);
  assert.equal(state.wants.length, 2);
  assert.equal(state.wantHistory.length, 0);
});

test("the active list is capped and the oldest want goes to history", () => {
  const state = fresh();
  for (let i = 0; i < CONFIG.want.maxActive + 1; i += 1) {
    addWant(state, { text: `I want specific thing ${i}.` }, 1000 + i);
  }
  assert.equal(state.wants.length, CONFIG.want.maxActive);
  assert.ok(!state.wants.some((want) => want.text === "I want specific thing 0."));
  assert.equal(state.wantHistory.at(-1).replaced, true);
});

test("wants expire and move to history", () => {
  const state = fresh();
  addWant(state, { text: "I want to know what is beyond the fence." }, 0);
  assert.equal(tickWants(state, CONFIG.want.ttlMs - 1), false);
  assert.equal(tickWants(state, CONFIG.want.ttlMs + 1), true);
  assert.equal(state.wants.length, 0);
  assert.equal(state.wantHistory.at(-1).expired, true);
});

test("matching uses keywords and the subject", () => {
  const want = makeWant(
    { text: "I want something to eat.", about: "food", keywords: ["berry"] },
    0,
  );
  assert.equal(wantMatches(want, "a handful of berries"), true);
  assert.equal(wantMatches(want, "a blue ribbon"), false);
  assert.equal(wantMatches({ ...want, keywords: [], about: "food" }, "some food"), true);
  assert.equal(makeWant({ text: "nothing" }, 0), null);
  assert.equal(makeWant({ text: "a new feature or object in the world" }, 0), null);
});

test("fulfilling one want removes only that want and lifts joy", () => {
  const state = fresh();
  addWant(state, { text: "I want a blue ribbon.", keywords: ["ribbon"] }, 0);
  addWant(state, { text: "I want a smooth stone.", keywords: ["stone"] }, 0);
  const before = state.emotions.joy;
  const fulfilled = fulfillWant(
    state,
    { text: "a blue ribbon for you", by: "v-testvisitor-01" },
    5000,
  );
  assert.ok(fulfilled);
  assert.equal(fulfilled.text, "I want a blue ribbon.");
  assert.equal(state.wants.length, 1);
  assert.equal(state.wants[0].text, "I want a smooth stone.");
  assert.equal(state.wantHistory.at(-1).fulfilled, true);
  assert.equal(state.wantHistory.at(-1).fulfilledBy, "v-testvisitor-01");
  assert.ok(state.emotions.joy > before);
});

test("a non-matching kept offering leaves the list alone", () => {
  const state = fresh();
  addWant(state, { text: "I want a blue ribbon.", keywords: ["ribbon"] }, 0);
  assert.equal(
    fulfillWant(state, { text: "a smooth stone" }, 5000),
    null,
  );
  assert.equal(state.wants.length, 1);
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

test("the fake brain only asks while the list has room", () => {
  const state = fresh();
  state.needs.hunger = 0.8;
  const now = 10 * 60 * 1000;
  const original = Math.random;
  Math.random = () => 0;
  try {
    const decision = fakeDecide(state, now);
    assert.equal(decision.wants.length, 1);
    assert.equal(decision.wants[0].text, "I want a bowl of something warm to eat.");
    for (let i = 0; i < CONFIG.want.maxActive; i += 1) {
      addWant(state, { text: `I want a listed thing ${i}.` }, now);
    }
    assert.deepEqual(fakeDecide(state, now).wants, []);
  } finally {
    Math.random = original;
  }
});

test("wantLine lists every want with its reason", () => {
  const state = fresh();
  addWant(
    state,
    { text: "I want a quiet place.", why: "The yard is loud today.", kind: "world" },
    0,
  );
  const line = wantLine(state);
  assert.match(line, /I want a quiet place/);
  assert.match(line, /because The yard is loud today/);
  assert.match(line, /\[world\]/);
  state.wants = [];
  assert.match(wantLine(state), /do not want anything/);
});
