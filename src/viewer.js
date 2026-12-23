// The viewer. It draws the world and the HUD from a server snapshot; it does
// not simulate, think, learn or decide anything. Close every tab and the
// server (src/sim.js) keeps going.
import { CONFIG, CREATURE, EMOTIONS } from "./config.js";
import { excitementOf, moodOf } from "./scoring.js";
import { canFollow, threadHasRead } from "./state.js";
import { createWorld } from "./world.js";
import { mountOfferingUI } from "./offering-ui.js";
import { dayPart, formatClock } from "./clock.js";
import { DEFAULT_TUNING, TUNING } from "./tuning.js";

const params = new URLSearchParams(location.search);
const view = document.querySelector("#view");
const hint = document.querySelector("#view-hint");
let debugNode = null;
let lastDebugAt = 0;

function hideHint() {
  if (hint) hint.hidden = true;
}

// Optional second lock on the admin listener. Loopback is the real boundary;
// this keeps the browser UI usable when PINO_ADMIN_TOKEN is set. It is only
// consulted on the admin page, and it is never written into the document.
// Declared before the first fetch: the module uses top-level await to load
// /api/world, so this must already be initialized when getJson runs.
let adminToken = "";
if (window.PINO_ADMIN === true) {
  try {
    adminToken = window.sessionStorage.getItem("pinoAdminToken") || "";
  } catch {
    adminToken = "";
  }
}

async function adminAwareFetch(path, options = {}) {
  const request = (token) =>
    token
      ? {
          ...options,
          headers: { ...(options.headers || {}), "X-Pino-Token": token },
        }
      : options;
  let res = await fetch(path, request(adminToken));
  if (res.status === 401 && window.PINO_ADMIN === true) {
    const entered = window.prompt("Admin token (leave blank if none is set)");
    if (entered) {
      adminToken = entered;
      try {
        window.sessionStorage.setItem("pinoAdminToken", entered);
      } catch {
        // Session storage can be unavailable; the in-memory token still works.
      }
      res = await fetch(path, request(adminToken));
    }
  }
  return res;
}

async function getJson(path) {
  const res = await adminAwareFetch(path, { cache: "no-store" });
  if (!res.ok) throw new Error(`${path} responded ${res.status}`);
  return res.json();
}

async function postJson(path, body) {
  const res = await adminAwareFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `${path} responded ${res.status}`);
  return data;
}

let manifestPayload;
try {
  manifestPayload = await getJson("/api/world");
} catch (error) {
  view.innerHTML = `<div class="view-error">Could not load the world: ${esc(
    error.message,
  )}</div>`;
  throw error;
}

const world = createWorld(view, {
  body: params.get("body") || CREATURE.body,
  manifest: manifestPayload.world,
  watch: params.get("watch") === "1",
  onInteract: hideHint,
});
if (params.get("debug") === "1") {
  window.__pinoWorld = world;
  debugNode = document.createElement("div");
  debugNode.className = "debug-overlay";
  view.appendChild(debugNode);
}

const parts = {};
const wantNotes = new Map();
const WINDOW_KEY = "wamdarius.windows.v2";
const WINDOW_ORDER = ["now", "offerings", "journal", "writings", "library", "mail", "videos", "memory", "preferences", "admin"];
const windowEls = new Map();
let windowPrefs = {};
let zTop = 30;
let activeWindow = "now";
let journalEntries = [];
let journalDays = [];
let writingPieces = [];
let libraryEntries = [];
let mailInfo = null;
let mailRecipients = [];
let mailLetters = [];
let memoryItems = [];
let memoryMeta = {
  forgotten: 0,
  sweepAt: 0,
  dayIndex: 0,
  dayLog: [],
  sections: {},
};
let dirtyHud = false;
let lastHudAt = 0;
let lastFrame = performance.now();
let shownNews = "";
let source = null;
let pendingTuning = {};
let tuningTimer = 0;
let lastEconomyKey = "";
let shownMailStatus = "";
let selectedVideo = "";
let shownVideoKey = "";
let offeringUi = null;

// A render-only copy of the server snapshot. Nothing here is authoritative.
const state = {
  emotions: { joy: 0.5, boredom: 0.5, anxiety: 0.5, loneliness: 0.5, anger: 0.5 },
  energy: 0.5,
  needs: { hunger: 0.25, rest: 0.15, curiosity: 0.35 },
  inventory: { berry: 0 },
  seen: 0,
  seenTotal: 0,
  want: null,
  wants: [],
  wantNextAt: 0,
  wantHistory: [],
  narrative: null,
  preferences: { memories: [], activities: [] },
  current: null,
  body: { x: 0, z: 0, heading: 0, speed: 0 },
  goal: null,
  phase: "idle",
  clock: 8 * 60,
  brain: { latencyMs: 0, raw: "" },
  brief: "",
  locks: [],
  newsletter: null,
  reading: null,
  wonder: null,
  thread: null,
  log: [],
  intervalSec: 8,
  thinkDue: 0,
  config: { ...DEFAULT_TUNING },
  economy: null,
  mail: null,
  video: null,
  mode: "connecting",
  lastError: "",
};

/* ------------------------------------------------------------------ util -- */

