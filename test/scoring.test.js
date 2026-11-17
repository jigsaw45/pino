import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../src/config.js";
import { driftEnergy, scoreDecision } from "../src/scoring.js";

function base() {
  return {
    emotions: {
      joy: 0.5,
      boredom: 0.5,
      anxiety: 0.5,
      loneliness: 0.5,
      anger: 0.5,
    },
    energy: 0.6,
    needs: { hunger: 0.2, rest: 0.2, curiosity: 0.2 },
    body: { x: 0, z: 0, heading: 0, speed: 0 },
    clockMinutes: 8 * 60,
    seen: { a: 1 },
    wants: [],
    inventory: { berry: 0 },
    reading: null,
    wonder: null,
    focusOffering: null,
    log: [],
  };
}

function commit(state, decision, now = 0) {
  const result = scoreDecision(state, decision, now);
  return { ...state, ...result };
}

test("looking at different things stays a positive, varied run", () => {
  let state = base();
  const targets = ["window", "tree", "rock", "fence"];
  for (const [index, target] of targets.entries()) {
    const result = scoreDecision(
      state,
      { action: "look", target, feeling: "calm" },
      index,
    );
    assert.equal(result.entry.rut, false, `${target} was treated as a rut`);
    assert.ok(
      result.entry.rawMoodDelta > 0,
      `${target} did not earn a positive reward`,
    );
    state = { ...state, ...result };
  }
});

test("the same exact thing with nothing changed turns negative after a grace repeat", () => {
  let state = base();
  const first = scoreDecision(
    state,
    { action: "look", target: "window", feeling: "calm" },
    0,
  );
  assert.ok(first.entry.rawMoodDelta > 0);
  state = { ...state, ...first };

  const second = scoreDecision(
    state,
    { action: "look", target: "window", feeling: "calm" },
    1,
  );
  assert.equal(second.entry.rawMoodDelta, 0);
  assert.equal(second.entry.rut, false);
  state = { ...state, ...second };

  const third = scoreDecision(
    state,
    { action: "look", target: "window", feeling: "calm" },
    2,
  );
  assert.equal(third.entry.rut, true);
  assert.ok(third.entry.rawMoodDelta < 0);
  assert.ok(third.entry.moodDelta < 0);
});

test("the same action after the world changed is not a rut", () => {
  let state = base();
  state = commit(state, { action: "look", target: "window", feeling: "calm" });
  state = { ...state, body: { ...state.body, x: 2 } };
  const moved = scoreDecision(
    state,
    { action: "look", target: "window", feeling: "calm" },
    1,
  );
  assert.equal(moved.entry.rut, false);
  assert.ok(moved.entry.rawMoodDelta > 0);
});

test("two walks in different directions are not the same rut", () => {
  let state = base();
  const first = scoreDecision(
    state,
    { action: "walk", target: "somewhere", rutKey: "walk|2,3", feeling: "calm" },
    0,
  );
  assert.ok(first.entry.rawMoodDelta > 0);
  state = { ...state, ...first };
  const second = scoreDecision(
    state,
    { action: "walk", target: "somewhere", rutKey: "walk|-4,1", feeling: "calm" },
    1,
  );
  assert.equal(second.entry.rut, false);
  assert.ok(second.entry.rawMoodDelta > 0);
});

test("a setback weighs more than a win", () => {
  const state = base();
  const win = scoreDecision(
    state,
    { action: "look", target: "window", feeling: "calm" },
    0,
  );
  const setback = scoreDecision(
    base(),
    { action: "look", target: "window", feeling: "calm", wasted: true },
    0,
  );
  assert.ok(Math.abs(setback.entry.rawMoodDelta) > Math.abs(win.entry.rawMoodDelta) * 5);
  assert.equal(
    setback.entry.rawMoodDelta,
    -CONFIG.boost * CONFIG.setbackWeight,
  );
});

test("energy fades toward the baseline instead of only draining", () => {
  assert.ok(driftEnergy(0, 1) > 0);
  assert.ok(driftEnergy(1, 1) < 1);
  const low = driftEnergy(0.1, 10);
  assert.ok(low > driftEnergy(0.1, 1));
});
