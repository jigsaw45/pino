// Creation and economy, server side.
//
// The model cannot invent a tool. `create`, `sell` and `buy` live in the same
// ACTIONS catalog as walking and resting, but each one has preconditions and a
// ledger behind it. This module owns the ledger, the goods, the creations, the
// approval queue, the fake market and the programmatic art.
//
// Money is simulated. There is no payment credential here on purpose: a 1B
// model gets a ledger with caps, not a way to move real money.
import { ACTIONS, CONFIG, clamp01, pick, rand } from "./config.js";
import { readText, writeText } from "./persist.js";

export const KINDS = ["postcard", "study", "pattern"];
export const GOODS = Object.keys(CONFIG.economy.goods);

const ART_DIR = "created";
const CREATION_ID = /^c-[a-z0-9]{2,40}-[a-z0-9]{1,16}$/;
const APPROVAL_ID = /^a-[a-z0-9]{2,40}-[a-z0-9]{1,16}$/;
const STATUSES = new Set(["draft", "pending", "listed", "sold", "rejected"]);

/* ----------------------------------------------------------------- money -- */

function number(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function dayKey(at) {
  const date = new Date(at);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

export function makeLedger(now) {
  return {
    balance: CONFIG.economy.startingBalance,
    income: 0,
    expenses: 0,
    spentToday: 0,
    day: dayKey(now),
    lifetimeSpent: 0,
    savingsGoal: CONFIG.economy.savingsGoal,
  };
}

export function hydrateLedger(saved, now) {
  const base = makeLedger(now);
  if (!saved || typeof saved !== "object") return base;
  return {
    balance: round2(Math.max(0, number(saved.balance, base.balance))),
    income: round2(Math.max(0, number(saved.income, 0))),
    expenses: round2(Math.max(0, number(saved.expenses, 0))),
    spentToday: round2(Math.max(0, number(saved.spentToday, 0))),
    day: typeof saved.day === "string" ? saved.day : base.day,
    lifetimeSpent: round2(Math.max(0, number(saved.lifetimeSpent, 0))),
    savingsGoal: Math.max(1, number(saved.savingsGoal, base.savingsGoal)),
  };
}

// A new day resets only the daily cap. The balance, income and lifetime spend
// carry over, because selling something does not make yesterday disappear.
export function rollLedger(ledger, now) {
  if (!ledger || typeof ledger !== "object") return;
  const key = dayKey(now);
  if (ledger.day !== key) {
    ledger.day = key;
    ledger.spentToday = 0;
  }
}

// The three caps are checked in one place, so every tool gets the same answer.
// Returns a human-readable reason or "" when the purchase is allowed.
export function spendReason(state, amount, now = Date.now()) {
  const ledger = state.ledger;
  rollLedger(ledger, now);
  const value = round2(Math.max(0, number(amount, 0)));
  if (!value) return "";
  if (value > CONFIG.economy.maxPurchase + 1e-9) {
    return `that is over the ${CONFIG.economy.currency}${CONFIG.economy.maxPurchase.toFixed(2)} per-purchase cap`;
  }
  if (ledger.spentToday + value > CONFIG.economy.maxDaily + 1e-9) {
    return `that would pass the ${CONFIG.economy.currency}${CONFIG.economy.maxDaily.toFixed(2)} daily cap`;
  }
  if (ledger.lifetimeSpent + value > CONFIG.economy.maxLifetime + 1e-9) {
    return "that would pass the lifetime spending cap";
  }
  if (ledger.balance + 1e-9 < value) return "there is not enough money";
  return "";
}

function spend(state, amount, now) {
  const reason = spendReason(state, amount, now);
  if (reason) return reason;
  const value = round2(Math.max(0, number(amount, 0)));
  if (!value) return "";
  const ledger = state.ledger;
  ledger.balance = round2(ledger.balance - value);
  ledger.expenses = round2(ledger.expenses + value);
  ledger.spentToday = round2(ledger.spentToday + value);
  ledger.lifetimeSpent = round2(ledger.lifetimeSpent + value);
  return "";
}

function credit(state, amount) {
  const value = round2(Math.max(0, number(amount, 0)));
  if (!value) return;
  state.ledger.balance = round2(state.ledger.balance + value);
  state.ledger.income = round2(state.ledger.income + value);
}

/* ------------------------------------------------------------- creations -- */

function clean(value, max) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function safeId(value) {
  const id = String(value ?? "").trim().toLowerCase();
  return CREATION_ID.test(id) ? id : "";
}

function safeApprovalId(value) {
  const id = String(value ?? "").trim().toLowerCase();
  return APPROVAL_ID.test(id) ? id : "";
}

function newId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

export function normalizeCreation(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = safeId(raw.id);
  if (!id) return null;
  const kind = KINDS.includes(raw.kind) ? raw.kind : "postcard";
  const status = STATUSES.has(raw.status) ? raw.status : "draft";
  return {
    id,
    kind,
    title: clean(raw.title, 90) || "Untitled",
    why: clean(raw.why, 240),
    price: round2(Math.max(0.5, Math.min(50, number(raw.price, 2.5)))),
    seed: Math.max(1, Math.floor(number(raw.seed, 1))),
    palette: Math.max(0, Math.floor(number(raw.palette, 0))),
    at: number(raw.at, Date.now()),
    status,
    listedAt: number(raw.listedAt, 0),
    soldAt: number(raw.soldAt, 0),
    buyer: clean(raw.buyer, 80),
  };
}

export function normalizeApproval(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = safeApprovalId(raw.id);
  if (!id) return null;
  return {
    id,
    kind: "list",
    creationId: safeId(raw.creationId),
    title: clean(raw.title, 90) || "Untitled",
    price: round2(Math.max(0.5, Math.min(50, number(raw.price, 2.5)))),
    at: number(raw.at, Date.now()),
    status: ["pending", "approved", "rejected"].includes(raw.status)
      ? raw.status
      : "pending",
    decidedAt: number(raw.decidedAt, 0),
  };
}

export function normalizeMarketEvent(raw) {
  if (!raw || typeof raw !== "object") return null;
  return {
    kind: ["sale", "listing", "rejected"].includes(raw.kind)
      ? raw.kind
      : "sale",
    text: clean(raw.text, 160),
    title: clean(raw.title, 90),
    amount: round2(Math.max(0, number(raw.amount, 0))),
    buyer: clean(raw.buyer, 80),
    creationId: safeId(raw.creationId),
    at: number(raw.at, Date.now()),
  };
}

export function hydrateEconomyState(saved, now) {
  return {
    ledger: hydrateLedger(saved?.ledger, now),
    creations: Array.isArray(saved?.creations)
      ? saved.creations.map(normalizeCreation).filter(Boolean)
      : [],
    approvals: Array.isArray(saved?.approvals)
      ? saved.approvals.map(normalizeApproval).filter(Boolean)
      : [],
    marketEvent: normalizeMarketEvent(saved?.marketEvent),
    nextMarketAt: Math.max(0, number(saved?.nextMarketAt, 0)),
    lastCreateAt: Math.max(0, number(saved?.lastCreateAt, 0)),
  };
}

export function newestDraft(state) {
  return [...(state.creations || [])]
    .filter((creation) => creation.status === "draft")
    .sort((a, b) => b.at - a.at)[0];
}

export function listMarket(state) {
  return (state.creations || [])
    .filter((creation) => creation.status === "listed")
    .sort((a, b) => b.listedAt - a.listedAt);
}

/* ------------------------------------------------------------ accounting -- */

export function goodNeed(state, name) {
  const good = CONFIG.economy.goods[name];
  if (!good) return { needed: false, reason: "", good: null };
  const need = good.need || {};
  let needed = false;
  if (typeof need.energyBelow === "number") {
    needed = state.energy < need.energyBelow;
  } else if (need.emotion) {
    needed = (state.emotions[need.emotion] || 0) > need.above;
  }
  return { needed, reason: needed ? good.reason : "", good };
}

function goodTargets(state, now) {
  return GOODS.filter(
    (name) => !spendReason(state, CONFIG.economy.goods[name].price, now),
  );
}

export function bestGoodFor(state, now = Date.now()) {
  const targets = goodTargets(state, now);
  if (!targets.length) return "";
  const needed = targets.filter((name) => goodNeed(state, name).needed);
  return pick(needed.length ? needed : targets);
}

// The catalog as the brain sees it: a tool only appears when it can actually
// run. This is the "if it is not in the catalog it cannot happen" rule.
export function economyOffer(state, now = Date.now()) {
  rollLedger(state.ledger, now);

  const active = state.creations.filter((c) => c.status !== "sold").length;
  const cooldownLeft =
    CONFIG.economy.createCooldownMs - (now - (state.lastCreateAt || 0));
  let createReason = "";
  if (cooldownLeft > 0) {
    createReason = `still busy with the last one (${Math.ceil(cooldownLeft / 1000)}s)`;
  } else if (state.energy < CONFIG.economy.createEnergyMin) {
    createReason = "you are too tired to make anything";
  } else if (active >= CONFIG.economy.maxCreations) {
    createReason = "there is no room for another piece";
  } else {
    createReason = spendReason(state, CONFIG.economy.supplyCost, now);
  }
  const create = {
    action: "create",
    ok: !createReason,
    reason: createReason,
    targets: KINDS.slice(),
    cost: CONFIG.economy.supplyCost,
  };

  const draft = newestDraft(state);
  const pending = state.approvals.filter((a) => a.status === "pending").length;
  let sellReason = "";
  if (!draft) sellReason = "you have nothing finished to sell";
  else if (pending >= CONFIG.economy.maxPendingApprovals) {
    sellReason = "there is already something waiting for approval";
  }
  const sell = {
    action: "sell",
    ok: !sellReason,
    reason: sellReason,
    targets: ["newest"],
    creationId: draft?.id || "",
    creationTitle: draft?.title || "",
    price: draft?.price || 0,
  };

  const targets = goodTargets(state, now);
  const buy = {
    action: "buy",
    ok: targets.length > 0,
    reason: targets.length
      ? ""
      : spendReason(state, CONFIG.economy.goods.berry.price, now) ||
        "there is no money to spare",
    targets,
    needs: Object.fromEntries(
      targets
        .map((name) => [name, goodNeed(state, name)])
        .filter(([, need]) => need.needed)
        .map(([name, need]) => [name, need.reason]),
    ),
  };

  return { create, sell, buy };
}

export function availableEconomyActions(state, now = Date.now()) {
  const offer = economyOffer(state, now);
  return ["create", "sell", "buy"].filter((action) => offer[action].ok);
}

export function economyTargetFor(state, action, now = Date.now()) {
  const offer = economyOffer(state, now);
  const entry = offer[action];
  if (!entry?.ok) return "";
  if (action === "buy") return bestGoodFor(state, now) || pick(entry.targets);
  return pick(entry.targets);
}

// Two or three compact lines for the brief. The model should know that money
// exists and what is blocked, without a wall of bookkeeping.
export function economyBrief(state, now = Date.now()) {
  const offer = economyOffer(state, now);
  const ledger = state.ledger;
  const pending = state.approvals.filter((a) => a.status === "pending");
  const market = listMarket(state);
  const sold = state.creations.filter((c) => c.status === "sold").length;
  const active = state.creations.filter((c) => c.status !== "sold").length;
  const money = (value) =>
    `${CONFIG.economy.currency}${Number(value || 0).toFixed(2)}`;
  const lines = [
    `money: ${money(ledger.balance)} (earned ${money(ledger.income)}, spent ${money(
      ledger.expenses,
    )} today ${money(ledger.spentToday)}/${money(CONFIG.economy.maxDaily)}, goal ${money(
      ledger.savingsGoal,
    )})`,
    `you have made ${active} thing${active === 1 ? "" : "s"} (${sold} sold)${
      market.length ? `; for sale: ${market.map((c) => `"${c.title}" ${money(c.price)}`).join(", ")}` : ""
    }`,
  ];
  if (pending.length) {
    lines.push(
      `waiting for a person to approve: ${pending
        .map((a) => `listing "${a.title}" for ${money(a.price)}`)
        .join(", ")}`,
    );
  }
  const needs = GOODS.filter((name) => goodNeed(state, name).needed)
    .filter((name) => spendReason(state, CONFIG.economy.goods[name].price, now) === "")
    .map((name) => `${name} (${goodNeed(state, name).reason})`);
  if (needs.length) lines.push(`you could use: ${needs.join(", ")}`);
  if (!offer.create.ok && offer.create.reason && state.creations.length) {
    lines.push(`you cannot make another piece: ${offer.create.reason}`);
  }
  if (state.marketEvent?.text) lines.push(`market: ${state.marketEvent.text}`);
  return lines;
}

/* --------------------------------------------------------------- intents -- */

const PRICE_TITLES = {
  postcard: [
    "The long way home",
    "Light on the fence",
    "A small horizon",
    "Afternoon, kept",
    "Something from the district",
  ],
  study: [
    "Study in green",
    "A shape I kept",
    "Quiet geometry",
    "What the light did",
    "Arrangement, unfinished",
  ],
  pattern: [
    "Turning",
    "Small repetitions",
    "A row of maybe",
    "Tiles for the fence",
    "Pattern for a quiet day",
  ],
};

const WHY = {
  postcard: [
    "the light was sitting on the fence and I wanted to keep it",
    "I wanted to send someone a small piece of the district",
    "it looked like a place I had already been",
  ],
  study: [
    "I wanted to see what a shape would do if I left it alone",
    "the colors were arguing and I let them",
    "I was trying to understand a corner of the district",
  ],
  pattern: [
    "the same thing kept happening and I made it into a pattern",
    "I wanted something that could go on forever",
    "the fence has a rhythm if you look at it long enough",
  ],
};

function makeCreation(kind, now, why) {
  const id = newId("c");
  const seed = Math.floor(Math.random() * 1e9) + 1;
  const rng = mulberry32(seed);
  const palette = Math.floor(rng() * PALETTES.length);
  const [low, high] = CONFIG.economy.prices[kind] || [2, 3];
  const price = round2(low + rng() * (high - low));
  const reason =
    clean(why, 200) || pick(WHY[kind]) || "I made it because I wanted to.";
  const creation = {
    id,
    kind,
    title: pick(PRICE_TITLES[kind]) || "Untitled",
    why: reason,
    price,
    seed,
    palette,
    at: now,
    status: "draft",
    listedAt: 0,
    soldAt: 0,
    buyer: "",
  };
  return { creation, svg: svgForCreation(creation) };
}

function applyCreate(state, decision, now) {
  const offer = economyOffer(state, now).create;
  if (!offer.ok) return { ok: false, reason: offer.reason };
  const kind = KINDS.includes(decision.target) ? decision.target : pick(KINDS);
  const reason = spend(state, CONFIG.economy.supplyCost, now);
  if (reason) return { ok: false, reason };
  const { creation, svg } = makeCreation(kind, now, decision.thought);
  state.creations.push(creation);
  state.lastCreateAt = now;
  trimCreations(state);
  return { ok: true, creation, svg };
}

function applySell(state, decision, now) {
  const offer = economyOffer(state, now).sell;
  if (!offer.ok) return { ok: false, reason: offer.reason };
  const draft = newestDraft(state);
  if (!draft) return { ok: false, reason: "you have nothing finished to sell" };
  const approval = {
    id: newId("a"),
    kind: "list",
    creationId: draft.id,
    title: draft.title,
    price: draft.price,
    at: now,
    status: "pending",
    decidedAt: 0,
  };
  draft.status = "pending";
  state.approvals.push(approval);
  trimApprovals(state);
  return { ok: true, approval };
}

function applyBuy(state, decision, now) {
  const name = GOODS.includes(decision.target) ? decision.target : "";
  if (!name) return { ok: false, reason: "that is not something you can buy" };
  const good = CONFIG.economy.goods[name];
  const reason = spend(state, good.price, now);
  if (reason) return { ok: false, reason };
  if (name === "berry") {
    state.inventory = state.inventory || { berry: 0 };
    state.inventory.berry =
      Math.max(0, Number(state.inventory.berry) || 0) + 1;
    return {
      ok: true,
      reward: false,
      effects: {},
      energyBonus: 0,
      good: name,
      needed: false,
      reason: "it goes in the inventory until you are hungry",
    };
  }
  const need = goodNeed(state, name);
  return {
    ok: true,
    reward: need.needed,
    effects: need.needed ? { ...good.effects } : {},
    energyBonus: need.needed ? good.energyBonus || 0 : 0,
    good: name,
    needed: need.needed,
    reason: need.reason,
  };
}

// Called once per decided action, before scoring. It both checks and mutates:
// an unavailable tool never spends anything, and a successful one returns the
// conditional reward the scorer should apply.
export function applyEconomyIntent(state, decision, now = Date.now()) {
  const kind = ACTIONS[decision.action]?.economy;
  if (!kind) return { ok: true };
  if (kind === "create") return applyCreate(state, decision, now);
  if (kind === "sell") return applySell(state, decision, now);
  if (kind === "buy") return applyBuy(state, decision, now);
  return { ok: false, reason: "unknown economy tool" };
}

export function isEconomyAction(action) {
  return Boolean(ACTIONS[action]?.economy);
}

/* -------------------------------------------------------------- approval -- */

export function applyApproval(state, id, decision, now = Date.now()) {
  const approval = state.approvals.find(
    (entry) => entry.id === id && entry.status === "pending",
  );
  if (!approval) return { ok: false, error: "no such pending request" };
  const creation = state.creations.find((c) => c.id === approval.creationId);
  if (!creation) return { ok: false, error: "the creation is gone" };
  if (!["approve", "reject"].includes(decision)) {
    return { ok: false, error: "use approve or reject" };
  }
  approval.decidedAt = now;
  if (decision === "approve") {
    approval.status = "approved";
    creation.status = "listed";
    creation.listedAt = now;
    state.marketEvent = {
      kind: "listing",
      text: `"${creation.title}" is in the market for ${CONFIG.economy.currency}${creation.price.toFixed(2)}`,
      title: creation.title,
      amount: creation.price,
      buyer: "",
      creationId: creation.id,
      at: now,
    };
    const delay = rand(CONFIG.economy.buyer.firstMs, CONFIG.economy.buyer.maxMs);
    state.nextMarketAt = now + delay;
  } else {
    approval.status = "rejected";
    creation.status = "draft";
    state.marketEvent = {
      kind: "rejected",
      text: `the listing for "${creation.title}" was turned down`,
      title: creation.title,
      amount: 0,
      buyer: "",
      creationId: creation.id,
      at: now,
    };
  }
  trimApprovals(state);
  return { ok: true, approval: { ...approval }, creation: { ...creation } };
}

/* --------------------------------------------------------------- market -- */

export function sellListing(state, id, { buyer = "a visitor", at = Date.now() } = {}) {
  const creation = state.creations.find(
    (entry) => entry.id === id && entry.status === "listed",
  );
  if (!creation) return { ok: false, error: "that is not for sale" };
  const name = clean(buyer, 80) || "a visitor";
  creation.status = "sold";
  creation.soldAt = at;
  creation.buyer = name;
  credit(state, creation.price);
  state.emotions.joy = clamp01(state.emotions.joy + 0.06);
  const sale = {
    ok: true,
    creationId: creation.id,
    title: creation.title,
    kind: creation.kind,
    price: creation.price,
    buyer: name,
    at,
    text: `${name} bought "${creation.title}" for ${CONFIG.economy.currency}${creation.price.toFixed(2)}`,
  };
  state.marketEvent = {
    kind: "sale",
    text: sale.text,
    title: creation.title,
    amount: creation.price,
    buyer: name,
    creationId: creation.id,
    at,
  };
  return sale;
}

// A simulated buyer, so a listed piece can sell even when nobody has a tab
// open. The first buyer arrives a little after approval; after that the gaps
// are random so the market does not feel like a metronome.
export function tickMarket(state, now = Date.now()) {
  rollLedger(state.ledger, now);
  const listed = listMarket(state);
  if (!listed.length) {
    state.nextMarketAt = now + 30 * 1000;
    return null;
  }
  if (!state.nextMarketAt || state.nextMarketAt <= 0) {
    state.nextMarketAt = now + rand(
      CONFIG.economy.buyer.firstMs,
      CONFIG.economy.buyer.maxMs,
    );
  }
  if (now < state.nextMarketAt) return null;
  const creation = pick(listed);
  const sale = sellListing(state, creation.id, {
    buyer: pick(CONFIG.economy.buyerNames),
    at: now,
  });
  state.nextMarketAt = now + rand(
    CONFIG.economy.buyer.minMs,
    CONFIG.economy.buyer.maxMs,
  );
  return sale.ok ? sale : null;
}

/* --------------------------------------------------------------- files -- */

export function saveCreationArt(creation, svg) {
  const id = safeId(creation?.id);
  if (!id) return Promise.resolve(false);
  const body = svg || svgForCreation(creation);
  return writeText(`${ART_DIR}/${id}.svg`, body)
    .then(() => true)
    .catch(() => false);
}

export async function readCreationArt(id) {
  const safe = safeId(id);
  if (!safe) return null;
  return readText(`${ART_DIR}/${safe}.svg`, null);
}

// A missing art file is regenerated from the stored seed, so a lost asset does
// not turn a sale into a broken image.
export async function creationArt(creation) {
  if (!creation) return null;
  const existing = await readCreationArt(creation.id);
  if (existing) return existing;
  const svg = svgForCreation(creation);
  await saveCreationArt(creation, svg);
  return svg;
}

function trimCreations(state) {
  const sold = state.creations
    .filter((creation) => creation.status === "sold")
    .sort((a, b) => b.soldAt - a.soldAt);
  const keep = new Set(sold.slice(0, 12).map((creation) => creation.id));
  state.creations = state.creations.filter(
    (creation) => creation.status !== "sold" || keep.has(creation.id),
  );
}

function trimApprovals(state) {
  const pending = state.approvals.filter((a) => a.status === "pending");
  const done = state.approvals
    .filter((a) => a.status !== "pending")
    .sort((a, b) => b.at - a.at)
    .slice(0, 12);
  state.approvals = [...pending, ...done].sort((a, b) => a.at - b.at);
}

/* -------------------------------------------------------------- snapshot -- */

function publicCreation(creation) {
  return {
    id: creation.id,
    kind: creation.kind,
    title: creation.title,
    why: creation.why,
    price: creation.price,
    at: creation.at,
    status: creation.status,
    listedAt: creation.listedAt,
    soldAt: creation.soldAt,
    buyer: creation.buyer,
    svgUrl: `/api/created/${creation.id}.svg`,
  };
}

function publicApproval(approval) {
  return {
    id: approval.id,
    creationId: approval.creationId,
    title: approval.title,
    price: approval.price,
    at: approval.at,
    status: approval.status,
    decidedAt: approval.decidedAt,
  };
}

export function economySnapshot(state) {
  const ledger = state.ledger || makeLedger(Date.now());
  const pending = state.approvals
    .filter((approval) => approval.status === "pending")
    .sort((a, b) => a.at - b.at);
  const resolved = state.approvals
    .filter((approval) => approval.status !== "pending")
    .sort((a, b) => b.at - a.at)
    .slice(0, 5);
  return {
    currency: CONFIG.economy.currency,
    ledger: {
      balance: ledger.balance,
      income: ledger.income,
      expenses: ledger.expenses,
      spentToday: ledger.spentToday,
      lifetimeSpent: ledger.lifetimeSpent,
      savingsGoal: ledger.savingsGoal,
      startingBalance: CONFIG.economy.startingBalance,
    },
    caps: {
      maxPurchase: CONFIG.economy.maxPurchase,
      maxDaily: CONFIG.economy.maxDaily,
      maxLifetime: CONFIG.economy.maxLifetime,
    },
    market: listMarket(state).map(publicCreation),
    creations: [...state.creations]
      .sort((a, b) => b.at - a.at)
      .slice(0, 12)
      .map(publicCreation),
    approvals: [...pending, ...resolved].map(publicApproval),
    pending: pending.length,
    nextMarketAt: state.nextMarketAt || 0,
    marketEvent: state.marketEvent || null,
  };
}

/* ------------------------------------------------------------------ art -- */
// Dependency-free SVG, deterministic from the stored seed. The file is the
// asset; the viewer only reads it through /api/created/<id>.svg.

const PALETTES = [
  {
    sky: "#e8f2ff",
    sun: "#ffd36e",
    a: "#a8ddb8",
    b: "#63bc9c",
    c: "#f4a07c",
    ink: "#2f4a57",
    paper: "#fff9ee",
  },
  {
    sky: "#e9e4ff",
    sun: "#ffb36b",
    a: "#c3b6f2",
    b: "#8f7fd6",
    c: "#f08c8c",
    ink: "#3c3557",
    paper: "#fbf6ff",
  },
  {
    sky: "#e3ecf4",
    sun: "#f6d98f",
    a: "#a9c9d8",
    b: "#6f9fb5",
    c: "#d98b7a",
    ink: "#2c4652",
    paper: "#f7fbfd",
  },
  {
    sky: "#fff0e6",
    sun: "#ffc26b",
    a: "#f7c3a2",
    b: "#e18c72",
    c: "#8fbfa5",
    ink: "#574136",
    paper: "#fffaf4",
  },
  {
    sky: "#eef5e8",
    sun: "#f4d06f",
    a: "#b7d69a",
    b: "#7fae72",
    c: "#c78a72",
    ink: "#33452c",
    paper: "#fbfdf6",
  },
];

function paletteFor(index) {
  return PALETTES[Math.abs(index) % PALETTES.length];
}

function n(value) {
  return Number(value.toFixed(1));
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function postcardArt(rng, p, seed) {
  const sunX = n(70 + rng() * 180);
  const sunY = n(42 + rng() * 38);
  const sunR = n(16 + rng() * 12);
  const horizon = n(112 + rng() * 26);
  const hillA = n(140 + rng() * 26);
  const hillB = n(168 + rng() * 30);
  const treeX = n(44 + rng() * 230);
  const treeH = n(46 + rng() * 34);
  const birds = [0, 1, 2]
    .map(() => {
      const x = n(20 + rng() * 250);
      const y = n(24 + rng() * 70);
      return `<path d="M${x} ${y} q4 -4 8 0 q4 -4 8 0" fill="none" stroke="${p.ink}" stroke-width="1.3" opacity="0.35"/>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240" role="img">
  <defs>
    <linearGradient id="sky${seed}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${p.sky}"/>
      <stop offset="1" stop-color="${p.paper}"/>
    </linearGradient>
  </defs>
  <rect width="320" height="240" fill="url(#sky${seed})"/>
  <circle cx="${sunX}" cy="${sunY}" r="${sunR}" fill="${p.sun}" opacity="0.92"/>
  <path d="M0 ${horizon} C60 ${horizon - 24}, 110 ${horizon + 12}, 170 ${horizon - 6} S280 ${horizon - 20}, 320 ${horizon - 4} L320 240 L0 240 Z" fill="${p.a}" opacity="0.9"/>
  <path d="M0 ${hillA} C70 ${hillA - 22}, 120 ${hillA + 18}, 190 ${hillA + 2} S290 ${hillA - 14}, 320 ${hillA + 8} L320 240 L0 240 Z" fill="${p.b}"/>
  <path d="M0 ${hillB} C80 ${hillB - 14}, 150 ${hillB + 16}, 220 ${hillB + 2} S300 ${hillB - 8}, 320 ${hillB + 6} L320 240 L0 240 Z" fill="${p.c}" opacity="0.72"/>
  ${birds}
  <g>
    <rect x="${treeX - 3}" y="${horizon - 6}" width="6" height="${treeH}" rx="3" fill="${p.ink}" opacity="0.7"/>
    <circle cx="${treeX}" cy="${horizon - treeH * 0.65}" r="${n(treeH * 0.42)}" fill="${p.b}" opacity="0.92"/>
    <circle cx="${treeX - treeH * 0.26}" cy="${horizon - treeH * 0.42}" r="${n(treeH * 0.3)}" fill="${p.a}"/>
    <circle cx="${treeX + treeH * 0.28}" cy="${horizon - treeH * 0.46}" r="${n(treeH * 0.28)}" fill="${p.a}" opacity="0.86"/>
  </g>
  <rect x="7" y="7" width="306" height="226" rx="16" fill="none" stroke="${p.paper}" stroke-width="2" opacity="0.7"/>
</svg>`;
}

function studyArt(rng, p, seed) {
  const shapes = [];
  for (let index = 0; index < 7; index += 1) {
    const x = n(30 + rng() * 250);
    const y = n(28 + rng() * 180);
    const size = n(18 + rng() * 70);
    const rotate = n(rng() * 180);
    const color = [p.a, p.b, p.c, p.sun][index % 4];
    const opacity = n(0.2 + rng() * 0.5);
    if (index % 3 === 0) {
      shapes.push(
        `<circle cx="${x}" cy="${y}" r="${n(size * 0.66)}" fill="${color}" opacity="${opacity}"/>`,
      );
    } else if (index % 3 === 1) {
      shapes.push(
        `<rect x="${x}" y="${y}" width="${size}" height="${n(size * 0.68)}" rx="8" fill="${color}" opacity="${opacity}" transform="rotate(${rotate} ${x} ${y})"/>`,
      );
    } else {
      shapes.push(
        `<path d="M${x} ${y} q${n(size)} ${n(-size * 0.8)} ${n(size * 1.8)} 0" fill="none" stroke="${color}" stroke-width="${n(3 + rng() * 7)}" stroke-linecap="round" opacity="${opacity}"/>`,
      );
    }
  }
  const centerX = n(90 + rng() * 140);
  const centerY = n(76 + rng() * 88);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240" role="img">
  <rect width="320" height="240" fill="${p.paper}"/>
  <rect x="14" y="14" width="292" height="212" rx="18" fill="${p.sky}" opacity="0.55"/>
  ${shapes.join("")}
  <circle cx="${centerX}" cy="${centerY}" r="34" fill="${p.sun}" opacity="0.35"/>
  <circle cx="${centerX}" cy="${centerY}" r="21" fill="none" stroke="${p.ink}" stroke-width="2.5" opacity="0.6"/>
  <path d="M32 206 C88 188, 118 216, 170 198 S260 178, 292 194" fill="none" stroke="${p.ink}" stroke-width="2" opacity="0.4"/>
  <circle cx="34" cy="34" r="3" fill="${p.ink}" opacity="0.4"/>
  <circle cx="286" cy="208" r="2.5" fill="${p.ink}" opacity="0.3"/>
</svg>`;
}

function patternArt(rng, p, seed) {
  const cells = [];
  const cols = 4;
  const rows = 3;
  const cellW = 68;
  const cellH = 62;
  const startX = 34;
  const startY = 28;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = startX + col * cellW;
      const y = startY + row * cellH;
      const rotate = n(rng() * 90);
      const color = [p.a, p.b, p.c, p.sun][(row + col) % 4];
      if ((row + col) % 2 === 0) {
        cells.push(
          `<g transform="translate(${x} ${y}) rotate(${rotate})">
            <path d="M0 0 q22 -20 44 0 q-22 20 -44 0" fill="${color}" opacity="0.88"/>
            <circle cx="22" cy="0" r="5" fill="${p.paper}" opacity="0.8"/>
          </g>`,
        );
      } else {
        cells.push(
          `<g transform="translate(${x} ${y}) rotate(${rotate})">
            <ellipse cx="20" cy="0" rx="20" ry="9" fill="${color}" opacity="0.82"/>
            <ellipse cx="20" cy="0" rx="7" ry="3" fill="${p.paper}" opacity="0.75"/>
          </g>`,
        );
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240" role="img">
  <rect width="320" height="240" fill="${p.paper}"/>
  <rect x="14" y="14" width="292" height="212" rx="18" fill="${p.sky}" opacity="0.6"/>
  ${cells.join("")}
  <rect x="22" y="18" width="276" height="204" rx="14" fill="none" stroke="${p.ink}" stroke-width="1.5" opacity="0.2"/>
</svg>`;
}

export function svgForCreation(creation) {
  const kind = KINDS.includes(creation?.kind) ? creation.kind : "postcard";
  const seed = Math.max(1, Math.floor(number(creation?.seed, 1)));
  const palette = paletteFor(number(creation?.palette, 0));
  const rng = mulberry32(seed);
  if (kind === "study") return studyArt(rng, palette, seed);
  if (kind === "pattern") return patternArt(rng, palette, seed);
  return postcardArt(rng, palette, seed);
}
