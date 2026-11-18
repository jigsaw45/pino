import { test } from "node:test";
import assert from "node:assert/strict";
import { createBrain } from "../src/brain.js";
import { createState } from "../src/state.js";

const brainConfig = {
  brain: {
    ollamaUrl: "http://127.0.0.1:9",
    model: "test-model",
    timeoutMs: 500,
    probeMs: 50,
    maxTokens: 40,
    temperature: 0.7,
    keepAlive: "1m",
    retryMs: 20,
    fakeFallback: true,
  },
};

test("auto mode falls back for a failed think without turning itself off", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  let offline = true;
  globalThis.fetch = async () => {
    calls += 1;
    if (offline) throw new Error("offline");
    return {
      ok: true,
      json: async () => ({
        response:
          '{"action":"wait","target":"","feeling":"calm","thought":"still here"}',
      }),
    };
  };

  try {
    const brain = createBrain(brainConfig);
    brain.setMode("auto");
    const state = createState(Date.now());

    const first = await brain.decide(state, Date.now(), "brief");
    assert.equal(first.source, "fake");
    assert.equal(first.fallback, true);
    assert.equal(brain.mode, "auto", "auto must survive a transport error");
    assert.equal(calls, 1);

    const second = await brain.decide(state, Date.now(), "brief");
    assert.equal(second.source, "fake");
    assert.equal(calls, 1, "the cooldown should skip another model call");

    await new Promise((resolve) => setTimeout(resolve, 30));
    offline = false;
    const third = await brain.decide(state, Date.now(), "brief");
    assert.equal(third.source, "ollama", "auto should recover after the cooldown");
    assert.equal(brain.mode, "auto");
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
