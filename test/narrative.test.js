import { test } from "node:test";
import assert from "node:assert/strict";
import { agoLabel, buildNarrative, thirdPerson } from "../src/narrative.js";

test("the summary is narrator voice, not the creature's own voice", () => {
  assert.equal(
    thirdPerson("I was bored, so I walked. My mood lifted and it helped me."),
    "He was bored, so he walked. His mood lifted and it helped him.",
  );
  assert.equal(agoLabel(15 * 60000), "15 minutes ago");
  assert.equal(agoLabel(20 * 1000), "just now");
});

test("the narrative has the five sections and uses the live state", () => {
  const now = 10_000_000;
  const state = {
    current: {
      action: "walk",
      target: "somewhere",
      thought: "I was bored and wanted to explore.",
      wasted: false,
    },
    emotions: { joy: 0.4, boredom: 0.7, anxiety: 0.3, loneliness: 0.4, anger: 0.2 },
    needs: { hunger: 0.7, rest: 0.2, curiosity: 0.5 },
    energy: 0.55,
    inventory: { berry: 0 },
    seen: { a: 1, b: 1, c: 1 },
    log: [],
    wants: [{ text: "I want something to eat." }],
    wonder: { text: "why the tree knows it is spring" },
    reading: { topic: "owls", at: now - 6 * 60000 },
  };
  const world = { props: new Array(19).fill({}) };
  const journal = {
    entries: [
      {
        at: now - 15 * 60000,
        text: "I spent the stretch exploring. My mood lifted.",
      },
    ],
  };

  const narrative = buildNarrative({ state, world, journal, now });
  assert.equal(narrative.rightNow, "Wamdarius is walking somewhere new.");
  assert.equal(narrative.whyThere, "He was bored and wanted to explore.");
  assert.match(narrative.whereStand, /noticed 3 of the 19 things/);
  assert.match(narrative.whereStand, /hungry/);
  assert.equal(
    narrative.meansToDo,
    "He wants something to eat. He is still wondering: “why the tree knows it is spring”",
  );
  assert.match(narrative.changedLately, /15 minutes ago/);
  assert.match(narrative.changedLately, /he spent the stretch exploring/);
  assert.match(narrative.changedLately, /read about owls/);
  assert.doesNotMatch(JSON.stringify(narrative), /\bI\b/);
});