function esc(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escAttr(value) {
  return esc(value).replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function signed(value) {
  const text = Number(value || 0).toFixed(3);
  return value > 0 ? `+${text}` : text;
}

function clip(text, limit) {
  const clean = String(text || "").trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1)}…` : clean;
}

function money(value) {
  const currency = state.economy?.currency || "$";
  return `${currency}${Number(value || 0).toFixed(2)}`;
}

/* ------------------------------------------------------------------- HUD -- */

function isWindowOpen(name) {
  const el = windowEls.get(name);
  return Boolean(el && !el.hidden);
}

function clampNumber(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function readWindowPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(WINDOW_KEY) || "{}");
    windowPrefs = raw && typeof raw === "object" ? raw : {};
  } catch {
    windowPrefs = {};
  }
}

function saveWindowPrefs() {
  const data = { ...windowPrefs };
  for (const [name, el] of windowEls) {
    if (el.hidden) {
      data[name] = { ...(data[name] || {}), open: false };
      continue;
    }
    const rect = el.getBoundingClientRect();
    data[name] = {
      open: true,
      x: Math.round(rect.left),
      y: Math.round(rect.top),
    };
  }
  windowPrefs = data;
  try {
    localStorage.setItem(WINDOW_KEY, JSON.stringify(data));
  } catch {
    // A blocked localStorage should not stop the page.
  }
}

function applyWindowPosition(el, x, y) {
  const width = el.offsetWidth || 390;
  const height = el.offsetHeight || 320;
  const maxX = Math.max(8, window.innerWidth - width - 8);
  const maxY = Math.max(
    8,
    window.innerHeight - Math.min(height, window.innerHeight - 16) - 8,
  );
  el.style.left = `${clampNumber(x, 8, maxX)}px`;
  el.style.top = `${clampNumber(y, 8, maxY)}px`;
}

function bringToFront(name) {
  const el = windowEls.get(name);
  if (!el || el.hidden) return;
  activeWindow = name;
  zTop += 1;
  el.style.zIndex = String(zTop);
}

function refreshWindow(name) {
  if (name === "journal") {
    renderJournal();
    refreshJournal();
  }
  if (name === "writings") {
    renderWritings();
    refreshWritings();
  }
  if (name === "library") {
    renderLibrary();
    refreshLibrary();
  }
  if (name === "mail") {
    renderMail();
    refreshMail();
  }
  if (name === "videos") renderVideos();
  if (name === "memory") {
    renderMemory();
    refreshMemory();
  }
  if (name === "offerings") offeringUi?.refresh();
  if (name === "preferences") renderPreferences();
  if (name === "admin") renderAdmin();
}

function openWindow(name) {
  const el = windowEls.get(name);
  if (!el) return;
  const pref = windowPrefs[name];
  const openCount = WINDOW_ORDER.filter(isWindowOpen).length;
  el.hidden = false;
  const x = Number.isFinite(pref?.x)
    ? pref.x
    : 132 + (openCount % 3) * 26;
  const y = Number.isFinite(pref?.y)
    ? pref.y
    : 20 + (openCount % 3) * 22;
  applyWindowPosition(el, x, y);
  const body = el.querySelector(".window-body");
  if (body) body.scrollTop = 0;
  bringToFront(name);
  syncRail();
  refreshWindow(name);
  saveWindowPrefs();
}

function closeWindow(name) {
  const el = windowEls.get(name);
  if (!el) return;
  el.hidden = true;
  if (activeWindow === name) activeWindow = "";
  syncRail();
  saveWindowPrefs();
}

function syncRail() {
  for (const button of document.querySelectorAll("[data-open]")) {
    button.setAttribute("aria-pressed", String(isWindowOpen(button.dataset.open)));
  }
}

function startWindowDrag(name, el, handle, event) {
  if (event.button !== 0 || event.target.closest("[data-close]")) return;
  const rect = el.getBoundingClientRect();
  const start = {
    x: event.clientX,
    y: event.clientY,
    left: rect.left,
    top: rect.top,
  };
  event.preventDefault();
  bringToFront(name);

  const onMove = (moveEvent) => {
    applyWindowPosition(
      el,
      start.left + moveEvent.clientX - start.x,
      start.top + moveEvent.clientY - start.y,
    );
  };
  const onEnd = () => {
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerup", onEnd);
    document.removeEventListener("pointercancel", onEnd);
    saveWindowPrefs();
  };
  document.addEventListener("pointermove", onMove);
  document.addEventListener("pointerup", onEnd);
  document.addEventListener("pointercancel", onEnd);
}

function initWindows() {
  readWindowPrefs();
  for (const el of document.querySelectorAll(".window[data-panel]")) {
    const name = el.dataset.panel;
    windowEls.set(name, el);
    el.addEventListener("pointerdown", () => bringToFront(name));
    el.querySelector(".window-close")?.addEventListener("click", (event) => {
      event.stopPropagation();
      closeWindow(name);
    });
    const handle = el.querySelector(".window-head");
    handle?.addEventListener("pointerdown", (event) => {
      startWindowDrag(name, el, handle, event);
    });
  }
  document.querySelector(".rail-nav")?.addEventListener("click", (event) => {
    const name = event.target.closest("[data-open]")?.dataset.open;
    if (name) openWindow(name);
  });
  window.addEventListener("resize", () => {
    for (const el of windowEls.values()) {
      if (el.hidden) continue;
      const rect = el.getBoundingClientRect();
      applyWindowPosition(el, rect.left, rect.top);
    }
  });
}

function restoreWindows() {
  // Snapshot the names first: opening one window persists the others as
  // closed, so the preferences must not be re-read after the first open.
  const names = WINDOW_ORDER.filter((name) => windowPrefs[name]?.open);
  for (const name of names) openWindow(name);
  if (!names.length) openWindow("now");
  syncRail();
}

function initHud() {
  for (const el of document.querySelectorAll("[data-part]")) {
    parts[el.dataset.part] = el;
  }
  parts.name.textContent = CREATURE.name;
  parts.tagline.textContent = CREATURE.tagline;
  parts.avatar.textContent = CREATURE.name.slice(0, 1).toUpperCase();
  parts.modeChip = parts.mode.closest("button");

  parts.want?.addEventListener("input", (event) => {
    const field = event.target.closest("[data-resolve-note]");
    if (!field) return;
    wantNotes.set(field.dataset.resolveNote, field.value);
  });
  parts.want?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-resolve-want]");
    if (!button) return;
    const id = button.dataset.resolveWant;
    const field = parts.want.querySelector(
      `[data-resolve-note="${CSS.escape(id)}"]`,
    );
    const note = String(field?.value || wantNotes.get(id) || "").trim();
    const error = button.parentElement?.querySelector("[data-resolve-error]");
    if (note.length < 3) {
      if (error) {
        error.hidden = false;
        error.textContent = "Say what you did to solve it first.";
      }
      field?.focus();
      return;
    }
    button.disabled = true;
    postJson("/api/wants/resolve", { id, note })
      .then(() => {
        wantNotes.delete(id);
        return Promise.all([refreshAll(), refreshLibrary()]);
      })
      .catch((err) => {
        button.disabled = false;
        if (error) {
          error.hidden = false;
          error.textContent = err.message;
        }
      });
  });

  initWindows();

  const recallForm = document.querySelector("#recall-form");
  const recallInput = document.querySelector("#recall-input");
  recallForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const query = recallInput.value.trim();
    if (!query) return;
    askMemory(query);
    recallInput.value = "";
  });

  const mailForm = document.querySelector("#mail-recipient-form");
  mailForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = document.querySelector("#mail-name")?.value.trim() || "";
    const address = document.querySelector("#mail-address")?.value.trim() || "";
    const note = document.querySelector("#mail-note")?.value.trim() || "";
    const consent = Boolean(document.querySelector("#mail-consent")?.checked);
    if (!address || !consent) return;
    const button = mailForm.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    postJson("/api/admin/mail/recipient", { name, address, note, consent })
      .then(() => {
        mailForm.reset();
        document.querySelector("#mail-consent").checked = true;
        return refreshMail();
      })
      .catch((error) => {
        window.alert(error.message);
      })
      .finally(() => {
        if (button) button.disabled = false;
      });
  });

  document.querySelector("#app").addEventListener("click", onControl);
  renderTuning();
  renderJournal();
  renderMemory();
  renderMail();
  renderVideos();
  offeringUi = mountOfferingUI({
    root: parts.offerings,
    onChange: (payload) => world.setOfferings(payload.world || []),
  });
  restoreWindows();
}

function onControl(event) {
  const videoButton = event.target?.closest?.("[data-video-id]");
  if (videoButton) {
    selectedVideo = videoButton.dataset.videoId || "";
    renderVideos();
    return;
  }

  const buyButton = event.target?.closest?.("[data-buy]");
  if (buyButton) {
    buyButton.disabled = true;
    postJson("/api/market/buy", { id: buyButton.dataset.buy })
      .catch((error) => {
        buyButton.disabled = false;
        console.warn(error);
      });
    return;
  }

  const approvalButton = event.target?.closest?.("[data-approval]");
  if (approvalButton) {
    approvalButton.disabled = true;
    postJson("/api/admin/approval", {
      id: approvalButton.dataset.approval,
      decision: approvalButton.dataset.decision,
    }).catch((error) => {
      approvalButton.disabled = false;
      console.warn(error);
    });
    return;
  }

  const mailRemove = event.target?.closest?.("[data-mail-remove]");
  if (mailRemove) {
    postJson("/api/admin/mail/remove", { id: mailRemove.dataset.mailRemove })
      .then(() => refreshMail())
      .catch((error) => console.warn(error));
    return;
  }

  const forgetButton = event.target?.closest?.("[data-forget-id]");
  if (forgetButton) {
    postJson("/api/admin/memory", {
      id: forgetButton.dataset.forgetId,
    })
      .then(() => refreshMemory())
      .catch((error) => console.warn(error));
    return;
  }

  const act = event.target?.closest?.("[data-act]")?.dataset.act;
  if (!act) return;
  if (act === "think") {
    postJson("/api/admin/action", { action: "think" }).catch((error) =>
      console.warn(error),
    );
  } else if (act === "news") {
    postJson("/api/admin/action", { action: "news" }).catch((error) =>
      console.warn(error),
    );
  } else if (act === "lock") {
    postJson("/api/admin/action", { action: "lock" }).catch((error) =>
      console.warn(error),
    );
  } else if (act === "lookup") {
    const topic = window.prompt("Look up what?");
    if (topic && topic.trim()) {
      postJson("/api/world/lookup", { topic: topic.trim() }).catch((error) =>
        console.warn(error),
      );
    }
  } else if (act === "brain") {
    const order = ["fake", "auto", "ollama"];
    const next = order[(order.indexOf(state.mode) + 1) % order.length];
    postJson("/api/admin/brain", { mode: next }).catch((error) =>
      console.warn(error),
    );
  } else if (act === "clear-journal") {
    if (!journalEntries.length) return;
    if (window.confirm("Clear every journal entry?")) {
      postJson("/api/admin/action", { action: "clear-journal" })
        .then(() => {
          journalEntries = [];
          renderJournal();
        })
        .catch((error) => console.warn(error));
    }
  } else if (act === "clear-mail") {
    if (!mailLetters.length) return;
    if (window.confirm("Clear every saved letter? The files under data/outbox/ stay.")) {
      postJson("/api/admin/mail/clear", {})
        .then(() => refreshMail())
        .catch((error) => console.warn(error));
    }
  } else if (act === "age-memory") {
    if (
      window.confirm(
        "Age memory by two weeks? Facts that have not been recalled may be forgotten.",
      )
    ) {
      postJson("/api/admin/action", { action: "age-memory", days: 14 }).catch(
        (error) => console.warn(error),
      );
    }
  } else if (act === "reset-tuning") {
    postJson("/api/admin/action", { action: "reset-tuning" })
      .then((result) => {
        if (result?.config) applyConfig(result.config);
      })
      .catch((error) => console.warn(error));
  } else if (act === "sleep") {
    postJson("/api/admin/action", { action: "sleep" })
      .then((result) => {
        if (result?.ok) refreshMemory();
      })
      .catch((error) => console.warn(error));
  } else if (act === "hungry") {
    postJson("/api/admin/action", { action: "hungry" }).catch((error) =>
      console.warn(error),
    );
  } else if (act === "reset") {
    if (
      window.confirm(
        "Reset the creature's mood, energy, body and recent log? Memory, offerings and the journal stay.",
      )
    ) {
      postJson("/api/admin/action", { action: "reset" }).catch((error) =>
        console.warn(error),
      );
    }
  }
}

const WANT_KIND_LABELS = {
  world: "change to the world",
  tool: "tool",
  action: "action",
  object: "object",
  anything: "anything",
};

function renderWant() {
  if (!parts.want) return;
  const active = document.activeElement;
  if (active?.tagName === "TEXTAREA" && parts.want.contains(active)) return;
  const wants = Array.isArray(state.wants)
    ? state.wants
    : state.want
      ? [state.want]
      : [];
  const history = Array.isArray(state.wantHistory) ? state.wantHistory : [];
  const nextAt = Number(state.wantNextAt) || 0;
  if (!wants.length) {
    const canAsk = !state.lastWantAt || Date.now() >= nextAt;
    const left = nextAt > Date.now() ? nextAt - Date.now() : 0;
    const hours = Math.ceil(left / (60 * 60 * 1000));
    parts.want.innerHTML = `<div class="kicker">No want today</div>
      <p class="quiet">${
        canAsk
          ? "He has not chosen today's want yet."
          : `He is between wants. The next one comes in about ${hours} hour${
              hours === 1 ? "" : "s"
            }.`
      }</p>
      ${
        history.length
          ? `<p class="sub">last: “${esc(history.at(-1).text)}” ${
              history.at(-1).fulfilled ? "· fulfilled" : "· let go"
            }</p>`
          : ""
      }`;
    return;
  }
  const seenText = new Set();
  const recent = history
    .slice()
    .reverse()
    .filter((item) => {
      const key = String(item.text || "").toLowerCase();
      if (!key || seenText.has(key)) return false;
      seenText.add(key);
      return true;
    })
    .slice(0, 3)
    .map(
      (item) =>
        `<li>“${esc(item.text)}” <em>${item.fulfilled ? "fulfilled" : "let go"}</em></li>`,
    )
    .join("");
  parts.want.innerHTML = `<div class="kicker">He wants</div>
    <ul class="want-list">
      ${wants
        .map((want) => {
          const minutes = Math.max(
            1,
            Math.round((Date.now() - (want.at || Date.now())) / 60000),
          );
          return `<li class="want-item">
            <p class="want-text">“${esc(want.text)}”</p>
            ${want.why ? `<p class="want-why">${esc(want.why)}</p>` : ""}
            <p class="sub"><span class="chip want-kind">${esc(
              WANT_KIND_LABELS[want.kind] || want.kind || "anything",
            )}</span> asked ${minutes}m ago</p>
            <div class="want-resolve">
              <textarea data-resolve-note="${escAttr(want.id)}" rows="2" maxlength="500"
                placeholder="What did you do to solve it?">${esc(
                  wantNotes.get(want.id) || "",
                )}</textarea>
              <button class="btn" type="button" data-resolve-want="${escAttr(
                want.id,
              )}">Mark resolved</button>
              <p class="sub want-resolve-error" data-resolve-error hidden></p>
            </div>
          </li>`;
        })
        .join("")}
    </ul>
    ${recent ? `<div class="kicker want-recent">Lately</div><ul class="list want-history">${recent}</ul>` : ""}
    <p class="sub want-scope">One new want per real day. Unresolved wants stack up; completed ones go to the Library with the note that resolved them.</p>`;
}

function renderPreferences() {
  if (!parts.preferences) return;
  const preferences = state.preferences || {};
  const memories = Array.isArray(preferences.memories)
    ? preferences.memories
    : [];
  const activities = Array.isArray(preferences.activities)
    ? preferences.activities
    : [];
  const maxCount = activities.reduce(
    (max, item) => Math.max(max, Number(item.count) || 0),
    0,
  );
  parts.preferences.innerHTML = `
    <div class="soft-card">
      <div class="kicker">Favorite memories</div>
      ${
        memories.length
          ? `<ul class="list pref-memories">${memories
              .map((memory) => {
                const meta = [
                  `held ${Number(memory.strength || 0).toFixed(2)}`,
                  memory.uses ? `recalled ${memory.uses}×` : "not recalled yet",
                  memory.about ? `about ${memory.about}` : "",
                ]
                  .filter(Boolean)
                  .join(" · ");
                return `<li>${esc(memory.text)}<br><em>${esc(meta)}</em></li>`;
              })
              .join("")}</ul>`
          : `<p class="quiet">Nothing yet. He has not kept anything long enough to call it a favorite.</p>`
      }
    </div>
    <div class="soft-card">
      <div class="kicker">Favorite activities</div>
      ${
        activities.length
          ? `<ul class="list pref-activities">${activities
              .map((item) => {
                const width = maxCount
                  ? ((Number(item.count) || 0) / maxCount) * 100
                  : 0;
                return `<li>${esc(String(item.action).replaceAll("_", " "))}
                  <span class="delta">${Number(item.count) || 0}×</span>
                  <div class="bar pref-bar"><span style="width:${width.toFixed(1)}%"></span></div>
                </li>`;
              })
              .join("")}</ul>`
          : `<p class="quiet">No habits yet. He has only just started.</p>`
      }
    </div>
    <p class="sub">Favorites are earned: memories are ranked by how strongly they are held and how often he returns to them, and activities by what he actually chooses.</p>
  `;
}

function renderNow(now) {
  const mood = moodOf(state.emotions);
  const excitement = excitementOf(state.emotions, state.energy);
  const countdown = state.thinkDue
    ? Math.max(0, (state.thinkDue - now) / 1000)
    : 0;
  const current = state.current;
  const narrative = state.narrative || {};

  const line = current
    ? `${current.action} → ${current.target || "—"}`
    : "just waking up";
  const error = state.lastError ? ` · brain: ${state.lastError}` : "";

  const fallback = {
    rightNow: current
      ? `Wamdarius is ${line.replace(" → ", " somewhere near ")}.`
      : "Wamdarius is just waking up.",
    whyThere: current?.thought || "There is no large reason. It was the next thing to do.",
    whereStand: state.seenTotal
      ? `He has noticed ${state.seen} of the ${state.seenTotal} things in the district.`
      : "He is still getting his bearings.",
    meansToDo:
      state.wants?.[0]?.text ||
      state.want?.text ||
      "He has no plan beyond what catches his attention next.",
    changedLately: "Not much has changed yet.",
  };

  parts.now.innerHTML = `
    <div class="summary-kicker">right now</div>
    <p class="summary-lead">${esc(narrative.rightNow || fallback.rightNow)}</p>
    <div class="summary-block">
      <h4>why he is there</h4>
      <p>${esc(narrative.whyThere || fallback.whyThere)}</p>
    </div>
    <div class="summary-block">
      <h4>where things stand</h4>
      <p>${esc(narrative.whereStand || fallback.whereStand)}</p>
    </div>
    <div class="summary-block">
      <h4>what he means to do</h4>
      <p>${esc(narrative.meansToDo || fallback.meansToDo)}</p>
    </div>
    <div class="summary-block">
      <h4>what changed lately</h4>
      <p>${esc(narrative.changedLately || fallback.changedLately)}</p>
    </div>
    <p class="summary-meta">${esc(dayPart(state.clock))} · ${esc(formatClock(state.clock))} · next thought in ${countdown.toFixed(0)}s${esc(error)}</p>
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
    <h3>Needs</h3>
    ${[
      ["hunger", "hungry"],
      ["rest", "tired"],
      ["curiosity", "curious"],
    ]
      .map(([key, label]) => {
        const value = Number(state.needs?.[key] || 0);
        return `<div class="meter need ${key}">
          <div class="meter-label"><span>${label}</span><span>${value.toFixed(2)}</span></div>
          <div class="bar ${key}"><span style="width:${(value * 100).toFixed(1)}%"></span></div>
        </div>`;
      })
      .join("")}
    <p class="sub">${Number(state.inventory?.berry || 0)} berr${
      Number(state.inventory?.berry || 0) === 1 ? "y" : "ies"
    } in the inventory</p>
  `;

  renderWant();
  if (isWindowOpen("preferences")) renderPreferences();
  if (parts["mind-note"]) {
    const thought = state.current?.thought || "";
    const curious = state.wonder?.text || "";
    if (!thought && !curious) {
      parts["mind-note"].hidden = true;
    } else {
      parts["mind-note"].hidden = false;
      parts["mind-thought"].innerHTML = thought
        ? `<b>thinking</b>${esc(thought)}`
        : "";
      parts["mind-curious"].innerHTML = curious
        ? `<b>curious</b>${esc(curious)}`
        : "";
    }
  }
  parts.recent.innerHTML = state.log.length
    ? `<ul class="list">${[...state.log]
        .reverse()
        .map((entry) => {
          const mark = entry.wasted
            ? "blocked"
            : entry.rut
              ? "rut"
              : entry.pattern
                ? "pattern"
                : entry.repeat
                  ? "repeat"
                  : "new";
          const dir = entry.moodDelta >= 0 ? "up" : "down";
          return `<li>${esc(entry.action)} → ${esc(entry.target || "—")}${entry.food ? ` · ${esc(entry.food)}` : ""} <em>${mark}</em><span class="delta ${dir}">${signed(entry.moodDelta)}</span></li>`;
        })
        .join("")}</ul>`
    : "<p class='quiet'>No actions yet.</p>";

  const locks = state.locks;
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
      <div class="kicker">District</div>
      <p>${
        state.seenTotal
          ? `He has noticed ${state.seen} of ${state.seenTotal} things. The rest is still unknown until he wanders into it.`
          : "He is still getting his bearings."
      }</p>
    </div>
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
    parts.mode.textContent = state.mode;
    parts.modeChip?.classList.toggle("live", state.mode !== "fake");
  }
  if (parts.brief && isWindowOpen("admin")) {
    parts.brief.innerHTML = `<pre>${esc(state.brief || "…")}</pre>`;
    renderBrain();
  }
  renderEconomy();
}

/* -------------------------------------------------------------- economy -- */

function economyKey(economy) {
  if (!economy) return "";
  // nextMarketAt changes on the server's clock, not because anything visible
  // changed, so it stays out of the repaint key.
  const { nextMarketAt: _next, ...rest } = economy;
  return JSON.stringify(rest);
}

function renderEconomy() {
  if (!parts.market) return;
  const economy = state.economy;
  const key = economyKey(economy);
  if (key === lastEconomyKey) return;
  lastEconomyKey = key;

  if (!economy) {
    parts.market.innerHTML =
      "<p class='quiet'>The market is waking up.</p>";
    if (parts.approvals) {
      parts.approvals.innerHTML = "<p class='quiet'>Nothing waiting.</p>";
    }
    if (parts.ledger) parts.ledger.innerHTML = "<p class='quiet'>No ledger yet.</p>";
    return;
  }
  renderMarket(economy);
  renderApprovals(economy);
  renderLedger(economy);
}

function marketItem(creation) {
  return `<div class="market-item">
    <img class="thumb" src="${esc(creation.svgUrl)}" alt="" loading="lazy" />
    <div class="mi-body">
      <b>${esc(creation.title)}</b>
      <span class="chip">${esc(creation.kind)}</span>
      <p class="sub">${esc(creation.why || "made in the district")}</p>
    </div>
    <div class="mi-buy">
      <b>${money(creation.price)}</b>
      <button class="btn primary" type="button" data-buy="${esc(creation.id)}">Buy</button>
    </div>
  </div>`;
}

function renderMarket(economy) {
  const ledger = economy.ledger || {};
  const caps = economy.caps || {};
  const market = economy.market || [];
  const creations = economy.creations || [];
  const drafts = creations.filter((item) => item.status === "draft").length;
  const listed = market.length;
  const sold = creations.filter((item) => item.status === "sold").length;
  const pending = economy.pending || 0;
  const goal = Math.max(1, Number(ledger.savingsGoal) || 1);
  const percent = Math.max(
    0,
    Math.min(100, (Number(ledger.balance || 0) / goal) * 100),
  );
  const latest = economy.marketEvent;

  parts.market.innerHTML = `
    <div class="soft-card">
      <div class="wallet">
        <b>${money(ledger.balance)}</b>
        <span>${money(ledger.savingsGoal)} goal</span>
      </div>
      <div class="progress"><span style="width:${percent.toFixed(1)}%"></span></div>
      <p class="sub">earned ${money(ledger.income)} · spent ${money(
        ledger.expenses,
      )} · today ${money(ledger.spentToday)}/${money(caps.maxDaily)}</p>
      <p class="sub">${drafts} draft${drafts === 1 ? "" : "s"} · ${pending} waiting · ${listed} for sale · ${sold} sold</p>
    </div>
    ${latest?.text ? `<p class="market-note">${esc(latest.text)}</p>` : ""}
    ${
      market.length
        ? market.map(marketItem).join("")
        : "<p class='quiet' style='margin-top:8px'>Nothing is listed right now.</p>"
    }
  `;
}

function renderApprovals(economy) {
  if (!parts.approvals) return;
  const pending = (economy.approvals || []).filter(
    (approval) => approval.status === "pending",
  );
  parts.approvals.innerHTML = pending.length
    ? pending
        .map(
          (approval) => `<div class="approval">
            <div>
              <b>${esc(approval.title)}</b>
              <p class="sub">list for ${money(approval.price)}</p>
            </div>
            <div class="row">
              <button class="btn primary" type="button" data-approval="${esc(
                approval.id,
              )}" data-decision="approve">Approve</button>
              <button class="btn ghost" type="button" data-approval="${esc(
                approval.id,
              )}" data-decision="reject">Reject</button>
            </div>
          </div>`,
        )
        .join("")
    : "<p class='quiet'>Nothing waiting. New listings stop here before they reach the market.</p>";
}

function renderLedger(economy) {
  if (!parts.ledger) return;
  const ledger = economy.ledger || {};
  const caps = economy.caps || {};
  const sold = (economy.creations || [])
    .filter((item) => item.status === "sold")
    .sort((a, b) => b.soldAt - a.soldAt)
    .slice(0, 4);
  parts.ledger.innerHTML = `<div class="soft-card">
    <div class="ledger-grid">
      <div class="stat"><b>${money(ledger.balance)}</b><span>balance</span></div>
      <div class="stat"><b>${money(ledger.income)}</b><span>earned</span></div>
      <div class="stat"><b>${money(ledger.expenses)}</b><span>spent</span></div>
      <div class="stat"><b>${money(ledger.spentToday)}</b><span>today / ${money(
        caps.maxDaily,
      )}</span></div>
    </div>
    <p class="sub">per purchase ${money(caps.maxPurchase)} · lifetime ${money(
      ledger.lifetimeSpent,
    )} / ${money(caps.maxLifetime)} · goal ${money(ledger.savingsGoal)}</p>
    ${
      sold.length
        ? `<ul class="list">${sold
            .map(
              (item) =>
                `<li>${esc(item.title)} <em>${esc(
                  item.buyer || "a buyer",
                )}</em><span class="delta up">${money(item.price)}</span></li>`,
            )
            .join("")}</ul>`
        : ""
    }
  </div>`;
}

function sparkline(values) {
  if (!values || values.length < 2) return "";
  const width = 260;
  const height = 34;
  // Kept tiny on purpose: the viewer should not need the journal module just
  // for one polyline.
  const span = Math.max(1, values.length - 1);
  const pad = 3;
  const usable = height - pad * 2;
  const points = values
    .map((value, index) => {
      const x = pad + index * ((width - pad * 2) / span);
      const y = pad + (1 - value) * usable;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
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
  const time = new Date(entry.at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (entry.kind === "sale") {
    const sale = entry.sale || {};
    return `<article class="entry">
      <div class="entry-head">
        <time>${esc(time)}</time>
        <span class="chip joy">sold</span>
      </div>
      ${
        sale.creationId
          ? `<img class="thumb" src="/api/created/${esc(
              sale.creationId,
            )}.svg" alt="" loading="lazy" />`
          : ""
      }
      <p style="margin-top:8px">${esc(entry.text)}</p>
      <p class="stats">${esc(sale.buyer || "a buyer")} · ${money(
        sale.amount,
      )}</p>
    </article>`;
  }
  const stats = entry.stats || {};
  const top = (stats.top || [])
    .slice(0, 2)
    .map((item) => `${item.action} ×${item.count}`)
    .join(" · ");
  const from = Number(stats.moodStart || 0);
  const to = Number(stats.moodEnd || 0);
  const arrow = to - from > 0.01 ? "↑" : to - from < -0.01 ? "↓" : "→";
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

function writingCard(piece) {
  return `<article class="entry writing-card">
    <div class="entry-head">
      <b>${esc(piece.title)}</b>
      <span class="chip">${esc(piece.kind)}</span>
    </div>
    <p class="sub">liked ${Number(piece.love || 0).toFixed(2)} · ${
      piece.status === "published" ? "posted" : "in the notebook"
    } · ${esc(dayLabel(piece.createdAt))}</p>
    <p>${esc(clip(piece.body, 320))}</p>
    ${
      piece.body.length > 320
        ? `<details><summary class="sub">read the rest</summary><p>${esc(
            piece.body.slice(320),
          )}</p></details>`
        : ""
    }
  </article>`;
}

function renderWritings() {
  if (!parts.writings) return;
  const published = writingPieces.filter(
    (piece) => piece.status === "published",
  );
  const drafts = writingPieces.filter((piece) => piece.status !== "published");
  parts.writings.innerHTML = `
    <div class="row">
      <a class="btn" href="/writings" target="_blank" rel="noreferrer">Open reading page</a>
    </div>
    <h3>Posted</h3>
    ${
      published.length
        ? published.map(writingCard).join("")
        : `<p class="quiet">Nothing posted yet. He posts the pieces he likes most.</p>`
    }
    <h3>In the notebook</h3>
    ${
      drafts.length
        ? drafts.map(writingCard).join("")
        : `<p class="quiet">No drafts right now.</p>`
    }
  `;
}

async function refreshWritings() {
  try {
    const data = await getJson("/api/writings");
    writingPieces = data.pieces || [];
    renderWritings();
  } catch (error) {
    console.warn("could not load writings:", error.message);
  }
}

function libraryCard(entry) {
  return `<article class="entry library-card">
    <div class="entry-head">
      <b>${esc(entry.title)}</b>
      <span class="chip">${entry.kind === "want" ? "completed want" : "24-day archive"}</span>
    </div>
    <p class="sub">${esc(dayLabel(entry.at))} · ${
      entry.kind === "want" ? "resolved" : "compressed"
    }</p>
    <p>${esc(entry.summary)}</p>
    ${
      entry.body
        ? `<details><summary class="sub">the working</summary><p>${esc(
            clip(entry.body, 900),
          )}</p></details>`
        : ""
    }
  </article>`;
}

function renderLibrary() {
  if (!parts.library) return;
  const wants = libraryEntries.filter((entry) => entry.kind === "want");
  const cycles = libraryEntries.filter((entry) => entry.kind === "day-cycle");
  parts.library.innerHTML = `
    <div class="row">
      <a class="btn" href="/library" target="_blank" rel="noreferrer">Open archive page</a>
    </div>
    <h3>Completed wants</h3>
    ${
      wants.length
        ? wants.map(libraryCard).join("")
        : `<p class="quiet">Nothing resolved yet. Mark a want resolved and the note lands here.</p>`
    }
    <h3>Day cycles</h3>
    ${
      cycles.length
        ? cycles.map(libraryCard).join("")
        : `<p class="quiet">Every 24 in-world days become one compressed entry here.</p>`
    }
  `;
}

async function refreshLibrary() {
  try {
    const data = await getJson("/api/library");
    libraryEntries = data.entries || [];
    renderLibrary();
  } catch (error) {
    console.warn("could not load library:", error.message);
  }
}

function mailStatusLabel(status) {
  if (status === "sent") return "sent";
  if (status === "outbox") return "saved to outbox";
  if (status === "failed") return "failed";
  return "sending";
}

function renderMail() {
  if (!parts.mail) return;
  const info = mailInfo || {};
  const snapshot = state.mail || {};
  const address = info.address || snapshot.address || "…";
  const delivery = info.delivery || snapshot.delivery || "outbox";
  const offer = info.offer;
  const isReady =
    typeof snapshot.ready === "boolean"
      ? snapshot.ready
      : Boolean(offer?.ok);
  const ready = isReady
    ? "ready to write"
    : esc(snapshot.reason || offer?.reason || "not ready");
  const remaining = Number.isFinite(snapshot.remaining)
    ? snapshot.remaining
    : Number.isFinite(offer?.remaining)
      ? offer.remaining
      : "–";
  const recipients = mailRecipients.length
    ? `<ul class="list">${mailRecipients
        .map(
          (recipient) => `<li>
            <b>${esc(recipient.name)}</b>
            <em>${esc(recipient.address)}</em>
            ${
              recipient.active === false
                ? `<span class="chip">paused</span>`
                : ""
            }
            <button class="btn ghost" type="button" data-mail-remove="${escAttr(
              recipient.id,
            )}">remove</button>
            <div class="sub">${
              recipient.consentAt
                ? `asked ${esc(
                    new Date(recipient.consentAt).toLocaleDateString([], {
                      month: "short",
                      day: "numeric",
                    }),
                  )}`
                : "consent not recorded"
            }${recipient.note ? ` · ${esc(recipient.note)}` : ""}</div>
          </li>`,
        )
        .join("")}</ul>`
    : `<p class="quiet">No one has asked yet. Add a permitted recipient below.</p>`;
  const letters = mailLetters.length
    ? mailLetters
        .map(
          (letter) => `<article class="soft-card">
            <div class="entry-head">
              <b>${esc(letter.subject)}</b>
              <span class="chip">${esc(mailStatusLabel(letter.status))}</span>
            </div>
            <p class="sub">to ${esc(letter.to?.name || "someone")} &lt;${esc(
              letter.to?.address || "",
            )}&gt; · ${esc(
              new Date(letter.at).toLocaleString([], {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              }),
            )}</p>
            <p class="mail-letter">${esc(clip(letter.body, 900))}</p>
            ${
              letter.error
                ? `<p class="sub">delivery error: ${esc(letter.error)}</p>`
                : ""
            }
          </article>`,
        )
        .join("")
    : `<p class="quiet">He has not sent a letter yet.</p>`;
  parts.mail.innerHTML = `
    <div class="soft-card">
      <div class="kicker">His address</div>
      <p><b>${esc(address)}</b></p>
      <p class="sub">${
        delivery === "smtp" ? "SMTP relay configured" : "local outbox only - no relay configured (set PINO_SMTP_HOST and PINO_MAIL_FROM)"
      } · ${ready} · ${remaining} left today</p>
      <p class="sub">He writes at the post office, only to people who asked to hear from him, and only when he has something specific to ask or tell them.</p>
      ${
        info.lastError
          ? `<p class="sub">last delivery error: ${esc(info.lastError)}</p>`
          : ""
      }
    </div>
    <h3>Permitted recipients</h3>
    ${recipients}
    <h3>Letters</h3>
    <div class="row">
      <button class="btn ghost" type="button" data-act="clear-mail">Clear letters</button>
    </div>
    ${letters}
  `;
}

async function refreshMail() {
  if (!parts.mail) return;
  try {
    const data = await getJson("/api/admin/mail");
    mailInfo = data;
    mailRecipients = data.recipients || [];
    mailLetters = data.outbox || [];
    renderMail();
  } catch (error) {
    parts.mail.innerHTML = `<div class="soft-card">
      <div class="kicker">Mail</div>
      <p class="sub">${esc(error.message)}</p>
      <p class="sub">The recipient list and outbox are admin-only; open this page on the server machine.</p>
    </div>`;
  }
}

function videoCard(video, active) {
  return `<button class="video-card${active ? " active" : ""}" type="button" data-video-id="${escAttr(
    video.id,
  )}">
    <img src="${escAttr(
      video.thumbnail,
    )}" alt="" loading="lazy" referrerpolicy="no-referrer" />
    <b>${esc(video.title)}</b>
    <span>${esc(video.channel || "YouTube")}${
      video.duration ? ` · ${esc(video.duration)}` : ""
    }</span>
  </button>`;
}

function renderVideos() {
  if (!parts.videos) return;
  const pack = state.video || {};
  const feed = pack.feed;
  if (!feed) {
    const reason = pack.offer?.ok
      ? "the screen is ready"
      : pack.offer?.reason || "he has not found a screen yet";
    parts.videos.innerHTML = `<div class="soft-card">
      <div class="kicker">Screen</div>
      <p class="sub">No feed yet — ${esc(reason)}.</p>
      <p class="sub">He watches at the internet cafe. A session is a few short videos, then he looks up again.</p>
    </div>`;
    return;
  }
  const videos = Array.isArray(feed.videos) ? feed.videos : [];
  const selected =
    videos.find((video) => video.id === selectedVideo) || videos[0] || null;
  const count = Math.min(videos.length, CONFIG.video.sessionVideos);
  const status = pack.scrolling
    ? `scrolling · ${count} clips`
    : feed.status === "loading"
      ? "the screen is loading"
      : feed.status === "empty"
        ? "the feed came back empty"
        : feed.status === "error"
          ? "the screen would not load"
          : feed.status === "finished"
            ? "he put the screen down"
            : "ready";
  const embed =
    selected && /^[A-Za-z0-9_-]{11}$/.test(selected.id)
      ? `<div class="video-frame">
          <iframe
            src="https://www.youtube-nocookie.com/embed/${escAttr(
              selected.id,
            )}?rel=0&modestbranding=1"
            title="${escAttr(selected.title)}"
            allow="encrypted-media; picture-in-picture; fullscreen"
            allowfullscreen
            loading="lazy"
            referrerpolicy="no-referrer"
          ></iframe>
        </div>
        <p class="video-now">Now on screen: ${esc(selected.title)}${
          selected.channel ? ` · ${esc(selected.channel)}` : ""
        }</p>`
      : "";
  parts.videos.innerHTML = `
    <div class="soft-card">
      <div class="kicker">${pack.scrolling ? "Doomscrolling" : "Screen"}</div>
      <p><b>${esc(feed.query || "videos")}</b></p>
      <p class="sub">YouTube · ${esc(status)}${
        Number.isFinite(pack.offer?.remaining)
          ? ` · ${pack.offer.remaining} sessions left today`
          : ""
      }</p>
      ${feed.error ? `<p class="sub">${esc(feed.error)}</p>` : ""}
    </div>
    ${embed}
    ${
      videos.length
        ? `<h3>Feed</h3><div class="video-grid">${videos
            .map((video) => videoCard(video, selected?.id === video.id))
            .join("")}</div>`
        : ""
    }
    ${
      selected?.url
        ? `<p class="sub"><a href="${escAttr(
            selected.url,
          )}" target="_blank" rel="noreferrer">Open on YouTube</a></p>`
        : ""
    }
  `;
}

function renderJournal() {
  const daily = journalDays
    .slice(-8)
    .reverse()
    .map(
      (day) => `<div class="entry">
        <div class="entry-head"><b>Day ${day.day}</b><time>${esc(
          new Date(day.at).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        )}</time></div>
        <p>${esc(day.text)}</p>
        <p class="sub">compacted in-game day · ${esc(day.source || "template")}</p>
      </div>`,
    )
    .join("");
  if (!journalEntries.length && !daily) {
    parts.journal.innerHTML = `<div class="empty">
      <b>No entries yet</b>
      Every ${CONFIG.journal.everyMin} minutes Pino writes one summary of what he
      did and how it felt. The first one lands shortly.
    </div>`;
    return;
  }

  const groups = [];
  for (const entry of [...journalEntries].reverse()) {
    const label = dayLabel(entry.at);
    if (!groups.length || groups.at(-1).label !== label) {
      groups.push({ label, entries: [] });
    }
    groups.at(-1).entries.push(entry);
  }

  parts.journal.innerHTML = `${
    daily ? `<h3>Day summaries</h3>${daily}` : ""
  }${groups
    .map(
      (group) =>
        `<h3>${esc(group.label)}</h3>${group.entries.map(entryCard).join("")}`,
    )
    .join("")}`;
}

function ageLabel(at) {
  if (!at) return "unknown";
  const days = (Date.now() - at) / 86400000;
  if (days < 1) return `${Math.max(1, Math.round(days * 24))}h`;
  if (days < 60) return `${Math.round(days)}d`;
  return `${Math.round(days / 30)}mo`;
}

const SECTION_TITLES = {
  memory: "What I remember",
  skills: "What I've worked out",
  tools: "What the world lets me do",
};
const MEMORY_SECTIONS = ["memory", "skills", "tools"];

function memoryRow(memory) {
  const meta = [
    memory.source || "no source",
    `strength ${Number(memory.strength || 0).toFixed(2)}`,
    memory.uses ? `recalled ${memory.uses}×` : "not recalled yet",
    `from ${ageLabel(memory.addedAt)} ago`,
    memory.about ? `about ${memory.about}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const chip =
    Number(memory.strength || 0) < 0.3
      ? '<span class="chip">fading</span>'
      : "";
  return `<li>${esc(memory.text)} ${chip}
    <button class="btn ghost forget" type="button"
      data-forget-id="${escAttr(memory.id)}">Forget</button>
    <br><em>${esc(meta)}</em></li>`;
}

