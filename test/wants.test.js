import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../src/config.js";
import { createState } from "../src/state.js";
import { fakeDecide } from "../src/brain.js";
import {
  fulfillWant,
  makeWant,
  setWant,
  tickWant,
  wantFor,
  wantLine,
  wantMatches,
} from "../src/wants.js";

function fresh() {
  const state = createState(1000);
  state.want = null;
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

test("a want is first person and can be replaced with history", () => {
  const state = fresh();
  const first = setWant(
    state,
    { text: "I want a blue ribbon.", keywords: ["ribbon"] },
    1000,
  );
  assert.equal(first.text, "I want a blue ribbon.");
  assert.equal(state.want.text, first.text);

  const second = setWant(
    state,
    { text: "I want someone to sit with me." },
    2000,
  );
  assert.equal(state.want.text, second.text);
  assert.equal(state.wantHistory.length, 1);
  assert.equal(state.wantHistory[0].text, first.text);
  assert.equal(state.wantHistory[0].replaced, true);
});

test("wants expire and move to history", () => {
  const state = fresh();
  setWant(state, { text: "I want to know what is beyond the fence." }, 0);
  assert.equal(tickWant(state, CONFIG.want.ttlMs - 1), false);
  assert.equal(tickWant(state, CONFIG.want.ttlMs + 1), true);
  assert.equal(state.want, null);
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
});

test("fulfilling a want clears it, records it and lifts joy", () => {
  const state = fresh();
  setWant(state, { text: "I want a blue ribbon.", keywords: ["ribbon"] }, 0);
  const before = state.emotions.joy;
  const fulfilled = fulfillWant(
    state,
    { text: "a blue ribbon for you", by: "v-testvisitor-01" },
    5000,
  );
  assert.ok(fulfilled);
  assert.equal(state.want, null);
  assert.equal(state.wantHistory.at(-1).fulfilled, true);
  assert.equal(state.wantHistory.at(-1).fulfilledBy, "v-testvisitor-01");
  assert.ok(state.emotions.joy > before);
});

test("a non-matching kept offering does not fulfil the want", () => {
  const state = fresh();
  setWant(state, { text: "I want a blue ribbon.", keywords: ["ribbon"] }, 0);
  assert.equal(
    fulfillWant(state, { text: "a smooth stone" }, 5000),
    null,
  );
  assert.ok(state.want);
});

test("the fake brain asks from the loudest need", () => {
  const state = fresh();
  state.needs.hunger = 0.8;
  assert.equal(wantFor(state).about, "food");
  state.needs.hunger = 0.1;
  state.emotions.loneliness = 0.8;
  assert.equal(wantFor(state).about, "company");
  state.emotions.loneliness = 0.1;
  state.needs.curiosity = 0.8;
  assert.equal(wantFor(state).about, "fence");
});

test("the fake brain leaves a fresh want alone but replaces a stale one", () => {
  const state = fresh();
  state.needs.hunger = 0.8;
  const now = 10 * 60 * 1000;
  state.want = {
    text: "I want to know what is beyond the fence.",
    about: "fence",
    keywords: ["fence"],
    at: now,
    fulfilledAt: 0,
  };

  const original = Math.random;
  Math.random = () => 0;
  try {
    assert.equal(fakeDecide(state, now).want, "");
    state.want.at = now - CONFIG.want.replaceAfterMs - 1;
    assert.equal(fakeDecide(state, now).want, "I want something to eat.");
  } finally {
    Math.random = original;
  }
});

test("wantLine is prompt-safe and names the request", () => {
  const state = fresh();
  setWant(state, { text: "I want a quiet place." }, 0);
  assert.match(wantLine(state), /you want: I want a quiet place/);
  state.want = null;
  assert.match(wantLine(state), /do not want anything/);
});
