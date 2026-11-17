import { test } from "node:test";
import assert from "node:assert/strict";
import { CONFIG } from "../src/config.js";
import {
  applyMemoryRevision,
  addMemory,
  decayMemories,
  memoriesToMarkdown,
  memoryKey,
  recallLine,
  recallMemories,
  sectionCounts,
} from "../src/memory.js";
import {
  appendDayEntry,
  applyConsolidation,
  emptyMind,
  mindStats,
  parseConsolidation,
  renderDayLog,
  templateConsolidate,
} from "../src/mind.js";

const DAY = 86400000;

function memory(overrides = {}) {
  return {
    section: "memory",
    about: "bench",
    text: "The bench is where I go when the yard feels too big.",
    strength: 0.6,
    ...overrides,
  };
}

test("the starting mind is empty and has to be made by experience", () => {
  const mind = emptyMind(1000);
  assert.equal(mind.memories.length, 0);
  assert.deepEqual(sectionCounts(mind.memories), {
    memory: 0,
    skills: 0,
    tools: 0,
  });
  assert.equal(mindStats(mind).count, 0);
  assert.equal(mindStats(mind).dayLogCount, 0);

  const first = addMemory(mind.memories, memory({ about: "window", text: "I looked through the window and saw only my own reflection." }));
  assert.equal(first.added, true);
  assert.equal(first.memory.text.startsWith("I "), true);
});

test("a repeated line reinforces instead of duplicating", () => {
  let memories = [];
  const first = addMemory(memories, memory());
  assert.equal(first.added, true);
  memories = first.memories;
  const second = addMemory(memories, memory({ strength: 0.5 }));
  assert.equal(second.added, false);
  assert.equal(second.memories.length, 1);
  assert.equal(second.memory.timesSeen, 2);
  assert.ok(second.memory.strength > 0.6);
});

test("one content word is capped per section, not across sections", () => {
  let memories = [];
  for (let i = 0; i < CONFIG.memory.maxPerWord; i += 1) {
    const result = addMemory(memories, memory({
      about: "moss",
      text: `Moss line number ${i} that is different.`,
      strength: 0.5,
    }));
    assert.equal(result.added, true);
    memories = result.memories;
  }
  const rejected = addMemory(memories, memory({
    about: "moss",
    text: "A fifth low-value moss line that should not fit.",
    strength: 0.2,
  }));
  assert.equal(rejected.added, false);
  assert.equal(rejected.rejected, "subject cap");

  const skill = addMemory(memories, memory({
    section: "skills",
    about: "moss",
    text: "I can tell moss from grass by how it holds the rain.",
    strength: 0.6,
  }));
  assert.equal(skill.added, true);
  memories = skill.memories;
  assert.equal(memories.filter((item) => item.about === "moss").length, 5);
});

test("strength halves on the 21-day half-life", () => {
  const old = memory({
    strength: 0.65,
    addedAt: 1000,
    lastUsedAt: 0,
    uses: 0,
    timesSeen: 1,
  });
  const decayed = decayMemories([old], { now: 1000 + 21 * DAY });
  assert.ok(Math.abs(decayed.memories[0].strength - 0.325) < 0.01);
  assert.equal(decayed.forgotten.length, 0);

  const gone = decayMemories([memory({ ...old })], { now: 1000 + 45 * DAY });
  assert.equal(gone.memories.length, 0);
  assert.equal(gone.forgotten.length, 1);
});

test("recall matches the subject and the words inside a line", () => {
  const memories = [
    memory({ id: "m1", about: "bench", text: "The warmth feels borrowed from someone else." }),
    memory({ id: "m2", about: "tree", text: "I trust the old tree more than the window." }),
  ];
  const bySubject = recallMemories(memories, "bench", { now: 1000, limit: 2 });
  assert.equal(bySubject[0].id, "m1");
  assert.ok(bySubject[0].uses >= 1);

  const byWords = recallMemories(memories, "borrowed", { now: 1000, limit: 2 });
  assert.equal(byWords[0].id, "m1");

  assert.deepEqual(recallMemories(memories, "volcano", { now: 1000 }), []);
  assert.ok(recallLine(bySubject).startsWith("things you remember"));
});

