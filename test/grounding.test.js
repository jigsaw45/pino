import { test } from "node:test";
import assert from "node:assert/strict";
import { groundDecision } from "../src/grounding.js";
import { parseSearchRss } from "../src/fetch-page.js";

const world = {
  props: [
    { id: "tree-1", label: "tree", fallback: "tree", tags: ["tree"] },
    { id: "bench-1", label: "bench", fallback: "bench", tags: ["bench"] },
  ],
};

function state(overrides = {}) {
  return {
    body: { x: 0, z: 0, heading: 0 },
    emotions: { joy: 0.5, boredom: 0.5, anxiety: 0.5, loneliness: 0.5, anger: 0.5 },
    energy: 0.6,
    needs: { hunger: 0.2, rest: 0.2, curiosity: 0.2 },
    seen: { "tree-1": 1, "bench-1": 1 },
    reading: null,
    newsletter: null,
    want: null,
    wants: [],
    memory: [],
    ...overrides,
  };
}

test("a thought cannot see birds that are not in the world", () => {
  const decision = {
    action: "look",
    target: "tree",
    thought: "I see birds in the sky above the tree.",
    wonder: "where do the birds go at night?",
  };
  const grounded = groundDecision(decision, state(), world);
  assert.ok(grounded.grounded);
  assert.ok(grounded.grounded.removed.includes("birds"));
  assert.doesNotMatch(grounded.thought, /birds/i);
  assert.equal(grounded.wonder, "");
});

test("a grounded thought is left alone", () => {
  const decision = {
    action: "look",
    target: "tree",
    thought: "I look at the tree and the light through its leaves.",
    wonder: "",
  };
  const grounded = groundDecision(decision, state(), world);
  assert.equal(grounded.thought, decision.thought);
  assert.equal(grounded.grounded, undefined);
});

test("a bird can be mentioned when a reading put it there", () => {
  const decision = {
    action: "think",
    target: "here",
    thought: "I read about birds and how they find their way.",
    wonder: "",
  };
  const grounded = groundDecision(
    decision,
    state({
      reading: {
        text: "Birds navigate using the sun, stars and the earth's magnetic field.",
      },
    }),
    world,
  );
  assert.equal(grounded.thought, decision.thought);
});

test("rain is constant weather and the tram may be called a train once seen", () => {
  const tramWorld = {
    props: [
      ...world.props,
      { id: "rail-tram", label: "", fallback: "street-prop", tags: ["tram", "rail"] },
    ],
  };
  const seenTram = state({ seen: { "tree-1": 1, "bench-1": 1, "rail-tram": 1 } });
  const withTram = {
    action: "look",
    target: "tree",
    thought: "The rain falls past the tram on the rail.",
    wonder: "",
  };
  assert.equal(groundDecision(withTram, seenTram, tramWorld).thought, withTram.thought);

  const trainThought = {
    action: "look",
    target: "tree",
    thought: "I watch the train roll past in the rain.",
    wonder: "",
  };
  assert.equal(
    groundDecision(trainThought, seenTram, tramWorld).thought,
    trainThought.thought,
  );
  const unseen = groundDecision(trainThought, state(), world);
  assert.ok(unseen.grounded.removed.includes("train"));
  assert.doesNotMatch(unseen.thought, /train/i);
});

test("search RSS parsing keeps public results and drops the search engine", () => {
  const xml = `
    <rss><channel>
      <item><title>Owl - Wikipedia</title><link>https://en.wikipedia.org/wiki/Owl</link><description>Owls are birds.</description></item>
      <item><title>Bing</title><link>https://www.bing.com/search?q=owl</link><description>search</description></item>
      <item><title>A video</title><link>https://youtube.com/watch?v=1</link><description>video</description></item>
      <item><title>Owl facts</title><link>https://example.org/owls</link><description>Facts about owls.</description></item>
    </channel></rss>`;
  const items = parseSearchRss(xml);
  assert.equal(items.length, 2);
  assert.deepEqual(
    items.map((item) => item.host),
    ["en.wikipedia.org", "example.org"],
  );
});
