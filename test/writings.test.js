import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../src/config.js";
import {
  buildWritingPrompt,
  canWrite,
  makeWriting,
  parseWriting,
  publishWriting,
  templateWriting,
  wordCount,
  writingMarkdown,
} from "../src/writings.js";

function state(overrides = {}) {
  return {
    body: { x: 0, z: 0, heading: 0 },
    clockMinutes: 8 * 60,
    emotions: { joy: 0.5, boredom: 0.4, anxiety: 0.3, loneliness: 0.3, anger: 0.2 },
    energy: 0.55,
    needs: { hunger: 0.2, rest: 0.2, curiosity: 0.3 },
    seen: {},
    log: [],
    memory: [],
    wants: [],
    current: { thought: "I was watching the light on the path." },
    wonder: { text: "where the puddle goes when it dries" },
    lastWriteAt: 0,
    ...overrides,
  };
}

const world = { props: [] };

test("a writing is a document with a title, body, kind and love score", () => {
  const piece = makeWriting(
    {
      title: "The Path",
      body: "I walked the path until the light changed and then I stopped. It was enough.",
      kind: "story",
      love: 0.8,
      source: "ollama",
    },
    1000,
  );
  assert.equal(piece.title, "The Path");
  assert.equal(piece.kind, "story");
  assert.equal(piece.status, "draft");
  assert.equal(piece.love, 0.8);
  assert.ok(wordCount(piece.body) >= 10);
  const md = writingMarkdown(piece);
  assert.match(md, /# The Path/);
  assert.match(md, /still in the notebook/);
});

test("the model's JSON is parsed and its love score is clamped", () => {
  const piece = parseWriting(
    JSON.stringify({
      title: "On the fence",
      kind: "poem",
      body: "The fence keeps the yard in and the sky out. I keep looking at the gap.",
      love: 4,
    }),
    state(),
    1000,
  );
  assert.ok(piece);
  assert.equal(piece.kind, "poem");
  assert.equal(piece.love, 1);
  assert.equal(piece.source, "ollama");
});

test("template writing is grounded in the current thought and wonder", () => {
  const piece = templateWriting(state(), 1000);
  assert.ok(piece);
  assert.match(piece.body, /light on the path/);
  assert.match(piece.body, /puddle goes when it dries/);
  assert.equal(piece.source, "template");
  assert.ok(piece.love > 0.4);
});

test("publishing marks the piece and the markdown says it was posted", () => {
  const piece = makeWriting(
    { title: "A small thing", body: "A quiet note about the bench and the afternoon." },
    1000,
  );
  publishWriting(piece, 2000);
  assert.equal(piece.status, "published");
  assert.equal(piece.publishedAt, 2000);
  assert.match(writingMarkdown(piece), /posted/);
});

test("writing respects its cooldown", () => {
  const s = state({ lastWriteAt: 1000 });
  assert.equal(canWrite(s, 1000), false);
  assert.equal(canWrite(s, 1000 + CONFIG.writing.cooldownMs - 1), false);
  assert.equal(canWrite(s, 1000 + CONFIG.writing.cooldownMs), true);
  assert.equal(canWrite(s, 1000 + CONFIG.writing.cooldownMs, true), false);
});

test("the writing prompt asks for a grounded JSON piece", () => {
  const prompt = buildWritingPrompt(state(), world);
  assert.match(prompt, /first person/);
  assert.match(prompt, /do not invent birds/);
  assert.match(prompt, /"love"/);
  assert.match(prompt, /80 to 220 words/);
});
