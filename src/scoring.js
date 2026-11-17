import {
  ACTIONS,
  CONFIG,
  EMOTIONS,
  MOOD_WEIGHTS,
  clamp,
  clamp01,
  validateConfig,
} from "./config.js";

export function moodOf(emotions) {
  return clamp01(
    emotions.joy * MOOD_WEIGHTS.joy +
      (1 - emotions.boredom) * MOOD_WEIGHTS.boredom +
      (1 - emotions.anxiety) * MOOD_WEIGHTS.anxiety +
      (1 - emotions.loneliness) * MOOD_WEIGHTS.loneliness +
      (1 - emotions.anger) * MOOD_WEIGHTS.anger,
  );
}

export function excitementOf(emotions, energy) {
  return clamp01(moodOf(emotions) * energy * (1 - emotions.boredom));
}

export function thinkInterval(excitement) {
  return CONFIG.thinkCalm - (CONFIG.thinkCalm - CONFIG.thinkExcited) * excitement;
}

export function actionKey(action, target) {
  return `${action}|${target || ""}`;
}

// What counts as "the world changed" for the repetition guard. The point is to
// separate a rut from variety: the same action at the same place with nothing
// new is a rut; the same action at different things is not. Energy and mood are
// deliberately excluded so their own small drift does not erase a rut.
export function decisionContext(state) {
  return [
    Math.round((Number(state.body?.x) || 0) * 2),
    Math.round((Number(state.body?.z) || 0) * 2),
    Math.floor((Number(state.clockMinutes) || 0) / 15),
    Object.keys(state.seen || {}).length,
    (state.wants || []).length,
    state.reading?.at || 0,
    state.focusOffering?.id || "",
    state.wonder?.text || "",
    Number(state.inventory?.berry) || 0,
  ].join("|");
}

export function driftEmotions(emotions, dt) {
  const next = {};
  const step = CONFIG.drift * dt;
  for (const name of EMOTIONS) {
    const value = emotions[name];
    next[name] = clamp01(value + (0.5 - value) * step);
  }
  return next;
}

// Energy is an axis, not a battery that only goes down. It fades toward a
// middle setting when nothing is happening, while actions still spend it.
export function driftEnergy(energy, dt) {
  const value = clamp01(Number(energy) || 0);
  const step = clamp01(CONFIG.energyRecovery * dt);
  return clamp01(value + (CONFIG.energyBaseline - value) * step);
}

// Catch the A, B, A, B loophole. `keys` already includes the new action.
function isAbab(keys) {
  if (keys.length < 4) return false;
  const [a, b, c, d] = keys.slice(-4);
  return a === c && b === d && a !== b;
}

function capMoodChange(before, after) {
  const delta = moodOf(after) - moodOf(before);
  const capped = clamp(delta, -CONFIG.moodCap, CONFIG.moodCap);
  if (Math.abs(delta) < 1e-8 || Math.abs(delta - capped) < 1e-8) return after;
  const scale = capped / delta;
  const mixed = {};
  for (const name of EMOTIONS) {
    mixed[name] = clamp01(before[name] + (after[name] - before[name]) * scale);
  }
  return mixed;
}

// Turn a mood reward into a visible shift in the emotion bars. Joy and
// boredom move together because they carry the most mood weight.
function applyEmotionShift(emotions, moodDelta) {
  const share = moodDelta / (MOOD_WEIGHTS.joy + MOOD_WEIGHTS.boredom);
  return {
    ...emotions,
    joy: clamp01(emotions.joy + share),
    boredom: clamp01(emotions.boredom - share),
    anger: clamp01(emotions.anger - share * 0.4),
  };
}

