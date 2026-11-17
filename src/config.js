export const CONFIG = {
  // Reward / repetition
  boost: 0.015,
  repeatMultiplier: 7,
  ababExtra: 0.06,
  moodCap: 0.12,
  energyCap: 0.1,
  wastedPenalty: 0.04,
  drift: 0.025,
  logSize: 12,
  promptHistory: 5,
  messageHistory: 12,
  replyQuickMs: 900,

  // Think speed, in seconds
  thinkCalm: 12,
  thinkExcited: 4,

  // Locked actions
  lockEveryMin: 60,
  lockEveryMax: 120,
  lockDurationMin: 30,
  lockDurationMax: 120,
  minOpenActions: 3,
  overuseCount: 3,
  lockedPickChance: 0.05,

  // Newsletters
  newsletterMin: 20,
  newsletterMax: 45,

  // Journal: thoughts are not shown one at a time. Every window is summarized
  // into a single entry with stats and a mood sparkline.
  journal: {
    everyMin: 15,
    maxEntries: 60,
    bufferMax: 800,
  },

  // Brain: fake local picker plus an optional Ollama client.
  // The page starts on the fake brain and switches to "auto" only if
  // Ollama answers a quick probe, so a missing Ollama never stalls the loop.
  brain: {
    ollamaUrl: "http://localhost:11434",
    model: "llama3.2:1b",
    // A cold model has to be loaded into memory before the first token, which
    // takes ~30s on this machine. keepAlive holds it there so later thinks are
    // sub-second; the timeout only has to cover the cold start.
    timeoutMs: 45000,
    probeMs: 1500,
    // Generous enough that the object always closes: json mode stops at the
    // closing brace, but a rambling thought used to hit 120 and truncate.
    maxTokens: 200,
    temperature: 0.7,
    keepAlive: "1h",
    fakeFallback: true,
  },

  // Web lookups, served by server.js. The browser never fetches a page.
  lookup: {
    maxWords: 150,
    timeoutMs: 8000,
    // Do not offer look_up again until this much wall clock has passed. The
    // tool catalog will own cooldowns later; this keeps M2 from hammering
    // Wikipedia one request per think.
    cooldownMs: 90000,
    // Too short to distil meaningfully (error lines, one-word answers).
    minLearnChars: 80,
  },

  // Learning. A reading can raise one question, and that question may fetch
  // one more page. The depth cap is what keeps curiosity a thread instead of
  // an endless crawler.
  learn: {
    // Server-enforced allowlist for any follow-up URL. Topics always resolve
    // through Wikipedia, so this only matters if a URL is ever passed in.
    allowDomains: ["wikipedia.org", "wiktionary.org"],
    // Root page plus this many follow-ups. 2 means at most three reads deep.
    maxThreadDepth: 2,
    // A follow query is short enough to be a page title, not a sentence.
    followWords: 4,
    // How long a wonder stays "open" before it is just old news.
    wonderTtlMs: 10 * 60 * 1000,
  },

  // Memory fades unless it is reminded. This matches the 3EYES write-up:
  // strength halves every three weeks without reinforcement, so a one-off
  // fact is gone in about six weeks. A fact that keeps being recalled lasts
  // much longer, because recall refreshes and raises it. Seeds are the
  // immutable baseline.
  memory: {
    halfLifeDays: 21,
    forgetBelow: 0.15,
    recallBoost: 0.03,
    maxConfidence: 0.95,
    // One word can own at most four memories and one pair of words at most
    // two. A new fact has to beat the weakest fact in that subject to replace
    // it, so he cannot fixate on one thing.
    maxPerWord: 4,
    maxPerPair: 2,
    // The browser applies decay on a timer; the formula itself is continuous,
    // so an hourly sweep is only about how often the numbers are rewritten.
    sweepEveryMin: 60,
  },

  // A fake ledger and a finite tool catalog. The model can only pick from
  // `create`, `sell` and `buy` when their preconditions pass, and every spend
  // is checked against a per-purchase, per-day and lifetime cap. Money is
  // simulated: nothing here touches a real account.
  economy: {
    currency: "$",
    startingBalance: 6,
    savingsGoal: 20,
    // Materials for one piece. Kept small so a few sales fund the next one.
    supplyCost: 0.25,
    // Creation is mainly gated by cooldown, materials and approval. This
    // floor can be raised once the energy economy is less punishing; 0 disables
    // it. A tool still costs energy in ACTIONS.create.
    createEnergyMin: 0,
    createCooldownMs: 4 * 60 * 1000,
    maxCreations: 24,
    maxPendingApprovals: 2,
    // A hot tool with no cap is a liability. These are deliberate.
    maxPurchase: 2,
    maxDaily: 6,
    maxLifetime: 200,
    prices: {
      postcard: [2.5, 3.5],
      study: [3.5, 5],
      pattern: [2, 3],
    },
    // A simulated buyer turns up a little while after something is listed.
    buyer: {
      firstMs: 45 * 1000,
      minMs: 90 * 1000,
      maxMs: 240 * 1000,
    },
    buyerNames: [
      "a visitor",
      "someone by the fence",
      "a passing stranger",
      "a quiet collector",
      "someone who was just looking",
    ],
    // A good only earns a reward when it answers a real need. Buying one at
    // the wrong moment still costs money.
    goods: {
      berry: {
        label: "berry",
        price: 0.35,
        energyBonus: 0.12,
        effects: { joy: 0.03 },
        need: { energyBelow: 0.5 },
        reason: "you are tired",
      },
      ribbon: {
        label: "ribbon",
        price: 0.6,
        effects: { loneliness: -0.12, joy: 0.03 },
        need: { emotion: "loneliness", above: 0.45 },
        reason: "you feel lonely",
      },
      stamp: {
        label: "stamp",
        price: 0.25,
        effects: { boredom: -0.08 },
        need: { emotion: "boredom", above: 0.55 },
        reason: "you are bored",
      },
      scarf: {
        label: "scarf",
        price: 1.1,
        effects: { anxiety: -0.1, joy: 0.02 },
        need: { emotion: "anxiety", above: 0.45 },
        reason: "you feel uneasy",
      },
    },
  },
};

