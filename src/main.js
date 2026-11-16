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
  createState,
  isLocked,
  lockRandom,
  makeNewsletter,
  pinoSay,
  receiveMessage,
  tickDrift,
  tickLocks,
  tickNewsletter,
} from "./state.js";
import { createWorld } from "./world.js";
import { fetchLookup } from "./lookup.js";

selfCheck();

const params = new URLSearchParams(location.search);
const view = document.querySelector("#view");
const hud = document.querySelector("#hud");
const world = createWorld(view, { body: params.get("body") || CREATURE.body });
const state = createState(performance.now());
const brain = createBrain(CONFIG);
if (params.get("brain")) brain.setMode(params.get("brain"));

let thinkTimer = 0;
let lastFrame = performance.now();
let shownNews = "";
let thinking = false;
let queuedThink = false;
let lookupController = null;

const parts = {};

function esc(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function signed(value) {
  const text = value.toFixed(3);
  return value > 0 ? `+${text}` : text;
}

function initHud() {
  hud.innerHTML = `
    <header>
      <h1>${esc(CREATURE.name)}</h1>
      <p>${esc(CREATURE.tagline)}</p>
    </header>
    <section>
      <h2>Now</h2>
      <div data-part="now"></div>
    </section>
    <section>
      <h2>Thinking</h2>
      <div data-part="thinking"></div>
    </section>
    <section>
      <h2>Vitals</h2>
      <div data-part="vitals"></div>
    </section>
    <section>
      <h2>Recent</h2>
      <div data-part="recent"></div>
    </section>
    <section>
      <h2>Blocked</h2>
      <div data-part="blocked"></div>
    </section>
    <section>
      <h2>Newsletter</h2>
      <div data-part="news"></div>
    </section>
    <section>
      <h2>Reading</h2>
      <div data-part="reading"></div>
    </section>
    <section>
      <h2>Talk</h2>
      <div data-part="chat"></div>
      <form id="chat-form" class="chat-form">
        <input
          id="chat-input"
          type="text"
          maxlength="200"
          placeholder="Say something to Pino…"
          autocomplete="off"
        />
        <button type="submit" data-act="send">Send</button>
      </form>
    </section>
    <section>
      <h2>Brief</h2>
      <div data-part="brief"></div>
    </section>
    <section>
      <h2>Controls</h2>
      <div class="row">
        <button type="button" data-act="think">Think now</button>
        <button type="button" data-act="news">Send news</button>
        <button type="button" data-act="lock">Lock random</button>
        <button type="button" data-act="lookup">Look up</button>
        <button type="button" data-act="brain">Brain: ${brain.mode}</button>
      </div>
    </section>
  `;
  for (const el of hud.querySelectorAll("[data-part]")) {
    parts[el.dataset.part] = el;
  }
  parts.brainButton = hud.querySelector('[data-act="brain"]');
  const form = hud.querySelector("#chat-form");
  const input = hud.querySelector("#chat-input");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    sendMessage(text);
    input.value = "";
    input.focus();
  });
  hud.addEventListener("click", onControl);
}

function onControl(event) {
  const act = event.target?.dataset?.act;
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
    if (topic && topic.trim()) startLookup(topic.trim());
  } else if (act === "brain") {
    const order = ["fake", "auto", "ollama"];
    const next = order[(order.indexOf(brain.mode) + 1) % order.length];
    brain.setMode(next);
  }
}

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
  const excitement = excitementOf(state.emotions, state.energy);
  state.intervalSec = thinkInterval(excitement);
  state.thinkDue = now + state.intervalSec * 1000;
}

function startLookup(topic) {
  if (lookupController) return;
  const controller = new AbortController();
  lookupController = controller;
  const timer = setTimeout(() => controller.abort(), CONFIG.lookup.timeoutMs);
  fetchLookup(topic, { signal: controller.signal })
    .then((result) => applyReading(state, result, performance.now()))
    .catch((error) => {
      const text = controller.signal.aborted
        ? `looking up "${topic}" took too long.`
        : `you tried to look up "${topic}" but it didn't work.`;
      applyReading(
        state,
        { text, source: "", error: String(error?.message || error) },
        performance.now(),
      );
    })
    .finally(() => {
      clearTimeout(timer);
      lookupController = null;
    });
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
  if (ACTIONS[action].lookup && !decision.wasted) startLookup(decision.target);
  schedule();
  return decision;
}

