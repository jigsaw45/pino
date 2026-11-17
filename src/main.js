import { ACTIONS, CONFIG, CREATURE, EMOTIONS } from "./config.js";
import {
  buildBrief,
  createBrain,
  fakeDecide,
  validateDecision,
} from "./brain.js";
import {
  excitementOf,
  moodOf,
  scoreDecision,
  selfCheck,
  thinkInterval,
} from "./scoring.js";
import {
  activeLocks,
  applyNewsletter,
  applyReading,
  canFollow,
  createState,
  followThread,
  isLocked,
  lockRandom,
  makeNewsletter,
  pinoSay,
  receiveMessage,
  setWonder,
  startThread,
  threadHasRead,
  tickDrift,
  tickLocks,
  tickNewsletter,
  tickWonder,
} from "./state.js";
import { createWorld } from "./world.js";
import { fetchLookup } from "./lookup.js";
import {
  addFact,
  decayFacts,
  hydrateMemory,
  loadMemory,
  loadMemoryMeta,
  recall,
  saveMemory,
  saveMemoryMeta,
} from "./memory.js";
import {
  addSummary,
  buildSummaryPrompt,
  clearJournal,
  loadJournal,
  makeWindow,
  recordEntry,
  saveJournal,
  sparklinePoints,
  templateSummary,
} from "./journal.js";

selfCheck();

const params = new URLSearchParams(location.search);
const view = document.querySelector("#view");
const world = createWorld(view, { body: params.get("body") || CREATURE.body });
const state = createState(performance.now());
state.journal = loadJournal();
state.journalBuffer = [];
state.journalNextAt = Date.now() + CONFIG.journal.everyMin * 60000;
state.memory = loadMemory();
state.memoryMeta = loadMemoryMeta();

const brain = createBrain(CONFIG);
const forcedBrain = params.get("brain");
if (forcedBrain) brain.setMode(forcedBrain);

let thinkTimer = 0;
let lastFrame = performance.now();
let shownNews = "";
let thinking = false;
let queuedThink = false;
let lookupController = null;
let flushing = false;
let lastHudAt = 0;
let tab = "now";
let memoryReady = false;

const parts = {};

