import { test } from "node:test";
import assert from "node:assert/strict";
import {
  libraryMarkdown,
  makeLibraryEntry,
  normalizeLibraryEntry,
} from "../src/library.js";

test("a completed want becomes a library entry with the resolution note", () => {
  const entry = makeLibraryEntry(
    {
      kind: "want",
      title: "I want to walk on water",
      summary: "Someone built a small bridge across the puddle.",
      body: "The puddle looked close.",
      at: 1000,
      meta: { wantKind: "world", resolvedBy: "a visitor" },
    },
    1000,
  );
  assert.ok(entry);
  assert.equal(entry.kind, "want");
  assert.match(entry.summary, /bridge/);
  assert.equal(entry.meta.resolvedBy, "a visitor");
  const md = libraryMarkdown(entry);
  assert.match(md, /completed want/);
  assert.match(md, /bridge/);
});

test("a 24-day cycle is stored in the same archive", () => {
  const entry = makeLibraryEntry(
    {
      kind: "day-cycle",
      title: "Days 1–24",
      summary: "A long stretch of small mornings and one good idea.",
      body: "day 1: ...\nday 24: ...",
      at: 2000,
      meta: { fromDay: 1, toDay: 24, days: 24 },
    },
    2000,
  );
  assert.equal(entry.kind, "day-cycle");
  assert.equal(entry.meta.days, 24);
  assert.match(libraryMarkdown(entry), /day cycle/);
});

test("normalizing keeps valid entries and drops empty summaries", () => {
  const entry = normalizeLibraryEntry(
    { kind: "want", title: "A want", summary: "It was done.", at: 1000 },
    2000,
  );
  assert.ok(entry);
  assert.equal(entry.kind, "want");
  assert.equal(normalizeLibraryEntry({ title: "empty", summary: "" }, 2000), null);
});