async function askMemory(query) {
  try {
    const result = await postJson("/api/memory/ask", { q: query });
    const hits = result.memories || [];
    parts.recall.innerHTML = `<div class="soft-card">
      <div class="kicker">“${esc(query)}”</div>
      ${
        hits.length
          ? `<ul class="list">${hits.map(memoryRow).join("")}</ul>`
          : `<p class="quiet">Nothing comes to mind. Memory only holds what he noticed, read or kept.</p>`
      }
    </div>`;
    return hits;
  } catch (error) {
    parts.recall.innerHTML = `<p class="quiet">${esc(error.message)}</p>`;
    return [];
  }
}

function renderMemory() {
  const items = memoryItems;
  if (!items.length) {
    parts.memory.innerHTML = `<div class="empty">
        <b>His mind is quiet</b>
        The mind starts empty. Reading, offerings and sleep add to it.
      </div>`;
    return;
  }

  const counts = memoryMeta?.sections || {};
  const faded = memoryMeta?.fading || 0;
  const day = Number(memoryMeta?.dayIndex || 0);
  const slept = memoryMeta?.lastSleepAt
    ? new Date(memoryMeta.lastSleepAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "not yet";
  const today = Array.isArray(memoryMeta?.dayLog) ? memoryMeta.dayLog.slice(-12) : [];

  const todayCard = `<div class="soft-card">
    <div class="kicker">Today · day ${day}</div>
    ${
      today.length
        ? `<ul class="list">${today
            .slice()
            .reverse()
            .map(
              (entry) =>
                `<li>${esc(entry.clock || "")} ${esc(
                  entry.action || entry.kind || "",
                )}${entry.target ? ` → ${esc(entry.target)}` : ""} <em>${
                  entry.thought ? esc(clip(entry.thought, 90)) : ""
                }</em></li>`,
            )
            .join("")}</ul>`
        : "<p class='quiet'>Nothing written down yet today.</p>"
    }
  </div>`;

  parts.memory.innerHTML =
    `<p class="quiet">${items.length} memories · ${MEMORY_SECTIONS.map(
      (section) => `${counts[section] || 0} ${section}`,
    ).join(" / ")} · ${faded} fading · ${memoryMeta?.forgotten || 0} forgotten · slept ${esc(
      slept,
    )}</p>` +
    todayCard +
    MEMORY_SECTIONS.map((section) => {
      const list = items
        .filter((memory) => memory.section === section)
        .sort((a, b) => b.strength - a.strength);
      if (!list.length) return "";
      return `<h3>${esc(SECTION_TITLES[section])}</h3>
        <div class="soft-card"><ul class="list">${list
          .map(memoryRow)
          .join("")}</ul></div>`;
    }).join("");
}

/* ------------------------------------------------------------ admin/UI -- */

function formatTuning(item, value) {
  return `${Number(value).toFixed(item.digits)}${item.suffix || ""}`;
}

function renderTuning() {
  parts.tuning.innerHTML = TUNING.map(
    (item) => `<div class="slider">
      <div class="top">
        <span>${esc(item.label)}</span>
        <output>${formatTuning(item, state.config[item.key] ?? DEFAULT_TUNING[item.key])}</output>
      </div>
      <input
        type="range"
        data-key="${item.key}"
        min="${item.min}"
        max="${item.max}"
        step="${item.step}"
        value="${state.config[item.key] ?? DEFAULT_TUNING[item.key]}"
      />
    </div>`,
  ).join("");

  parts.tuning.addEventListener("input", (event) => {
    const input = event.target;
    if (input.type !== "range") return;
    const item = TUNING.find((entry) => entry.key === input.dataset.key);
    if (!item) return;
    const value = Number(input.value);
    // Optimistic: show it now, let the next snapshot confirm or correct it.
    state.config[item.key] = value;
    outputFor(item).textContent = formatTuning(item, value);
    pendingTuning[item.key] = value;
    clearTimeout(tuningTimer);
    tuningTimer = setTimeout(() => {
      const patch = pendingTuning;
      pendingTuning = {};
      postJson("/api/config", { patch }).catch((error) => console.warn(error));
    }, 150);
  });
}

function outputFor(item) {
  return parts.tuning
    .querySelector(`input[data-key="${item.key}"]`)
    ?.parentElement.querySelector("output");
}

function applyConfig(config) {
  if (!config) return;
  state.config = { ...state.config, ...config };
  const focused = document.activeElement;
  for (const item of TUNING) {
    if (focused?.dataset?.key === item.key) continue;
    const value = state.config[item.key];
    if (typeof value !== "number") continue;
    const input = parts.tuning?.querySelector(`input[data-key="${item.key}"]`);
    if (input) input.value = String(value);
    const output = outputFor(item);
    if (output) output.textContent = formatTuning(item, value);
  }
}

function renderAdmin() {
  parts.brief.innerHTML = `<pre>${esc(state.brief || "…")}</pre>`;
  renderBrain();
  refreshFetchLog();
  renderEconomy();
}

function renderBrain() {
  if (!parts.brain) return;
  const brain = state.brain || {};
  parts.brain.innerHTML = `<div class="soft-card">
    <div class="ledger-grid">
      <div class="stat"><b>${esc(state.mode)}</b><span>mode</span></div>
      <div class="stat"><b>${Number(brain.latencyMs || 0)}ms</b><span>last think</span></div>
    </div>
    ${
      state.lastError
        ? `<p class="sub">error: ${esc(state.lastError)}</p>`
        : `<p class="sub">no brain error</p>`
    }
    <p class="sub">learning: ${
      state.mode === "fake"
        ? "off — the fake brain can act, forage and sleep-template, but it does not distil web pages or write model memories."
        : "on — readings are distilled and sleep consolidation uses the model."
    }</p>
    <pre>${esc(brain.raw || "no raw model object yet")}</pre>
  </div>`;
}

async function refreshFetchLog() {
  if (!parts.fetchlog) return;
  try {
    const data = await getJson("/api/admin/fetch-log?limit=20");
    const entries = data.entries || [];
    parts.fetchlog.innerHTML = entries.length
      ? `<ul class="list">${entries
          .map((entry) => {
            const time = new Date(entry.at).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            });
            return `<li>${esc(entry.topic)} <em>${esc(entry.status)} · ${Number(
              entry.bytes || 0,
            )} bytes · ${esc(time)}</em></li>`;
          })
          .join("")}</ul>`
      : "<p class='quiet'>Nothing fetched yet.</p>";
  } catch (error) {
    parts.fetchlog.innerHTML = `<p class='quiet'>${esc(error.message)}</p>`;
  }
}

/* --------------------------------------------------------------- stream -- */

function applySnapshot(snapshot) {
  if (!snapshot) return;
  state.emotions = { ...snapshot.emotions };
  state.energy = Number(snapshot.energy) || 0;
  if (snapshot.needs) state.needs = snapshot.needs;
  if (snapshot.inventory) state.inventory = snapshot.inventory;
  if (Number.isFinite(snapshot.seen)) state.seen = snapshot.seen;
  if (Number.isFinite(snapshot.seenTotal)) state.seenTotal = snapshot.seenTotal;
  if (snapshot.want !== undefined) state.want = snapshot.want;
  if (Array.isArray(snapshot.wants)) state.wants = snapshot.wants;
  if (Number.isFinite(snapshot.wantNextAt)) state.wantNextAt = snapshot.wantNextAt;
  if (Array.isArray(snapshot.wantHistory)) state.wantHistory = snapshot.wantHistory;
  if (snapshot.narrative) state.narrative = snapshot.narrative;
  if (snapshot.preferences) state.preferences = snapshot.preferences;
  state.current = snapshot.current || null;
  if (snapshot.body) state.body = snapshot.body;
  state.goal = snapshot.goal || null;
  state.phase = snapshot.phase || "idle";
  if (typeof snapshot.clock === "number") {
    state.clock = snapshot.clock;
    world.setClock(snapshot.clock);
  }
  state.brief = snapshot.brief || "";
  state.locks = Array.isArray(snapshot.locks) ? snapshot.locks : [];
  state.newsletter = snapshot.newsletter || null;
  state.reading = snapshot.reading || null;
  state.wonder = snapshot.wonder || null;
  state.thread = snapshot.thread || null;
  state.log = Array.isArray(snapshot.log) ? snapshot.log : [];
  state.intervalSec = Number(snapshot.intervalSec) || 0;
  state.thinkDue = Number(snapshot.thinkDue) || 0;
  state.mode = snapshot.mode || "fake";
  state.lastError = snapshot.lastError || "";
  state.brain = snapshot.brain || state.brain;
  state.economy = snapshot.economy || state.economy;
  state.mail = snapshot.mail || state.mail;
  state.video = snapshot.video || state.video;
  if (snapshot.memory) {
    // The snapshot carries counts; the fact list arrives from /api/memory.
    memoryMeta = { ...memoryMeta, ...snapshot.memory };
  }
  if (snapshot.config) applyConfig(snapshot.config);

  world.setSnapshot(state);
  const news = state.newsletter?.text || "";
  if (news !== shownNews) {
    shownNews = news;
    world.setNewsletter(news);
  }
  dirtyHud = true;
  syncVideos();
}

async function refreshAll() {
  try {
    const data = await getJson("/api/state");
    applySnapshot(data.snapshot);
    journalEntries = data.journal?.entries || [];
    journalDays = data.journal?.days || [];
    memoryItems = data.memory?.memories || [];
    memoryMeta = data.memory || memoryMeta;
    if (isWindowOpen("journal")) renderJournal();
    if (isWindowOpen("memory")) renderMemory();
    if (isWindowOpen("mail")) refreshMail();
    syncVideos();
    renderNow(Date.now());
    await offeringUi?.refresh();
  } catch (error) {
    console.warn("could not load state:", error.message);
  }
}

function syncVideos() {
  if (!isWindowOpen("videos")) return;
  const feed = state.video?.feed;
  const key = feed
    ? `${feed.at || 0}|${feed.status || ""}|${feed.videos?.length || 0}|${
        state.video.scrolling ? 1 : 0
      }`
    : state.video
      ? `none|${state.video.offer?.ok ? 1 : 0}|${state.video.offer?.reason || ""}`
      : "";
  if (key === shownVideoKey) return;
  shownVideoKey = key;
  renderVideos();
}

async function refreshJournal() {
  try {
    const data = await getJson("/api/journal");
    journalEntries = data.entries || [];
    journalDays = data.days || [];
    renderJournal();
  } catch {
    // Keep the last good copy.
  }
}

async function refreshMemory() {
  try {
    const data = await getJson("/api/memory");
    memoryItems = data.memories || [];
    memoryMeta = data;
    renderMemory();
  } catch {
    // Keep the last good copy.
  }
}

function connect() {
  source = new EventSource("/api/stream");
  source.addEventListener("open", () => {
    // Reconnected: a snapshot may have been missed while offline.
    refreshAll();
  });
  source.addEventListener("state", (event) => {
    try {
      applySnapshot(JSON.parse(event.data));
    } catch {
      // A bad frame is dropped; the next one is a full snapshot anyway.
    }
  });
  source.addEventListener("motion", (event) => {
    try {
      world.pushMotion(JSON.parse(event.data));
    } catch {
      // A malformed motion frame is dropped; the 1 Hz snapshot corrects it.
    }
  });
  source.addEventListener("journal", (event) => {
    try {
      const data = JSON.parse(event.data);
      journalEntries = data.entries || [];
      if (Array.isArray(data.days)) journalDays = data.days;
      if (isWindowOpen("journal")) renderJournal();
      dirtyHud = true;
    } catch {
      // Ignore a malformed frame.
    }
  });
  source.addEventListener("memory", (event) => {
    try {
      const data = JSON.parse(event.data);
      memoryItems = data.memories || [];
      memoryMeta = data;
      if (isWindowOpen("memory")) renderMemory();
      dirtyHud = true;
    } catch {
      // Ignore a malformed frame.
    }
  });
  source.addEventListener("writings", (event) => {
    try {
      const data = JSON.parse(event.data);
      writingPieces = data.pieces || [];
      if (isWindowOpen("writings")) renderWritings();
    } catch {
      // Ignore a malformed frame; /api/writings is the fallback.
    }
  });
  source.addEventListener("library", (event) => {
    try {
      const data = JSON.parse(event.data);
      libraryEntries = data.entries || [];
      if (isWindowOpen("library")) renderLibrary();
    } catch {
      // Ignore a malformed frame; /api/library is the fallback.
    }
  });
  source.addEventListener("mail", (event) => {
    try {
      state.mail = JSON.parse(event.data);
      if (isWindowOpen("mail")) refreshMail();
      dirtyHud = true;
    } catch {
      // Ignore a malformed frame; /api/admin/mail is the fallback.
    }
  });
  source.addEventListener("videos", (event) => {
    try {
      state.video = JSON.parse(event.data);
      syncVideos();
      dirtyHud = true;
    } catch {
      // Ignore a malformed frame; the next state snapshot has the feed.
    }
  });
  source.addEventListener("offerings", (event) => {
    try {
      offeringUi?.apply(JSON.parse(event.data));
    } catch {
      // Ignore a malformed frame; /api/offerings is the fallback.
    }
  });
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  world.update(dt);
  if (debugNode && now - lastDebugAt > 500) {
    lastDebugAt = now;
    const stats = world.getStats();
    debugNode.textContent = [
      `${stats.fps.toFixed(0)} fps`,
      `${stats.frameMs.toFixed(1)} ms`,
      `${stats.calls} calls`,
      `${stats.triangles} tris`,
      state.phase,
      state.current ? `${state.current.action} → ${state.current.target || "—"}` : "idle",
      `${formatClock(state.clock)}`,
    ].join(" · ");
  }
  // Four HUD repaints a second is plenty; rewriting the DOM at 60fps throws
  // away text selection and costs more than it shows.
  if (dirtyHud && now - lastHudAt > 250) {
    lastHudAt = now;
    dirtyHud = false;
    renderNow(Date.now());
    if (isWindowOpen("mail") && mailInfo) {
      const mailKey = state.mail
        ? `${state.mail.ready}|${state.mail.reason}|${state.mail.remaining}|${state.mail.lastAt}|${state.mail.outbox}|${state.mail.recipients}`
        : "";
      if (mailKey !== shownMailStatus) {
        shownMailStatus = mailKey;
        renderMail();
      }
    }
    if (isWindowOpen("videos")) {
      syncVideos();
    }
  }
  requestAnimationFrame(frame);
}

initHud();
if (params.get("edit") === "1" && window.PINO_ADMIN === true) {
  const { startEditor } = await import("./editor.js");
  startEditor({ world, manifest: manifestPayload.world, view });
}
window.addEventListener("resize", () => world.resize());
await refreshAll();
connect();
requestAnimationFrame(frame);
// The server owns the clock, so a background tab cannot stall anything. This
// only keeps the countdown and lock timers moving when rAF is throttled.
setInterval(() => {
  dirtyHud = true;
}, 1000);