// The creature is deliberately data-driven. Change `body` to swap the 3D
// figure (see FIGURES in world.js) and rewrite the persona/actions to change
// what it wants. Nothing in the loop assumes a bird.
export const CREATURE = {
  name: "Pino",
  body: "humanoid",
  tagline: "A small autonomous creature. The body is a placeholder; the wants are real.",
  persona:
    "You are Pino, a small creature living in a yard. You have your own wants and moods, and you are not a script. You get bored of doing the same thing, you rest when you are tired, and you would rather try something new than repeat yourself.",
};

export const EMOTIONS = ["joy", "boredom", "anxiety", "loneliness", "anger"];

// Weights used to turn the emotion vector into a single mood number.
export const MOOD_WEIGHTS = {
  joy: 0.35,
  boredom: 0.25,
  anxiety: 0.15,
  loneliness: 0.15,
  anger: 0.1,
};

// Where things are in the 3D world. Action targets refer to these names.
export const SPOTS = {
  ground: { x: 0.2, z: 0.8 },
  path: { x: 1.8, z: 0.15 },
  tree: { x: 3.35, z: -1.7 },
  rock: { x: -1.7, z: 2.35 },
  fence: { x: 0.3, z: -3.55 },
  window: { x: -3.85, z: 0.15 },
  bench: { x: -2.35, z: -1.45 },
  puddle: { x: 2.15, z: 1.85 },
  sky: { x: 0.2, z: -8 },
};

export const PLACES = ["path", "tree", "rock", "fence", "window", "bench", "puddle"];

