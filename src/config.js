export const CONFIG = {
  // Reward / repetition. Pino's felt model: a win is small, a setback is 7.5x
  // heavier, and repetition only turns negative when it is the same exact thing
  // again with nothing changed. A varied run (looking at different things) only
  // tires the action, it does not punish it.
  boost: 0.015,
  repeatMultiplier: 7.5,
  ababExtra: 0.06,
  moodCap: 0.12,
  energyCap: 0.1,
  setbackWeight: 7.5,
  rutGrace: 1,
  actionFatigue: 0.35,
  actionFatigueFloor: 0.3,
  energyBaseline: 0.55,
  energyRecovery: 0.02,
  drift: 0.025,
  logSize: 12,
  promptHistory: 5,

  // Think speed, in seconds
  thinkCalm: 12,
  thinkExcited: 4,

  // The body is server-owned. 10 Hz is enough for a walking template and
  // cheap enough that housekeeping stays on its own 1 Hz clock.
  world: {
    hz: 10,
    walkSpeed: 1.15,
    exploreSpeed: 1.85,
    // Stop this close to the goal. The goal already includes the prop's
    // collider radius, so the body visibly stops at the edge of a bench.
    arriveEpsilon: 0.05,
    // A wider body (the Hollow Walker) needs a little more clearance than the
    // old placeholder. Used by the server movement step.
    bodyRadius: 0.3,
    // Free wandering: a point in any direction, checked for walkability and a
    // clear straight path. He is not walking to a named asset, so no map is
    // consulted and no landmark is assumed.
    wander: {
      minDistance: 2.5,
      maxDistance: 9,
      exploreMaxDistance: 13,
      tries: 28,
    },
    // Discovery is sight, not omniscience. Props within the near radius are
    // noticed behind him too; farther props have to be in front.
    sightRange: 15,
    sightNear: 4.5,
    sightHalfAngle: 1.7,
    // One real hour is one in-world day, the 3EYES rate. The clock only drives
    // light and the journal's sense of day; it never changes the think interval.
    // Neon Rain opens at 21:00 so a fresh district starts in its signature
    // deep-night rain, then cycles through dawn, overcast day and dusk.
    realSecondsPerDay: 3600,
    startMinutes: 21 * 60,
  },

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
    // After an unreachable or busy Ollama, keep auto mode but wait this long
    // before trying again. One failed call must not disable the real brain.
    retryMs: 30000,
    fakeFallback: true,
  },

  // Web lookups, served by server.js. The browser never fetches a page.
  lookup: {
    maxWords: 220,
    timeoutMs: 8000,
    // The internet cafe may read any public host. Loopback, private networks
    // and non-http protocols are still refused in fetch-page.js.
    allowAnyHost: true,
    searchUrl: "https://www.bing.com/search?format=rss&q=",
    maxResults: 5,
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

  // The mind, not a fact table. Three sections of first-person memories
  // (what I remember / what I have worked out / what the world lets me do).
  // Strength halves every three weeks without reinforcement; a section holds
  // 24 memories and a full section forces a new line to beat the weakest one.
  // At the end of each in-world day he sleeps and rewrites what mattered.
  memory: {
    halfLifeDays: 21,
    forgetBelow: 0.15,
    recallBoost: 0.03,
    maxStrength: 0.95,
    // One word can own at most four memories in a section, one pair at most
    // two. A new line has to beat the weakest line in that subject to replace
    // it, so he cannot fixate on one thing.
    maxPerWord: 4,
    maxPerPair: 2,
    maxPerSection: 24,
    maxMemories: 72,
    // Decay is continuous; the sweep only rewrites the numbers.
    sweepEveryMin: 60,
    // Sleep is scheduled in-world. One real hour is one in-world day, so this
    // fires about once per real hour; `minSleepGapMs` stops a restart loop from
    // consolidating repeatedly.
    sleepAtMinutes: 23 * 60,
    minSleepGapMs: 30 * 60 * 1000,
    // The daily log is his working memory for the sleep pass. It is mirrored
    // to markdown and garbage-collected after a week.
    dayLogMax: 400,
    dayLogKeepDays: 7,
    consolidateMaxChanges: 3,
    consolidateMaxChars: 2400,
  },

  // Needs are drives, not emotions. They rise with real time, gate the food
  // and sleep tools, and feed the fake brain's urges. 0 = satisfied, 1 = urgent.
  needs: {
    startHunger: 0.25,
    startRest: 0.15,
    startCuriosity: 0.35,
    // One real hour is one in-world day. These rates push hunger from 0.25 to
    // urgent across roughly half a day, and curiosity rises while he is idle.
    hungerRate: 0.00035,
    restRate: 0.0003,
    curiosityRate: 0.00022,
    eatBelow: 0.2,
    sleepAbove: 0.45,
    forageCooldownMs: 60000,
    drinkCooldownMs: 30000,
    restaurantCooldownMs: 60000,
    orderHungerAbove: 0.35,
  },

  // Wants: one new request per real day, but unresolved wants stack up. The
  // library keeps the ones that get done, with the note that resolved them.
  want: {
    ttlMs: 30 * 24 * 60 * 60 * 1000,
    everyMs: 24 * 60 * 60 * 1000,
    maxActive: 12,
    maxHistory: 30,
    maxChars: 160,
    maxWhyChars: 160,
    maxPerThink: 1,
    minContentWords: 2,
    fakeChance: 0.2,
  },

  // Offerings: the visitor interaction that replaces chat. A word spawns in
  // the world, the creature has to come across it, and only a kept offering
  // raises standing. The judge is one small model call, not a conversation.
  offering: {
    textMax: 280,
    minGapMs: 5000,
    // The creature must walk to find one: the sense radius is smaller than the
    // spawn distance, and offers are biased to props so a wanderer crosses them.
    senseRadius: 4,
    interactRadius: 1.2,
    minSpawnDistance: 8,
    maxSpawnDistance: 20,
    // If the brain ignores a noticed offering this long, the next thought is
    // forced to inspect it. The world intruding is deliberate, like a newsletter.
    overrideAfterMs: 120000,
    judgeTimeoutMs: 10000,
    maxJudgeRetries: 3,
    dailyCaps: [3, 4, 6, 8],
    standing: [0, 1, 3, 10],
    // Substring blocklist hook. Empty by default; a deployment with public
    // traffic should fill it or put a queue in front of `waiting`.
    blocklist: [],
  },

  // A fake ledger and a finite tool catalog. The model can only pick from
  // `create`, `sell` and `buy` when their preconditions pass, and every spend
  // is checked against a per-purchase, per-day and lifetime cap. Money is
  // simulated: nothing here touches a real account.
  // Writing. A piece is generated, saved as a markdown document, and only the
  // ones he likes enough are posted to /writings.
  writing: {
    cooldownMs: 30 * 60 * 1000,
    publishAbove: 0.72,
    maxPieces: 40,
    maxDrafts: 20,
  },

  // Mail. He can write at the post office, but only to people an operator has
  // explicitly added as permitted recipients. Nothing here sends to an address
  // the model invents: the recipient list is the allowlist. With no SMTP relay
  // configured every letter is still composed and saved under data/outbox/.
  mail: {
    address: "wamdarius@localhost",
    fromName: "Wamdarius",
    // A letter is a specific act, not a habit. He gets one a day, and only when
    // he has a concrete thing to ask or tell the recipient (see mailHook).
    cooldownMs: 20 * 60 * 1000,
    maxPerDay: 1,
    maxSubject: 90,
    maxBody: 1600,
    maxRecipients: 25,
    maxOutbox: 100,
    // SMTP timeout. A slow relay must never hold the simulation loop.
    timeoutMs: 15000,
  },

  // Doomscrolling. He has to be at the internet cafe (the screens are there),
  // and a session is a real time sink: a handful of short videos, then the loop
  // resumes. The repetition and mood systems are what make it a habit he can
  // fall into rather than a free reward.
  video: {
    cooldownMs: 15 * 60 * 1000,
    maxPerDay: 4,
    // How many results the feed asks for, and how many of them are "watched"
    // during one session.
    maxResults: 8,
    sessionVideos: 5,
    perVideoMs: 12000,
    queryWords: 8,
    // A mix of things a bored creature in a neon district might fall into.
    topics: [
      "neon city at night",
      "street food night market",
      "cats being weird",
      "tiny apartments",
      "rain on a window",
      "old arcade games",
      "how noodles are made",
      "deep sea creatures",
      "people dancing in the street",
      "late night train rides",
      "glowing fish",
      "miniature painting",
      "robot vacuum fails",
      "satisfying glass blowing",
      "night aquarium",
    ],
  },

  // The archive: completed wants plus one compressed entry for every 24
  // in-world days (one real day).
  library: {
    maxEntries: 300,
    daysPerCycle: 24,
    maxSummaryChars: 1200,
  },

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
  name: "Wamdarius",
  body: "walker",
  model: {
    // Quaternius Universal Base Characters + Universal Animation Library (CC0).
    // The character and the animation library share the same 65-joint rig, so
    // clips from the library bind to the character by bone name.
    url: "/assets/creature/quaternius-walker.glb",
    animationUrl: "/assets/creature/universal-animation-library.glb",
    height: 1.9,
    clips: {
      idle: "Idle_Loop",
      walk: "Walk_Loop",
      run: "Jog_Fwd_Loop",
      eat: "Interact",
      rest: "Sitting_Idle_Loop",
      dance: "Dance_Loop",
    },
    // Radians added to the model after load. The source faces +Z.
    facing: 0,
  },
  tagline: "A hollow walker. He decides what to do, and remembers what mattered.",
  persona:
    "You are Wamdarius, a hollow walker living in a neon city district. You have your own wants and moods, and you are not a script. You get hungry, tired and bored, you rest when you need to, and you would rather try something new than repeat yourself.",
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

// Action targets are tags in world/world.json, not positions. The manifest
// validator checks that every non-pseudo target exists. Pseudo targets:
// here (current point), ground (nearest walkable point), sky (look up).
//
// Every action is data. `urge` is what the fake brain finds attractive
// (emotion names, plus the special `tired` = 1 - energy). `travel` says
// whether the figure walks to the target first. `reserved` actions are not
// in the random picker and cannot be locked. `lookup` actions take a free
// topic instead of a target from `targets`. Targets are tags in
// `world/world.json`; a shared tag resolves to the nearest prop.
export const ACTIONS = {
  walk: {
    targets: ["somewhere"],
    travel: true,
    // A free point in any direction. He has no map of the district yet.
    wander: true,
    energy: -0.025,
    effects: { boredom: -0.035, joy: 0.02 },
    needEffects: { curiosity: -0.01 },
    urge: { boredom: 1.4 },
  },
  look: {
    targets: ["around"],
    travel: false,
    observation: true,
    energy: -0.01,
    effects: { boredom: -0.04, anxiety: -0.02 },
    needEffects: { curiosity: -0.03 },
    urge: { boredom: 1.2, anxiety: 0.4 },
  },
  reach: {
    targets: ["around"],
    travel: false,
    observation: true,
    energy: -0.02,
    effects: { joy: 0.04, boredom: -0.03 },
    needEffects: { curiosity: -0.02 },
    urge: { joy: 1.2, boredom: 0.6 },
  },
  wait: {
    targets: ["here"],
    travel: false,
    energy: 0.01,
    effects: { boredom: 0.05 },
    urge: { tired: 0.4, boredom: 0.2 },
  },
  think: {
    targets: ["here"],
    travel: false,
    energy: 0,
    effects: { boredom: -0.02 },
    needEffects: { curiosity: -0.06 },
    urge: { curiosity: 2.4, boredom: 0.9 },
  },
  listen: {
    targets: ["here"],
    travel: false,
    energy: 0,
    effects: { anxiety: -0.04, loneliness: -0.02 },
    needEffects: { curiosity: -0.01 },
    urge: { anxiety: 1.8, loneliness: 0.8 },
  },
  rest: {
    targets: ["ground"],
    travel: false,
    energy: 0.08,
    effects: { boredom: 0.045, anxiety: -0.03 },
    urge: { tired: 3.2, anxiety: 0.5 },
  },
  explore: {
    targets: ["somewhere"],
    travel: true,
    // The long wander. Faster and farther than a walk, still without a map.
    wander: true,
    energy: -0.06,
    effects: { boredom: -0.07, joy: 0.03, loneliness: -0.02 },
    needEffects: { curiosity: -0.08 },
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
    targets: ["around"],
    travel: false,
    observation: true,
    energy: -0.03,
    effects: { loneliness: -0.08, joy: 0.02 },
    urge: { loneliness: 3.2 },
  },
  dance: {
    targets: ["here"],
    travel: false,
    energy: -0.05,
    effects: { joy: 0.08, boredom: -0.08 },
    needEffects: { curiosity: -0.02 },
    urge: { joy: 1.6, boredom: 1.2 },
  },
  look_up: {
    reserved: true,
    lookup: true,
    targets: [],
    travel: true,
    // Sit at the internet cafe, then read. The topic is free text; `place` is
    // what the body walks to first.
    place: "internet-cafe",
    energy: -0.01,
    effects: { boredom: -0.03 },
    needEffects: { curiosity: -0.12 },
    urge: { curiosity: 1.6 },
  },
  // Generic interaction with a world asset. Reserved and dynamic: its targets
  // are prop tags gathered from the manifest at runtime (M8 offers it while an
  // offering is in focus; M9 uses the same action for eating and using props).
  inspect: {
    reserved: true,
    dynamic: true,
    targets: [],
    travel: true,
    energy: -0.01,
    effects: { boredom: -0.04, joy: 0.02 },
    needEffects: { curiosity: -0.04 },
    urge: { boredom: 0.7, joy: 0.4 },
  },
  // Body tools. Reserved and gated by src/needs.js: the food chain is
  // forage -> berry in the inventory -> eat, and sleep is offered when the body
  // is tired or it is night. They never appear in the brief unless they can run.
  forage: {
    reserved: true,
    need: "forage",
    targets: ["berry-bush"],
    travel: true,
    energy: -0.02,
    effects: { boredom: -0.03 },
    needEffects: { curiosity: -0.05 },
    urge: { hunger: 1.4, curiosity: 0.6 },
  },
  eat: {
    reserved: true,
    need: "eat",
    targets: ["berry"],
    travel: false,
    energy: -0.005,
    effects: { joy: 0.03 },
    urge: { hunger: 3 },
  },
  drink: {
    reserved: true,
    need: "drink",
    targets: ["puddle"],
    travel: true,
    energy: -0.005,
    effects: { joy: 0.02, anxiety: -0.01 },
    urge: { hunger: 0.6 },
  },
  order_food: {
    reserved: true,
    need: "order_food",
    targets: ["restaurant"],
    travel: true,
    // The dish itself is free text (`decision.food`), because a restaurant can
    // serve anything that exists. The target is only the building.
    freeFood: true,
    energy: -0.01,
    effects: { joy: 0.05 },
    needEffects: { curiosity: -0.01 },
    urge: { hunger: 3.4 },
  },
  sleep: {
    reserved: true,
    need: "sleep",
    targets: ["ground"],
    travel: false,
    energy: 0.18,
    effects: { anxiety: -0.05, joy: 0.02 },
    urge: { rest: 3, tired: 1.5 },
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
  write: {
    reserved: true,
    writing: true,
    targets: ["a piece"],
    travel: false,
    energy: -0.02,
    effects: { joy: 0.05, boredom: -0.07 },
    needEffects: { curiosity: -0.03 },
    urge: { boredom: 1.9, joy: 0.8, curiosity: 0.6 },
  },
  // Mail. The target is a permitted recipient id, not a tag; `place` sends the
  // body to the post office first, the same way look_up walks to the cafe. It
  // is offered only while src/mail.js says there is a permitted person and a
  // post office he has actually seen.
  send_email: {
    reserved: true,
    mail: true,
    targets: [],
    place: "post-office",
    travel: true,
    energy: -0.02,
    effects: { loneliness: -0.07, joy: 0.03 },
    needEffects: { curiosity: -0.02 },
    urge: { loneliness: 2.6, joy: 0.6 },
  },
  // Doomscroll. The internet cafe is the screen; the server fetches a short
  // YouTube feed and the body stays put for the length of a session. Boredom
  // falls, but the mood hit from doing it again is the point.
  doomscroll: {
    reserved: true,
    video: true,
    targets: ["feed"],
    place: "internet-cafe",
    travel: true,
    energy: -0.01,
    effects: { boredom: -0.09, joy: 0.02, anxiety: 0.04 },
    needEffects: { curiosity: -0.06 },
    urge: { boredom: 2.9, loneliness: 0.9, anxiety: 0.4 },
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
  think: "your thoughts are too loud to settle",
  listen: "you can't quiet yourself enough to listen",
  rest: "you can't settle down to rest",
  explore: "you're too worn out to explore",
  stretch: "you're too stiff to stretch",
  call_out: "your voice is tired, you can't call out",
  dance: "you're too stiff to dance",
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

export function playableActions() {
  return Object.keys(ACTIONS).filter((name) => !ACTIONS[name].reserved);
}

export function lookupActions() {
  return Object.keys(ACTIONS).filter((name) => ACTIONS[name].lookup);
}

export function economyActions() {
  return Object.keys(ACTIONS).filter((name) => ACTIONS[name].economy);
}

export function mailActions() {
  return Object.keys(ACTIONS).filter((name) => ACTIONS[name].mail);
}

export function videoActions() {
  return Object.keys(ACTIONS).filter((name) => ACTIONS[name].video);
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
/**
 * Runs at startup. `world` is optional so the scoring self-check can run
 * without a manifest; when it is passed, every action target must be a real
 * tag in the world. Pseudo targets are resolved from the body, not a prop.
 */
export function validateConfig(world = null) {
  const problems = [];
  const tags = world ? new Set(world.tags || []) : null;
  const pseudo = new Set(["here", "ground", "sky", "somewhere", "around"]);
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
      if (pseudo.has(target)) continue;
      if (tags && !tags.has(target)) {
        problems.push(`${name} targets unknown tag ${target}`);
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
  for (const name of mailActions()) {
    const spec = ACTIONS[name];
    if (spec.reserved !== true) {
      problems.push(`mail action ${name} should be reserved`);
    }
    if (typeof spec.place !== "string" || !spec.place) {
      problems.push(`mail action ${name} has no place to write from`);
    } else if (tags && !tags.has(spec.place)) {
      problems.push(`mail action ${name} uses unknown place ${spec.place}`);
    }
    if (spec.travel !== true) {
      problems.push(`mail action ${name} should walk to its place`);
    }
    if (typeof spec.energy !== "number" || !Number.isFinite(spec.energy)) {
      problems.push(`mail action ${name} has a bad energy cost`);
    }
  }
  for (const name of videoActions()) {
    const spec = ACTIONS[name];
    if (spec.reserved !== true) {
      problems.push(`video action ${name} should be reserved`);
    }
    if (typeof spec.place !== "string" || !spec.place) {
      problems.push(`video action ${name} has no screen to watch`);
    } else if (tags && !tags.has(spec.place)) {
      problems.push(`video action ${name} uses unknown place ${spec.place}`);
    }
    if (spec.travel !== true) {
      problems.push(`video action ${name} should walk to its screen`);
    }
    if (!Array.isArray(spec.targets) || spec.targets.length === 0) {
      problems.push(`video action ${name} has no targets`);
    }
    if (typeof spec.energy !== "number" || !Number.isFinite(spec.energy)) {
      problems.push(`video action ${name} has a bad energy cost`);
    }
  }
  for (const [name, spec] of Object.entries(ACTIONS)) {
    if (!spec.need) continue;
    if (spec.reserved !== true) problems.push(`need action ${name} should be reserved`);
    if (!Array.isArray(spec.targets) || spec.targets.length === 0) {
      problems.push(`need action ${name} has no targets`);
    }
    if (typeof spec.energy !== "number" || !Number.isFinite(spec.energy)) {
      problems.push(`need action ${name} has a bad energy cost`);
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
