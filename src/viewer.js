// The viewer. It draws the world and the HUD from a server snapshot; it does
// not simulate, think, learn or decide anything. Close every tab and the
// server (src/sim.js) keeps going.
import { CONFIG, CREATURE, EMOTIONS } from "./config.js";
import { excitementOf, moodOf } from "./scoring.js";
import { canFollow, threadHasRead } from "./state.js";
import { createWorld } from "./world.js";
import { DEFAULT_TUNING, TUNING } from "./tuning.js";

const params = new URLSearchParams(location.search);
const view = document.querySelector("#view");
const world = createWorld(view, { body: params.get("body") || CREATURE.body });

const parts = {};
let tab = "now";
let journalEntries = [];
let memoryFacts = [];
let memoryMeta = { forgotten: 0, sweepAt: 0 };
let dirtyHud = false;
let lastHudAt = 0;
let lastFrame = performance.now();
let shownNews = "";
let shownAction = null;
let source = null;
let pendingTuning = {};
let tuningTimer = 0;
let lastEconomyKey = "";

// A render-only copy of the server snapshot. Nothing here is authoritative.
const state = {
  emotions: { joy: 0.5, boredom: 0.5, anxiety: 0.5, loneliness: 0.5, anger: 0.5 },
  energy: 0.5,
  current: null,
  brief: "",
  locks: [],
  newsletter: null,
  reading: null,
  wonder: null,
  thread: null,
  messages: [],
  log: [],
  intervalSec: 8,
  thinkDue: 0,
  config: { ...DEFAULT_TUNING },
  economy: null,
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

function strongestEmotion() {
  return Object.entries(state.emotions).sort((a, b) => b[1] - a[1])[0][0];
}

async function getJson(path) {
  const res = await fetch(path, { cache: "no-store" });
  if (!res.ok) throw new Error(`${path} responded ${res.status}`);
  return res.json();
}

async function postJson(path, body) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `${path} responded ${res.status}`);
  return data;
}

/* ------------------------------------------------------------------- HUD -- */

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
    postJson("/api/message", { text }).catch((error) => console.warn(error));
    input.value = "";
    input.focus();
  });

  const recallForm = document.querySelector("#recall-form");
  const recallInput = document.querySelector("#recall-input");
  recallForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const query = recallInput.value.trim();
    if (!query) return;
    askMemory(query);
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
  if (name === "journal") {
    renderJournal();
    refreshJournal();
  }
  if (name === "memory") {
    renderMemory();
    refreshMemory();
  }
  if (name === "admin") renderAdmin();
}

function onControl(event) {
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
  }
}

function renderNow(now) {
  const mood = moodOf(state.emotions);
  const excitement = excitementOf(state.emotions, state.energy);
  const countdown = state.thinkDue
    ? Math.max(0, (state.thinkDue - now) / 1000)
    : 0;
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
  const error = state.lastError ? ` · brain: ${state.lastError}` : "";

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
  if (parts.brief && tab === "admin") {
    parts.brief.innerHTML = `<pre>${esc(state.brief || "…")}</pre>`;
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
      <p class="sub">${esc(creation.why || "made in the yard")}</p>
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

function renderJournal() {
  if (!journalEntries.length) {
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

async function askMemory(query) {
  try {
    const result = await postJson("/api/memory/ask", { q: query });
    const hits = result.facts || [];
    parts.recall.innerHTML = `<div class="soft-card">
      <div class="kicker">“${esc(query)}”</div>
      ${
        hits.length
          ? `<ul class="list">${hits.map(factRow).join("")}</ul>`
          : `<p class="quiet">Nothing yet. Memory only holds what it has noticed itself or read.</p>`
      }
    </div>`;
    return hits;
  } catch (error) {
    parts.recall.innerHTML = `<p class="quiet">${esc(error.message)}</p>`;
    return [];
  }
}

function renderMemory() {
  const facts = memoryFacts;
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
  const forgotten = memoryMeta?.forgotten || 0;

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
  renderEconomy();
}

/* --------------------------------------------------------------- stream -- */

function applySnapshot(snapshot) {
  if (!snapshot) return;
  state.emotions = { ...snapshot.emotions };
  state.energy = Number(snapshot.energy) || 0;
  state.current = snapshot.current || null;
  state.brief = snapshot.brief || "";
  state.locks = Array.isArray(snapshot.locks) ? snapshot.locks : [];
  state.newsletter = snapshot.newsletter || null;
  state.reading = snapshot.reading || null;
  state.wonder = snapshot.wonder || null;
  state.thread = snapshot.thread || null;
  state.messages = Array.isArray(snapshot.messages) ? snapshot.messages : [];
  state.log = Array.isArray(snapshot.log) ? snapshot.log : [];
  state.intervalSec = Number(snapshot.intervalSec) || 0;
  state.thinkDue = Number(snapshot.thinkDue) || 0;
  state.mode = snapshot.mode || "fake";
  state.lastError = snapshot.lastError || "";
  state.economy = snapshot.economy || state.economy;
  if (snapshot.memory) {
    // The snapshot carries counts; the fact list arrives from /api/memory.
    memoryMeta = { ...memoryMeta, ...snapshot.memory };
  }
  if (snapshot.config) applyConfig(snapshot.config);

  if (state.current !== shownAction) {
    shownAction = state.current;
    world.setAction(state.current);
  }
  const news = state.newsletter?.text || "";
  if (news !== shownNews) {
    shownNews = news;
    world.setNewsletter(news);
  }
  dirtyHud = true;
}

async function refreshAll() {
  try {
    const data = await getJson("/api/state");
    applySnapshot(data.snapshot);
    journalEntries = data.journal?.entries || [];
    memoryFacts = data.memory?.facts || [];
    memoryMeta = data.memory || memoryMeta;
    if (tab === "journal") renderJournal();
    if (tab === "memory") renderMemory();
    renderNow(Date.now());
  } catch (error) {
    console.warn("could not load state:", error.message);
  }
}

async function refreshJournal() {
  try {
    const data = await getJson("/api/journal");
    journalEntries = data.entries || [];
    renderJournal();
  } catch {
    // Keep the last good copy.
  }
}

async function refreshMemory() {
  try {
    const data = await getJson("/api/memory");
    memoryFacts = data.facts || [];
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
  source.addEventListener("journal", (event) => {
    try {
      const data = JSON.parse(event.data);
      journalEntries = data.entries || [];
      if (tab === "journal") renderJournal();
      dirtyHud = true;
    } catch {
      // Ignore a malformed frame.
    }
  });
  source.addEventListener("memory", (event) => {
    try {
      const data = JSON.parse(event.data);
      memoryFacts = data.facts || [];
      memoryMeta = data;
      if (tab === "memory") renderMemory();
      dirtyHud = true;
    } catch {
      // Ignore a malformed frame.
    }
  });
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  world.update(dt);
  // Four HUD repaints a second is plenty; rewriting the DOM at 60fps throws
  // away text selection and costs more than it shows.
  if (dirtyHud && now - lastHudAt > 250) {
    lastHudAt = now;
    dirtyHud = false;
    renderNow(Date.now());
  }
  requestAnimationFrame(frame);
}

initHud();
window.addEventListener("resize", () => world.resize());
refreshAll();
connect();
requestAnimationFrame(frame);
// The server owns the clock, so a background tab cannot stall anything. This
// only keeps the countdown and lock timers moving when rAF is throttled.
setInterval(() => {
  dirtyHud = true;
}, 1000);