// Every action is data. `urge` is what the fake brain finds attractive
// (emotion names, plus the special `tired` = 1 - energy). `travel` says
// whether the figure walks to the target first. `reserved` actions are not
// in the random picker and cannot be locked. `lookup` actions take a free
// topic instead of a target from `targets`.
export const ACTIONS = {
  walk: {
    targets: ["path", "tree", "rock", "fence", "window", "bench"],
    travel: true,
    energy: -0.025,
    effects: { boredom: -0.035, joy: 0.02 },
    urge: { boredom: 1.4 },
  },
  look: {
    targets: ["window", "tree", "sky", "fence", "puddle", "rock"],
    travel: true,
    energy: -0.01,
    effects: { boredom: -0.04, anxiety: -0.02 },
    urge: { boredom: 1.2, anxiety: 0.4 },
  },
  reach: {
    targets: ["rock", "fence", "window", "bench", "puddle"],
    travel: true,
    energy: -0.02,
    effects: { joy: 0.04, boredom: -0.03 },
    urge: { joy: 1.2, boredom: 0.6 },
  },
  wait: {
    targets: ["here"],
    travel: false,
    energy: 0.01,
    effects: { boredom: 0.05 },
    urge: { tired: 0.4, boredom: 0.2 },
  },
  rest: {
    targets: ["bench", "ground"],
    travel: true,
    energy: 0.08,
    effects: { boredom: 0.045, anxiety: -0.03 },
    urge: { tired: 3.2, anxiety: 0.5 },
  },
  explore: {
    targets: ["tree", "window", "fence", "path", "rock"],
    travel: true,
    energy: -0.06,
    effects: { boredom: -0.07, joy: 0.03, loneliness: -0.02 },
    urge: { boredom: 3, loneliness: 0.4 },
  },
  stretch: {
    targets: ["here"],
    travel: false,
    energy: -0.01,
    effects: { anxiety: -0.07, anger: -0.03 },
    urge: { anxiety: 3, anger: 0.8 },
  },
  call_out: {
    targets: ["window", "fence", "sky"],
    travel: true,
    energy: -0.03,
    effects: { loneliness: -0.08, joy: 0.02 },
    urge: { loneliness: 3.2 },
  },
  look_up: {
    reserved: true,
    lookup: true,
    targets: [],
    travel: false,
    energy: -0.01,
    effects: { boredom: -0.03 },
    urge: {},
  },
  // Economy tools. They are reserved in the same sense as look_up: never in
  // the random lock pool. `economy` marks the precondition family checked in
  // src/economy.js before the tool is offered or allowed to run.
  create: {
    reserved: true,
    economy: "create",
    targets: ["postcard", "study", "pattern"],
    travel: false,
    energy: -0.05,
    effects: { joy: 0.05, boredom: -0.06 },
    urge: { boredom: 1.5, joy: 0.8 },
  },
  sell: {
    reserved: true,
    economy: "sell",
    targets: ["newest"],
    travel: false,
    energy: -0.01,
    effects: { joy: 0.02, anxiety: -0.02 },
    urge: { anxiety: 0.4 },
  },
  buy: {
    reserved: true,
    economy: "buy",
    targets: ["berry", "ribbon", "stamp", "scarf"],
    travel: false,
    energy: 0,
    effects: {},
    urge: { tired: 0.8, boredom: 0.5, loneliness: 0.4, anxiety: 0.4 },
  },
};

export const LOCK_REASONS = {
  walk: "your legs need a rest, you can't walk",
  look: "you can't focus, looking is blocked",
  reach: "you can't reach for anything right now",
  wait: "you can't stand still",
  rest: "you can't settle down to rest",
  explore: "you're too worn out to explore",
  stretch: "you're too stiff to stretch",
  call_out: "your voice is tired, you can't call out",
};

export const NEWS_TEMPLATES = [
  {
    text: "storm warning for the {place}",
    effects: { anxiety: 0.12, joy: -0.04 },
  },
  {
    text: "someone new showed up by the {place}",
    effects: { loneliness: -0.1, anxiety: 0.06 },
  },
  {
    text: "the {place} looks different than before",
    effects: { boredom: -0.08, joy: 0.05 },
  },
  {
    text: "a loud noise came from the {place}",
    effects: { anxiety: 0.1, anger: 0.07 },
  },
  {
    text: "it's quiet around the {place}",
    effects: { anxiety: -0.06, loneliness: 0.06 },
  },
];