function renderHud(now) {
  const mood = moodOf(state.emotions);
  const excitement = excitementOf(state.emotions, state.energy);
  const countdown = Math.max(0, (state.thinkDue - now) / 1000);
  const current = state.current;
  const marks = [];
  if (current?.wasted) marks.push("wasted");
  if (current?.repeat) marks.push("repeat");
  if (current?.pattern) marks.push("pattern");
  const nowLine = current
    ? `${current.action} → ${current.target || "—"} · ${current.feeling}`
    : "waiting";
  const delta = current
    ? `mood ${signed(current.moodDelta)} (raw ${signed(current.rawMoodDelta)})`
    : "";
  const source = current?.source
    ? ` · ${current.source}${current.fallback ? " (fallback)" : ""}`
    : "";
  const error = brain.lastError ? ` · brain: ${brain.lastError.message}` : "";

  parts.now.innerHTML = `
    <p class="now">${esc(nowLine)}</p>
    <p class="sub">${esc(marks.join(" · ") || "fresh")} · ${esc(delta)}${esc(source)}${esc(error)}</p>
    <p class="sub">thinks every ${state.intervalSec.toFixed(1)}s · next in ${countdown.toFixed(1)}s</p>
  `;

  const top = Object.entries(state.emotions)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([name, value]) => `${name} ${value.toFixed(2)}`)
    .join(", ");
  const thought =
    current?.thought ||
    (current ? "no explanation for this one" : "waiting for the first thought");
  parts.thinking.innerHTML = `
    <p class="now">“${esc(thought)}”</p>
    <p class="sub">because ${esc(top)} · energy ${state.energy.toFixed(2)} · mood ${mood.toFixed(2)}</p>
  `;

  const bars = EMOTIONS.map((name) => {
    const value = state.emotions[name];
    return `<div class="meter">
      <div class="meter-label"><span>${name}</span><span>${value.toFixed(2)}</span></div>
      <div class="bar ${name}"><span style="width:${(value * 100).toFixed(1)}%"></span></div>
    </div>`;
  }).join("");
  parts.vitals.innerHTML = `${bars}
    <div class="meter">
      <div class="meter-label"><span>mood</span><span>${mood.toFixed(2)}</span></div>
      <div class="bar mood"><span style="width:${(mood * 100).toFixed(1)}%"></span></div>
    </div>
    <div class="meter">
      <div class="meter-label"><span>energy</span><span>${state.energy.toFixed(2)}</span></div>
      <div class="bar energy"><span style="width:${(state.energy * 100).toFixed(1)}%"></span></div>
    </div>
    <div class="meter">
      <div class="meter-label"><span>excitement</span><span>${excitement.toFixed(2)}</span></div>
      <div class="bar excitement"><span style="width:${(excitement * 100).toFixed(1)}%"></span></div>
    </div>
  `;

  parts.recent.innerHTML = state.log.length
    ? `<ul>${[...state.log]
        .reverse()
        .map((entry) => {
          const tags = [
            entry.wasted ? "wasted" : "",
            entry.repeat ? "repeat" : "",
            entry.pattern ? "pattern" : "",
            !entry.wasted && !entry.repeat && !entry.pattern ? "new" : "",
          ].filter(Boolean);
          const thought = entry.thought
            ? `<br><span class="thought">“${esc(entry.thought)}”</span>`
            : "";
          return `<li>${esc(entry.action)} → ${esc(entry.target)} <em>${tags.join(", ")}</em> ${signed(entry.moodDelta)}${thought}</li>`;
        })
        .join("")}</ul>`
    : "<p class='quiet'>no actions yet</p>";

  const locks = activeLocks(state, now);
  parts.blocked.innerHTML = locks.length
    ? `<ul>${locks
        .map((lock) => {
          const left = Math.max(0, (lock.until - now) / 1000);
          return `<li><strong>${esc(lock.action)}</strong> · ${left.toFixed(0)}s<br>${esc(lock.reason)}</li>`;
        })
        .join("")}</ul>`
    : "<p class='quiet'>nothing blocked</p>";

  parts.news.innerHTML = `<p>${
    state.newsletter ? esc(state.newsletter.text) : "nothing new"
  }</p>`;

  parts.reading.innerHTML = state.reading
    ? `<p class="reading">${esc(state.reading.text)}</p>${
        state.reading.source
          ? `<p class="sub">${esc(state.reading.source)}</p>`
          : ""
      }${
        state.reading.error
          ? `<p class="sub">error: ${esc(state.reading.error)}</p>`
          : ""
      }`
    : "<p class='quiet'>nothing read yet</p>";

  parts.chat.innerHTML = state.messages.length
    ? `<ul class="chat">${[...state.messages]
        .reverse()
        .map(
          (message) =>
            `<li class="${message.from}"><strong>${
              message.from === "you" ? "you" : esc(CREATURE.name)
            }:</strong> ${esc(message.text)}</li>`,
        )
        .join("")}</ul>`
    : "<p class='quiet'>no messages yet</p>";

  parts.brief.innerHTML = `<pre>${esc(state.brief || "…")}</pre>`;
  if (parts.brainButton) {
    parts.brainButton.textContent = `Brain: ${brain.mode}`;
  }
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  tickDrift(state, dt);
  tickLocks(state, now);
  tickNewsletter(state, now);
  const news = state.newsletter?.text || "";
  if (news !== shownNews) {
    shownNews = news;
    world.setNewsletter(news);
  }
  world.update(dt);
  renderHud(now);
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
  lookup: startLookup,
  newsletter() {
    applyNewsletter(state, makeNewsletter(), performance.now());
  },
  lock() {
    return lockRandom(state, performance.now());
  },
  brain,
};

initHud();
window.addEventListener("resize", () => world.resize());
brain.probe();
runThink();
requestAnimationFrame(frame);