export function scoreDecision(state, decision, now) {
  const spec = ACTIONS[decision.action];
  if (!spec) throw new Error(`unknown action: ${decision.action}`);

  const key = decision.rutKey || actionKey(decision.action, decision.target);
  const prior = state.log.filter((entry) => entry.key === key);
  const priorCount = prior.length;
  const previous = state.log.at(-1);
  const sameAsPrevious = previous?.key === key;
  const context = decisionContext(state);
  const noChangeRepeats = sameAsPrevious
    ? previous.context === context
      ? Math.max(0, Number(previous.noChangeRepeats) || 0) + 1
      : 0
    : 0;
  const keys = [...state.log.map((entry) => entry.key), key];
  const pattern = isAbab(keys);
  const wasted = decision.wasted === true;
  // A tool can succeed and still earn nothing. Buying a ribbon when it is not
  // lonely spends the money without moving the mood; it is not a wasted turn,
  // so it does not take the locked-action penalty either.
  const reward = decision.reward !== false;

  // Action fatigue is what makes a repeated move feel like less. It only
  // reduces the positive reward; it never turns a varied run into a punishment.
  const sameAction = state.log.filter(
    (entry) => entry.action === decision.action && !entry.wasted,
  ).length;
  const fatigue = Math.max(
    CONFIG.actionFatigueFloor,
    1 / (1 + sameAction * CONFIG.actionFatigue),
  );

  let rawMoodDelta;
  if (wasted) {
    rawMoodDelta = -CONFIG.boost * CONFIG.setbackWeight;
  } else if (!reward) {
    rawMoodDelta = 0;
  } else if (noChangeRepeats > CONFIG.rutGrace) {
    // Same exact thing, same world, too many times. A rut is a setback.
    rawMoodDelta =
      -CONFIG.boost *
      CONFIG.repeatMultiplier *
      (noChangeRepeats - CONFIG.rutGrace);
  } else if (noChangeRepeats > 0) {
    // One repeat with nothing changed is allowed, but it earns nothing.
    rawMoodDelta = 0;
  } else {
    rawMoodDelta = CONFIG.boost * fatigue;
  }
  if (!wasted && reward && pattern) rawMoodDelta -= CONFIG.ababExtra;

  // Energy follows the same reward signal, plus the action's own running cost
  // and any conditional bonus from the economy.
  let energyDelta = clamp(rawMoodDelta, -CONFIG.energyCap, CONFIG.energyCap);
  if (!wasted) {
    energyDelta += spec.energy + (reward ? decision.energyBonus || 0 : 0);
  }

  let emotions = { ...state.emotions };
  const effects = decision.effects || spec.effects || {};
  const effectScale =
    wasted || !reward
      ? 0
      : noChangeRepeats > CONFIG.rutGrace
        ? 0
        : noChangeRepeats > 0
          ? 0.25
          : 1;
  if (effectScale > 0) {
    for (const [name, amount] of Object.entries(effects)) {
      if (!EMOTIONS.includes(name)) continue;
      emotions[name] = clamp01(emotions[name] + amount * effectScale);
    }
  }
  emotions = applyEmotionShift(emotions, rawMoodDelta);
  const beforeMood = moodOf(state.emotions);
  emotions = capMoodChange(state.emotions, emotions);
  const moodDelta = moodOf(emotions) - beforeMood;

  const entry = {
    action: decision.action,
    target: decision.target,
    feeling: decision.feeling,
    thought: decision.thought || "",
    key,
    context,
    wasted,
    repeat: !wasted && sameAsPrevious,
    rut: !wasted && noChangeRepeats > CONFIG.rutGrace,
    pattern: !wasted && pattern,
    times: priorCount,
    noChangeRepeats,
    fatigue,
    rawMoodDelta,
    moodDelta,
    at: now,
  };

  return {
    emotions,
    energy: clamp01(state.energy + energyDelta),
    log: [...state.log, entry].slice(-CONFIG.logSize),
    entry,
  };
}

// A cheap unit test that runs before anything is rendered. If this throws,
// the page shows nothing rather than a creature acting on broken math.
export function selfCheck() {
  validateConfig();

  const base = {
    emotions: {
      joy: 0.5,
      boredom: 0.5,
      anxiety: 0.5,
      loneliness: 0.5,
      anger: 0.5,
    },
    energy: 0.6,
    log: [],
  };
  const fresh = scoreDecision(
    base,
    { action: "look", target: "tree", feeling: "calm" },
    0,
  );
  if (fresh.entry.rawMoodDelta !== CONFIG.boost) {
    throw new Error("a new action should boost mood");
  }
  if (fresh.entry.moodDelta <= 0) {
    throw new Error("a new action should raise mood");
  }

  const once = scoreDecision(
    fresh,
    { action: "look", target: "tree", feeling: "calm" },
    1,
  );
  if (once.entry.rawMoodDelta !== 0) {
    throw new Error("one repeat with nothing changed should earn nothing");
  }
  if (once.entry.rut) {
    throw new Error("one repeat is not a rut yet");
  }

  const twice = {
    ...once,
    ...scoreDecision(
      { ...base, ...once },
      { action: "look", target: "tree", feeling: "calm" },
      2,
    ),
  };
  if (!twice.entry.rut) throw new Error("the third identical act should be a rut");
  if (!(twice.entry.rawMoodDelta < 0)) {
    throw new Error("a rut should lower mood");
  }
  if (twice.entry.moodDelta < -CONFIG.moodCap - 1e-6) {
    throw new Error("mood change should stay inside the cap");
  }

  // Looking at different things is not a rut. The action may tire, but the
  // reward stays positive and the mood penalty never fires.
  let varied = base;
  for (const target of ["tree", "window", "rock", "fence"]) {
    const result = scoreDecision(
      varied,
      { action: "look", target, feeling: "calm" },
      0,
    );
    if (result.entry.rut) throw new Error("variety should not be a rut");
    if (!(result.entry.rawMoodDelta > 0)) {
      throw new Error("looking at a new thing should still reward");
    }
    varied = { ...varied, ...result };
  }

  let state = base;
  const pattern = [
    ["walk", "path"],
    ["look", "sky"],
    ["walk", "path"],
    ["look", "sky"],
  ];
  for (const [action, target] of pattern) {
    state = {
      ...state,
      ...scoreDecision(state, { action, target, feeling: "calm" }, 0),
    };
  }
  if (!state.entry.pattern) {
    throw new Error("A B A B should be flagged");
  }
  if (state.entry.rawMoodDelta >= CONFIG.boost) {
    throw new Error("an alternating pair should add an extra penalty");
  }

  const drifted = driftEmotions({ ...base.emotions, boredom: 1, joy: 0 }, 1);
  if (!(drifted.boredom < 1 && drifted.joy > 0)) {
    throw new Error("emotions should drift toward the middle");
  }
  if (!(driftEnergy(0, 1) > 0 && driftEnergy(1, 1) < 1)) {
    throw new Error("energy should drift toward the baseline");
  }

  const calm = thinkInterval(0);
  const wired = thinkInterval(1);
  if (calm !== CONFIG.thinkCalm || wired !== CONFIG.thinkExcited) {
    throw new Error("think speed should run from 4s to 12s");
  }
}