// How a spoken message nudges the emotions before the brain sees it. This is
// deliberately simple and local; the message itself also goes into the prompt
// so the model can react in its own words.
export const MESSAGE_EFFECTS = [
  {
    match: /\b(hi|hello|hey|good morning|good evening)\b/i,
    effects: { joy: 0.06, loneliness: -0.05 },
  },
  {
    match: /\b(love|like you|cute|pretty|beautiful|nice|well done|thank)/i,
    effects: { joy: 0.1, loneliness: -0.06 },
  },
  {
    match: /\b(hate|stupid|ugly|dumb|shut up|go away|worst|annoying)\b/i,
    effects: { anger: 0.12, anxiety: 0.06, joy: -0.06 },
  },
  {
    match: /\b(scared|afraid|fear|storm|loud|thunder|worried|worry|danger)\b/i,
    effects: { anxiety: 0.12, loneliness: 0.04 },
  },
  {
    match: /\b(alone|lonely|nobody|ignored|bored|boring)\b/i,
    effects: { loneliness: 0.1, boredom: 0.06 },
  },
];

export function playableActions() {
  return Object.keys(ACTIONS).filter((name) => !ACTIONS[name].reserved);
}

export function lookupActions() {
  return Object.keys(ACTIONS).filter((name) => ACTIONS[name].lookup);
}

export function economyActions() {
  return Object.keys(ACTIONS).filter((name) => ACTIONS[name].economy);
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function clamp01(value) {
  return clamp(value, 0, 1);
}

export function rand(min, max) {
  return min + Math.random() * (max - min);
}

export function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

// Runs on load. A mistake here should stop the page loudly instead of
// letting the creature silently misbehave.
export function validateConfig() {
  const problems = [];
  for (const name of playableActions()) {
    const spec = ACTIONS[name];
    if (!LOCK_REASONS[name]) problems.push(`missing lock reason for ${name}`);
    if (!Array.isArray(spec.targets) || spec.targets.length === 0) {
      problems.push(`${name} has no targets`);
    }
    if (typeof spec.energy !== "number" || !Number.isFinite(spec.energy)) {
      problems.push(`${name} has a bad energy cost`);
    }
    for (const [emotion, amount] of Object.entries(spec.effects || {})) {
      if (!EMOTIONS.includes(emotion)) {
        problems.push(`${name} affects unknown emotion ${emotion}`);
      }
      if (typeof amount !== "number" || !Number.isFinite(amount)) {
        problems.push(`${name} has a bad effect on ${emotion}`);
      }
    }
    for (const target of spec.targets || []) {
      if (!(target in SPOTS) && target !== "here") {
        problems.push(`${name} targets unknown spot ${target}`);
      }
    }
  }
  for (const name of lookupActions()) {
    if (ACTIONS[name].reserved !== true) {
      problems.push(`lookup action ${name} should be reserved`);
    }
  }
  for (const name of economyActions()) {
    const spec = ACTIONS[name];
    if (spec.reserved !== true) {
      problems.push(`economy action ${name} should be reserved`);
    }
    if (!Array.isArray(spec.targets) || spec.targets.length === 0) {
      problems.push(`${name} has no targets`);
    }
    if (typeof spec.energy !== "number" || !Number.isFinite(spec.energy)) {
      problems.push(`${name} has a bad energy cost`);
    }
    for (const [emotion, amount] of Object.entries(spec.effects || {})) {
      if (!EMOTIONS.includes(emotion)) {
        problems.push(`${name} affects unknown emotion ${emotion}`);
      }
      if (typeof amount !== "number" || !Number.isFinite(amount)) {
        problems.push(`${name} has a bad effect on ${emotion}`);
      }
    }
  }
  for (const name of Object.keys(CONFIG.economy.goods)) {
    if (!ACTIONS.buy.targets.includes(name)) {
      problems.push(`good ${name} is not a buy target`);
    }
    if (!(CONFIG.economy.goods[name].price <= CONFIG.economy.maxPurchase)) {
      problems.push(`good ${name} costs more than the per-purchase cap`);
    }
  }
  if (!(CONFIG.economy.supplyCost <= CONFIG.economy.maxPurchase)) {
    problems.push("supplyCost is above the per-purchase cap");
  }
  const weightSum = Object.values(MOOD_WEIGHTS).reduce((sum, value) => sum + value, 0);
  if (Math.abs(weightSum - 1) > 1e-6) {
    problems.push(`mood weights should sum to 1, got ${weightSum}`);
  }
  if (problems.length) {
    throw new Error(`config problem:\n- ${problems.join("\n- ")}`);
  }
}