function esc(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function signed(value) {
  const text = Number(value || 0).toFixed(3);
  return value > 0 ? `+${text}` : text;
}

function clip(text, limit) {
  const clean = String(text || "").trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1)}…` : clean;
}

function strongestEmotion() {
  return Object.entries(state.emotions).sort((a, b) => b[1] - a[1])[0][0];
}

/* ------------------------------------------------------------------ HUD -- */

function initHud() {
  for (const el of document.querySelectorAll("[data-part]")) {
    parts[el.dataset.part] = el;
  }
  parts.name.textContent = CREATURE.name;
  parts.tagline.textContent = CREATURE.tagline;
  parts.avatar.textContent = CREATURE.name.slice(0, 1).toUpperCase();
  parts.modeChip = parts.mode.closest("button");

  document.querySelector("#tabs").addEventListener("click", (event) => {
    const name = event.target.closest("[data-tab]")?.dataset.tab;
    if (name) setTab(name);
  });

  const form = document.querySelector("#chat-form");
  const input = document.querySelector("#chat-input");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    sendMessage(text);
    input.value = "";
    input.focus();
  });

  const recallForm = document.querySelector("#recall-form");
  const recallInput = document.querySelector("#recall-input");
  recallForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const query = recallInput.value.trim();
    if (!query) return;
    showRecall(query);
    recallInput.value = "";
  });

  document.querySelector("#hud").addEventListener("click", onControl);
  renderTuning();
  setTab("now");
  renderJournal();
  renderMemory();
}

function setTab(name) {
  tab = name;
  for (const button of document.querySelectorAll("[data-tab]")) {
    button.setAttribute("aria-selected", String(button.dataset.tab === name));
  }
  for (const panel of document.querySelectorAll("[data-panel]")) {
    panel.hidden = panel.dataset.panel !== name;
  }
  const scroller = document.querySelector("#panels");
  if (scroller) scroller.scrollTop = 0;
  if (name === "journal") renderJournal();
  if (name === "memory") renderMemory();
  if (name === "admin") renderAdmin();
}

function onControl(event) {
  const act = event.target?.closest?.("[data-act]")?.dataset.act;
  if (!act) return;
  if (act === "think") {
    clearTimeout(thinkTimer);
    runThink();
  } else if (act === "news") {
    applyNewsletter(state, makeNewsletter(), performance.now());
  } else if (act === "lock") {
    lockRandom(state, performance.now());
  } else if (act === "lookup") {
    const topic = window.prompt("Look up what?");
    if (topic && topic.trim()) startLookup(topic.trim(), { force: true });
  } else if (act === "brain") {
    const order = ["fake", "auto", "ollama"];
    const next = order[(order.indexOf(brain.mode) + 1) % order.length];
    brain.setMode(next);
    renderNow(performance.now());
  } else if (act === "clear-journal") {
    if (!state.journal.length) return;
    if (window.confirm("Clear every journal entry?")) {
      clearJournal(state);
      renderJournal();
    }
  } else if (act === "age-memory") {
    if (
      window.confirm(
        "Age memory by two weeks? Facts that have not been recalled may be forgotten.",
      )
    ) {
      const result = sweepMemory({ ageDays: 14 });
      if (tab === "memory") renderMemory();
      return result;
    }
  } else if (act === "reset-tuning") {
    resetTuning();
  }
}

/* --------------------------------------------------------------- panels -- */

function renderNow(now) {
  const mood = moodOf(state.emotions);
  const excitement = excitementOf(state.emotions, state.energy);
  const countdown = Math.max(0, (state.thinkDue - now) / 1000);
  const current = state.current;
  const strongest = strongestEmotion();

  const tags = [];
  if (current) {
    if (current.wasted) tags.push("blocked");
    else if (current.pattern) tags.push("pattern");
    else if (current.repeat) tags.push("repeat");
    else tags.push("new");
    if (current.fallback) tags.push("fallback");
    if (current.source && current.source !== "fake") tags.push(current.source);
  }

  const line = current
    ? `${current.action} → ${current.target || "—"}`
    : "just waking up";
  const delta = current ? `mood ${signed(current.moodDelta)}` : "no action yet";
  const error = brain.lastError ? ` · brain: ${brain.lastError.message}` : "";

  parts.now.innerHTML = `
    <div class="kicker">Right now</div>
    <div class="line">${esc(line)} <span>· ${esc(current?.feeling || "calm")}</span></div>
    <div class="meta">
      <span class="chip ${esc(strongest)}">${esc(strongest)}</span>
      ${tags.map((tag) => `<span class="chip">${esc(tag)}</span>`).join("")}
      <span class="chip">${countdown.toFixed(0)}s to next thought</span>
    </div>
    <p class="sub">${esc(delta)} · thinks every ${state.intervalSec.toFixed(1)}s${esc(error)}</p>
  `;

  const bars = EMOTIONS.map((name) => {
    const value = state.emotions[name];
    return `<div class="meter">
      <div class="meter-label"><span>${name}</span><span>${value.toFixed(2)}</span></div>
      <div class="bar ${name}"><span style="width:${(value * 100).toFixed(1)}%"></span></div>
    </div>`;
  }).join("");

  parts.vitals.innerHTML = `${bars}
    <div class="big-three">
      <div class="stat"><b>${mood.toFixed(2)}</b><span>mood</span></div>
      <div class="stat"><b>${state.energy.toFixed(2)}</b><span>energy</span></div>
      <div class="stat"><b>${excitement.toFixed(2)}</b><span>wired</span></div>
    </div>
  `;

  parts.chat.innerHTML = state.messages.length
    ? `<ul class="chat">${[...state.messages]
        .reverse()
        .map(
          (message) =>
            `<li class="${message.from}"><strong>${
              message.from === "you" ? "you" : esc(CREATURE.name)
            }</strong> ${esc(message.text)}</li>`,
        )
        .join("")}</ul>`
    : "<p class='quiet'>No messages yet. Say something and he will answer.</p>";

  parts.recent.innerHTML = state.log.length
    ? `<ul class="list">${[...state.log]
        .reverse()
        .map((entry) => {
          const mark = entry.wasted
            ? "blocked"
            : entry.pattern
              ? "pattern"
              : entry.repeat
                ? "repeat"
                : "new";
          const dir = entry.moodDelta >= 0 ? "up" : "down";
          return `<li>${esc(entry.action)} → ${esc(entry.target || "—")} <em>${mark}</em><span class="delta ${dir}">${signed(entry.moodDelta)}</span></li>`;
        })
        .join("")}</ul>`
    : "<p class='quiet'>No actions yet.</p>";

  const locks = activeLocks(state, now);
  const reading = state.reading;
  const wonder = state.wonder;
  const thread = state.thread;
  const nextFollow =
    wonder?.follow &&
    canFollow(state, Date.now()) &&
    !threadHasRead(state, wonder.follow)
      ? wonder.follow
      : "";
  parts.world.innerHTML = `
    <div class="soft-card">
      <div class="kicker">Newsletter</div>
      <p>${state.newsletter ? esc(state.newsletter.text) : "nothing new"}</p>
    </div>
    <div class="soft-card">
      <div class="kicker">Reading</div>
      <p class="reading">${
        reading ? esc(clip(reading.text, 340)) : "nothing read yet"
      }</p>
      ${reading?.source ? `<p class="sub">${esc(reading.source)}</p>` : ""}
      ${
        reading?.learned
          ? `<p class="sub">learned ${reading.learned} new fact${
              reading.learned === 1 ? "" : "s"
            }</p>`
          : ""
      }
      ${reading?.error ? `<p class="sub">error: ${esc(reading.error)}</p>` : ""}
    </div>
    <div class="soft-card">
      <div class="kicker">Wondering</div>
      <p>${wonder ? esc(wonder.text) : "nothing on its mind right now"}</p>
      ${
        thread
          ? `<p class="sub">read ${esc(thread.topics.join(" → "))} · ${
              thread.topics.length
            } page${thread.topics.length === 1 ? "" : "s"}${
              canFollow(state, Date.now()) ? "" : " · thread done"
            }</p>`
          : ""
      }
      ${nextFollow ? `<p class="sub">next: ${esc(nextFollow)}</p>` : ""}
    </div>
    <div class="soft-card">
      <div class="kicker">Blocked</div>
      ${
        locks.length
          ? `<ul class="list">${locks
              .map((lock) => {
                const left = Math.max(0, (lock.until - now) / 1000);
                return `<li><strong>${esc(lock.action)}</strong> <span class="delta">${left.toFixed(0)}s</span><br><em>${esc(lock.reason)}</em></li>`;
              })
              .join("")}</ul>`
          : "<p class='quiet'>nothing blocked</p>"
      }
    </div>
  `;

  if (parts.mode) {
    parts.mode.textContent = brain.mode;
    parts.modeChip?.classList.toggle("live", brain.mode !== "fake");
  }
  // Keep the admin brief fresh without touching the sliders.
  if (parts.brief && tab === "admin") {
    parts.brief.innerHTML = `<pre>${esc(state.brief || "…")}</pre>`;
  }
}

function sparkline(values) {
  if (!values || values.length < 2) return "";
  const width = 260;
  const height = 34;
  const points = sparklinePoints(values, width, height);
  const coords = points.split(" ");
  const area = `${coords[0].split(",")[0]},${height} ${points} ${coords.at(-1).split(",")[0]},${height}`;
  return `<svg class="spark" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
    <polygon class="area" points="${area}"></polygon>
    <polyline points="${points}"></polyline>
  </svg>`;
}

function dayLabel(at) {
  const date = new Date(at);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const sameDay = (a, b) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (sameDay(date, today)) return "Today";
  if (sameDay(date, yesterday)) return "Yesterday";
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

function entryCard(entry) {
  const stats = entry.stats || {};
  const top = (stats.top || [])
    .slice(0, 2)
    .map((item) => `${item.action} ×${item.count}`)
    .join(" · ");
  const from = Number(stats.moodStart || 0);
  const to = Number(stats.moodEnd || 0);
  const arrow = to - from > 0.01 ? "↑" : to - from < -0.01 ? "↓" : "→";
  const time = new Date(entry.at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return `<article class="entry">
    <div class="entry-head">
      <time>${esc(time)}</time>
      <span class="chip ${esc(stats.strongest || "calm")}">${esc(stats.strongest || "calm")}</span>
    </div>
    <p>${esc(entry.text)}</p>
    ${sparkline(entry.points)}
    <p class="stats">${esc(top || "no actions")} · mood ${arrow} ${from.toFixed(2)} → ${to.toFixed(2)}${
      entry.source === "ollama" ? "" : " · from notes"
    }</p>
  </article>`;
}

function renderJournal() {
  if (!state.journal.length) {
    parts.journal.innerHTML = `<div class="empty">
      <b>No entries yet</b>
      Every ${CONFIG.journal.everyMin} minutes Pino writes one summary of what he
      did and how it felt. The first one lands shortly.
    </div>`;
    return;
  }

  const groups = [];
  for (const entry of [...state.journal].reverse()) {
    const label = dayLabel(entry.at);
    if (!groups.length || groups.at(-1).label !== label) {
      groups.push({ label, entries: [] });
    }
    groups.at(-1).entries.push(entry);
  }

  parts.journal.innerHTML = groups
    .map(
      (group) =>
        `<h3>${esc(group.label)}</h3>${group.entries.map(entryCard).join("")}`,
    )
    .join("");
}

function ageLabel(at) {
  if (!at) return "unknown";
  const days = (Date.now() - at) / 86400000;
  if (days < 1) return `${Math.max(1, Math.round(days * 24))}h`;
  if (days < 60) return `${Math.round(days)}d`;
  return `${Math.round(days / 30)}mo`;
}

function factRow(fact) {
  const meta = [
    fact.source || "no source",
    `sure ${fact.confidence.toFixed(2)}`,
    fact.uses ? `used ${fact.uses}×` : "not recalled yet",
    `learned ${ageLabel(fact.addedAt)} ago`,
  ].join(" · ");
  // A chip says why the fact is still there. Seeds are the baseline; anything
  // under 0.30 is close to being forgotten on the next sweeps.
  const chip = fact.seed
    ? '<span class="chip">given</span>'
    : fact.confidence < 0.3
      ? '<span class="chip">fading</span>'
      : "";
  return `<li>${esc(fact.fact)} ${chip}<br><em>${esc(meta)}</em></li>`;
}

function showRecall(query) {
  const hits = recall(state.memory, query, { limit: 5 });
  parts.recall.innerHTML = `<div class="soft-card">
    <div class="kicker">“${esc(query)}”</div>
    ${
      hits.length
        ? `<ul class="list">${hits.map(factRow).join("")}</ul>`
        : `<p class="quiet">Nothing yet. Memory only holds what it has noticed itself or read.</p>`
    }
  </div>`;
  return hits;
}

function renderMemory() {
  const facts = state.memory || [];
  if (!facts.length) {
    parts.memory.innerHTML = `<div class="empty">
        <b>Nothing learned yet</b>
        Memory is where facts go after Pino notices or reads something. It
        starts with a handful of things about the yard.
      </div>`;
    return;
  }

  const groups = new Map();
  for (const fact of facts) {
    if (!groups.has(fact.topic)) groups.set(fact.topic, []);
    groups.get(fact.topic).push(fact);
  }
  const topics = [...groups.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  );
  const fading = facts.filter(
    (fact) => !fact.seed && fact.confidence < 0.3,
  ).length;
  const forgotten = state.memoryMeta?.forgotten || 0;

  parts.memory.innerHTML =
    `<p class="quiet">${facts.length} fact${facts.length === 1 ? "" : "s"} across ${
      topics.length
    } topic${topics.length === 1 ? "" : "s"} · ${fading} fading · ${forgotten} forgotten so far</p>` +
    topics
      .map(
        ([topic, list]) => `<h3>${esc(topic)}</h3>
      <div class="soft-card"><ul class="list">${list.map(factRow).join("")}</ul></div>`,
      )
      .join("");
}

/* ------------------------------------------------------------ admin/UI -- */

const TUNING = [
  { key: "boost", label: "New-action boost", min: 0.005, max: 0.05, step: 0.005, digits: 3 },
  { key: "repeatMultiplier", label: "Repeat penalty", min: 1, max: 12, step: 0.5, digits: 1, suffix: "×" },
  { key: "drift", label: "Emotion drift", min: 0, max: 0.1, step: 0.005, digits: 3 },
  { key: "moodCap", label: "Mood cap / turn", min: 0.02, max: 0.3, step: 0.01, digits: 2 },
  { key: "thinkCalm", label: "Think · calm", min: 4, max: 40, step: 1, digits: 0, suffix: "s" },
  { key: "thinkExcited", label: "Think · excited", min: 1, max: 20, step: 0.5, digits: 1, suffix: "s" },
  { key: "lockDurationMin", label: "Lock minimum", min: 10, max: 300, step: 10, digits: 0, suffix: "s" },
];

const DEFAULT_TUNING = Object.fromEntries(
  TUNING.map((item) => [item.key, CONFIG[item.key]]),
);

function formatTuning(item, value) {
  return `${Number(value).toFixed(item.digits)}${item.suffix || ""}`;
}

function renderTuning() {
  parts.tuning.innerHTML = TUNING.map(
    (item) => `<div class="slider">
      <div class="top">
        <span>${esc(item.label)}</span>
        <output>${formatTuning(item, CONFIG[item.key])}</output>
      </div>
      <input
        type="range"
        data-key="${item.key}"
        min="${item.min}"
        max="${item.max}"
        step="${item.step}"
        value="${CONFIG[item.key]}"
      />
    </div>`,
  ).join("");

  parts.tuning.addEventListener("input", (event) => {
    const input = event.target;
    if (input.type !== "range") return;
    const item = TUNING.find((entry) => entry.key === input.dataset.key);
    if (!item) return;
    CONFIG[item.key] = Number(input.value);
    // Keep the two think intervals in the right order; the loop assumes
    // excited is faster than calm.
    if (CONFIG.thinkExcited >= CONFIG.thinkCalm) {
      CONFIG.thinkExcited = Math.max(1, CONFIG.thinkCalm - 1);
    }
    syncTuning();
  });
}

function syncTuning() {
  for (const item of TUNING) {
    const input = parts.tuning.querySelector(`input[data-key="${item.key}"]`);
    const output = input?.parentElement.querySelector("output");
    if (input) input.value = String(CONFIG[item.key]);
    if (output) output.textContent = formatTuning(item, CONFIG[item.key]);
  }
}

function resetTuning() {
  Object.assign(CONFIG, DEFAULT_TUNING);
  syncTuning();
}

function renderAdmin() {
  parts.brief.innerHTML = `<pre>${esc(state.brief || "…")}</pre>`;
}

/* ----------------------------------------------------------------- loop -- */

function commit(decision, now) {
  const scored = scoreDecision(state, decision, now);
  state.emotions = scored.emotions;
  state.energy = scored.energy;
  state.log = scored.log;
  state.current = {
    action: decision.action,
    target: decision.target,
    feeling: decision.feeling,
    thought: decision.thought || "",
    wasted: decision.wasted,
    repeat: scored.entry.repeat,
    pattern: scored.entry.pattern,
    rawMoodDelta: scored.entry.rawMoodDelta,
    moodDelta: scored.entry.moodDelta,
    source: decision.source || "unknown",
    fallback: Boolean(decision.fallback),
  };
  world.setAction(state.current);
  // A new question replaces the open one. A plain think just leaves it in the
  // HUD; a reading is what actually follows up on it.
  if (decision.wonder) {
    setWonder(state, { text: decision.wonder, source: "thinking" }, Date.now());
  }
  recordEntry(state, {
    at: Date.now(),
    action: decision.action,
    target: decision.target,
    feeling: decision.feeling,
    thought: decision.thought || "",
    wasted: decision.wasted,
    repeat: scored.entry.repeat,
    pattern: scored.entry.pattern,
    moodDelta: scored.entry.moodDelta,
    wonder: decision.wonder || "",
  });
  const excitement = excitementOf(state.emotions, state.energy);
  state.intervalSec = thinkInterval(excitement);
  state.thinkDue = now + state.intervalSec * 1000;
}

function startLookup(topic, { force = false, follow = false } = {}) {
  if (lookupController) return;
  const now = Date.now();
  if (follow) {
    // A follow-up is not the look_up tool: it is the rest of a thread it is
    // already in. Depth and repeat checks keep that thread finite.
    if (!state.thread) startThread(state, topic, now);
    else if (!canFollow(state, now) || threadHasRead(state, topic)) return;
    else followThread(state, topic, now);
  } else {
    if (!force && now - (state.lastLookupAt || 0) < CONFIG.lookup.cooldownMs) {
      // The brief stops offering look_up during cooldown; this is the backstop
      // for a model that emits it anyway.
      return;
    }
    startThread(state, topic, now);
  }
  state.lastLookupAt = now;
  const controller = new AbortController();
  lookupController = controller;
  const timer = setTimeout(() => controller.abort(), CONFIG.lookup.timeoutMs);
  fetchLookup(topic, { signal: controller.signal })
    .then((result) => {
      const reading = { ...result, topic };
      applyReading(state, reading, performance.now());
      // Learning runs after the reading is visible, so waiting on the model
      // never holds up the next action. The question it raises is what decides
      // whether the thread continues.
      learnFromReading(topic, reading)
        .then((learned) => followUp(learned?.follow, learned?.wonder))
        .catch(() => {});
    })
    .catch((error) => {
      const text = controller.signal.aborted
        ? `looking up "${topic}" took too long.`
        : `you tried to look up "${topic}" but it didn't work.`;
      applyReading(
        state,
        {
          text,
          source: "",
          topic,
          error: String(error?.message || error),
        },
        performance.now(),
      );
    })
    .finally(() => {
      clearTimeout(timer);
      lookupController = null;
    });
}