test("a revision sharpens a line instead of appending", () => {
  const memories = [memory({ id: "m1", text: "The bench is warm sometimes." })];
  const result = applyMemoryRevision(
    memories,
    { id: "m1", text: "The bench keeps a little of the afternoon. I go there when I am tired." },
    2000,
  );
  assert.equal(result.revised, true);
  assert.equal(memories.length, 1);
  assert.match(memories[0].text, /afternoon/);
  assert.ok(memories[0].revisedAt > 0);

  const byText = applyMemoryRevision(
    memories,
    { oldText: "The bench keeps", text: "The bench keeps the day's warmth. That is enough." },
    3000,
  );
  assert.equal(byText.revised, true);
  assert.match(memories[0].text, /enough/);
});

test("the markdown mirror is readable and keeps provenance small", () => {
  const body = memoriesToMarkdown(
    [memory({ section: "skills", about: "path", text: "I know the firm grass beside the path." })],
    "skills",
    { writtenAt: 0 },
  );
  assert.match(body, /^# what I have worked out/m);
  assert.match(body, /firm grass/);
  assert.match(body, /<!-- path \| 0\.60 -->/);
});

test("the consolidation parser clamps additions and sections", () => {
  const parsed = parseConsolidation(
    JSON.stringify({
      add: [
        { section: "skills", about: "path", text: "The grass beside the path is firmer." },
        { section: "nonsense", about: "x", text: "It becomes a memory." },
      ],
      revise: [{ id: "m1", text: "A sharper line." }],
      forget: ["m2"],
    }),
  );
  assert.equal(parsed.add.length, 2);
  assert.equal(parsed.add[1].section, "memory");
  assert.equal(parsed.revise[0].id, "m1");
  // Three changes total: one revise and two adds leave no room for a forget.
  assert.deepEqual(parsed.forget, []);
  assert.equal(
    parsed.add.length + parsed.revise.length + parsed.forget.length,
    CONFIG.memory.consolidateMaxChanges,
  );
  assert.equal(parseConsolidation("not json"), null);
});

test("template sleep turns a repeated day into a memory and a skill", () => {
  const mind = emptyMind(1000);
  mind.memories = [];
  mind.dayLog = [];
  for (let i = 0; i < 3; i += 1) {
    appendDayEntry(mind, {
      at: 1000 + i,
      clock: "8:00am",
      action: "explore",
      target: "bench",
      feeling: "tired",
      thought: "I wanted somewhere familiar.",
      kind: "action",
    });
  }
  const changes = templateConsolidate({
    mind,
    state: { emotions: { boredom: 0.8, joy: 0.1 } },
    now: 2000,
  });
  assert.ok(changes.add.length >= 1);
  const applied = applyConsolidation(mind, changes, 2000);
  assert.ok(applied.added >= 1);
  assert.ok(mind.memories.some((item) => item.section === "memory" && item.about === "bench"));
  assert.ok(mind.memories.some((item) => item.section === "skills" && item.about === "explore"));
});

test("the day log is capped and rendered as markdown", () => {
  const mind = emptyMind(1000);
  mind.dayLog = [];
  for (let i = 0; i < CONFIG.memory.dayLogMax + 10; i += 1) {
    appendDayEntry(mind, {
      at: i,
      clock: "9:00am",
      action: "walk",
      target: "path",
      feeling: "calm",
      thought: `step ${i}`,
      kind: "action",
    });
  }
  assert.equal(mind.dayLog.length, CONFIG.memory.dayLogMax);
  const body = renderDayLog(mind);
  assert.match(body, /^# day 0/m);
  assert.match(body, /9:00am walk -> path/);
  assert.ok(mindStats(mind).dayLogCount === CONFIG.memory.dayLogMax);
});
