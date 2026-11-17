import { test } from "node:test";
import assert from "node:assert/strict";
import { advanceClock, dayPart, formatClock } from "../src/clock.js";

test("the clock advances 0.4 in-world minutes per real second", () => {
  assert.ok(Math.abs(advanceClock(0, 1) - 0.4) < 1e-9);
  assert.ok(Math.abs(advanceClock(100, 10) - 104) < 1e-9);
});

test("a full real hour wraps a whole in-world day", () => {
  assert.ok(Math.abs(advanceClock(0, 3600) % 1440) < 1e-6);
  assert.ok(Math.abs(advanceClock(300, 3600) - 300) < 1e-6);
});

test("clock labels are 12-hour and stable at boundaries", () => {
  assert.equal(formatClock(0), "12:00am");
  assert.equal(formatClock(60), "1:00am");
  assert.equal(formatClock(480), "8:00am");
  assert.equal(formatClock(720), "12:00pm");
  assert.equal(formatClock(1080), "6:00pm");
  assert.equal(formatClock(1439), "11:59pm");
  assert.equal(formatClock(1440), "12:00am");
});

test("day parts cover the whole 24 hours", () => {
  assert.equal(dayPart(0), "night");
  assert.equal(dayPart(330), "morning");
  assert.equal(dayPart(500), "late morning");
  assert.equal(dayPart(800), "afternoon");
  assert.equal(dayPart(1100), "evening");
  assert.equal(dayPart(1200), "night");
});