let learning = false;

// Quote marks are style, not content: the page may use straight quotes and the
// model curly ones. Strip them from both sides before deciding whether a
// sentence is really on the page.
function normalizeQuote(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[“”‘’"']/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// One extra model call after reading. The page is data; the output is facts
// with the supporting sentence and the page as source, plus one question the
// text raised. Failure means no learning this time, never a broken loop.
async function learnFromReading(topic, reading) {
  const cleanTopic = String(topic || "").trim().slice(0, 80);
  const text = String(reading?.text || "").trim();
  const empty = { facts: [], wonder: "", follow: "", added: 0 };
  if (learning || !cleanTopic || reading?.error || !reading?.source) return empty;
  if (text.length < CONFIG.lookup.minLearnChars) return empty;

  learning = true;
  try {
    const distilled = await brain.distill(cleanTopic, text);
    let added = 0;
    const haystack = normalizeQuote(text);
    for (const item of distilled.facts) {
      // A quote is only kept when it is a verbatim full sentence from the page.
      // A 1B model often returns a fragment or a paraphrase; a wrong quote is
      // worse than no quote, so it is dropped rather than stored.
      const quote = String(item.quote || "").trim();
      const verified =
        quote.length >= 15 &&
        /[.!?]["'”)]*$/.test(quote) &&
        haystack.includes(normalizeQuote(quote))
          ? quote
          : "";
      const result = addFact(state.memory, {
        topic: cleanTopic,
        fact: item.fact,
        quote: verified,
        source: reading.source,
        confidence: 0.65,
      });
      state.memory = result.facts;
      if (result.added) added += 1;
    }
    if (distilled.facts.length) {
      saveMemory(state.memory);
      if (added && state.reading) state.reading.learned = added;
      renderMemory();
    }
    // The question is kept even when no facts survived: "this made me wonder
    // about X" is still a real thing to have learned.
    if (distilled.wonder) {
      setWonder(
        state,
        {
          text: distilled.wonder,
          follow: distilled.follow,
          source: "reading",
        },
        Date.now(),
      );
    }
    return { ...distilled, added };
  } catch {
    return empty;
  } finally {
    learning = false;
  }
}

// Follow the question the reading raised, at most maxThreadDepth pages deep
// and never back to a page already read in this thread.
function followUp(follow, wonder) {
  if (!follow) return false;
  const now = Date.now();
  if (!canFollow(state, now) || threadHasRead(state, follow)) return false;
  if (wonder) setWonder(state, { text: wonder, follow, source: "reading" }, now);
  startLookup(follow, { follow: true });
  return true;
}

// Decay is continuous, so a sweep only rewrites the numbers. `ageDays` lets the
// admin (and tests) simulate time without waiting two weeks.
function sweepMemory({ ageDays = 0 } = {}) {
  const now = Date.now() + ageDays * 86400000;
  const result = decayFacts(state.memory, { now });
  state.memory = result.facts;
  state.memoryMeta = {
    sweepAt: Date.now(),
    forgotten: (state.memoryMeta?.forgotten || 0) + result.forgotten.length,
  };
  saveMemoryMeta(state.memoryMeta);
  if (result.decayed.length || result.forgotten.length) {
    saveMemory(state.memory);
    renderMemory();
  }
  return result;
}

function sendMessage(text) {
  const clean = String(text || "").trim();
  if (!clean) return;
  receiveMessage(state, clean, performance.now());
  // Answer soon instead of waiting out the current think timer.
  clearTimeout(thinkTimer);
  state.thinkDue = performance.now() + CONFIG.replyQuickMs;
  schedule();
}

async function runThink() {
  if (thinking) {
    queuedThink = true;
    return;
  }
  thinking = true;
  const now = performance.now();
  try {
    const brief = buildBrief(state, now);
    state.brief = brief;
    const decision = await brain.decide(state, now, brief);
    decision.wasted = isLocked(state, decision.action, now);
    commit(decision, now);
    if (decision.say) pinoSay(state, decision.say, performance.now());
    if (ACTIONS[decision.action]?.lookup && !decision.wasted) {
      startLookup(decision.target);
    }
  } catch (error) {
    // Last-resort guard: a broken brain must never stop the loop.
    const fallbackNow = performance.now();
    const decision = {
      ...fakeDecide(state, fallbackNow),
      source: "fake",
      wasted: false,
    };
    decision.wasted = isLocked(state, decision.action, fallbackNow);
    commit(decision, fallbackNow);
  } finally {
    thinking = false;
    if (queuedThink) {
      queuedThink = false;
      clearTimeout(thinkTimer);
      thinkTimer = setTimeout(runThink, 0);
    } else {
      schedule();
    }
  }
}

function schedule() {
  clearTimeout(thinkTimer);
  thinkTimer = setTimeout(runThink, Math.max(0, state.thinkDue - performance.now()));
}

function act(action, target) {
  if (!ACTIONS[action]) return null;
  clearTimeout(thinkTimer);
  const now = performance.now();
  const decision = validateDecision(
    { action, target, feeling: "calm", thought: "you told me to." },
    state,
    now,
  );
  decision.source = "manual";
  decision.wasted = isLocked(state, action, now);
  commit(decision, now);
  if (ACTIONS[action].lookup && !decision.wasted) {
    startLookup(decision.target, { force: true });
  }
  schedule();
  return decision;
}

async function flushJournal() {
  if (flushing) return;
  const now = Date.now();
  if (now < state.journalNextAt) return;
  state.journalNextAt = now + CONFIG.journal.everyMin * 60000;

  const entries = state.journalBuffer;
  state.journalBuffer = [];
  if (!entries.length) return;

  flushing = true;
  const span = makeWindow(entries, now);
  // A question raised by a reading is not tied to a single decision, so fall
  // back to the question that is open right now.
  if (!span.wonder) span.wonder = state.wonder?.text || "";
  let text = "";
  let source = "template";
  try {
    text = await brain.summarize(buildSummaryPrompt(state, span));
  } catch {
    text = "";
  }
  if (text) {
    source = "ollama";
  } else {
    text = templateSummary(state, span);
  }
  addSummary(state, { ...span, text, source });
  flushing = false;
  saveJournal(state);
  // Recall mutates lastUsedAt/uses; persisting once per window keeps decay
  // honest without a write every think.
  saveMemory(state.memory);
  renderJournal();
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  tickDrift(state, dt);
  tickLocks(state, now);
  tickNewsletter(state, now);
  tickWonder(state, Date.now());
  const news = state.newsletter?.text || "";
  if (news !== shownNews) {
    shownNews = news;
    world.setNewsletter(news);
  }
  world.update(dt);
  // Four HUD repaints a second is plenty; rewriting the DOM at 60fps throws
  // away text selection and costs more than it shows.
  if (now - lastHudAt > 250) {
    lastHudAt = now;
    renderNow(now);
  }
  if (Date.now() >= state.journalNextAt) flushJournal();
  // Forgetting is checked hourly. It is a cheap compare until it is due.
  if (
    memoryReady &&
    Date.now() - (state.memoryMeta?.sweepAt || 0) >=
      CONFIG.memory.sweepEveryMin * 60000
  ) {
    sweepMemory();
  }
  requestAnimationFrame(frame);
}

window.pino = {
  state,
  mood: () => moodOf(state.emotions),
  excitement: () => excitementOf(state.emotions, state.energy),
  thinkNow() {
    clearTimeout(thinkTimer);
    return runThink();
  },
  pause(ms = 120000) {
    clearTimeout(thinkTimer);
    state.thinkDue = performance.now() + ms;
  },
  act,
  say: sendMessage,
  lookup: (topic) => startLookup(topic, { force: true }),
  newsletter() {
    applyNewsletter(state, makeNewsletter(), performance.now());
  },
  lock() {
    return lockRandom(state, performance.now());
  },
  journal: {
    entries: () => state.journal,
    buffer: () => state.journalBuffer,
    flush: flushJournal,
    render: renderJournal,
  },
  wonder: () => state.wonder,
  thread: () => state.thread,
  follow: (topic) => {
    startLookup(topic, { follow: true });
    return state.thread;
  },
  memory: {
    facts: () => state.memory,
    recall: (text) => recall(state.memory, text, { limit: 5 }),
    check(text) {
      setTab("memory");
      return showRecall(text).map((fact) => fact.fact);
    },
    async reload() {
      state.memory = await hydrateMemory(state.memory);
      renderMemory();
      return state.memory.length;
    },
    async distill(topic) {
      const reading = state.reading;
      if (!reading) return [];
      return learnFromReading(topic || reading.topic, reading);
    },
    sweep: (days = 0) => sweepMemory({ ageDays: days }),
    forgotten: () => state.memoryMeta?.forgotten || 0,
    meta: () => state.memoryMeta,
  },
  setTab,
  brain,
  config: CONFIG,
};

initHud();
hydrateMemory(state.memory)
  .then((facts) => {
    if (Array.isArray(facts) && facts.length) {
      state.memory = facts;
      if (tab === "memory") renderMemory();
    }
    memoryReady = true;
    // Catch up on time that passed while the tab was closed.
    if (
      Date.now() - (state.memoryMeta?.sweepAt || 0) >=
      CONFIG.memory.sweepEveryMin * 60000
    ) {
      sweepMemory();
    }
  })
  .catch(() => {
    memoryReady = true;
  });
window.addEventListener("resize", () => world.resize());
// An explicit ?brain=... is a request to use that mode, so do not let the
// probe quietly switch a forced "fake" back to "auto".
if (!forcedBrain) brain.probe();
runThink();
requestAnimationFrame(frame);
// Journal windows are wall-clock, so keep checking even when rAF is throttled
// in a background tab.
setInterval(() => {
  if (Date.now() >= state.journalNextAt) flushJournal();
}, 20000);
