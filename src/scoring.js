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

export function driftEmotions(emotions, dt) {
  const next = {};
  const step = CONFIG.drift * dt;
  for (const name of EMOTIONS) {
    const value = emotions[name];
    next[name] = clamp01(value + (0.5 - value) * step);
  }
  return next;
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

  const key = actionKey(decision.action, decision.target);
  const prior = state.log.filter((entry) => entry.key === key);
  const priorCount = prior.length;
  const keys = [...state.log.map((entry) => entry.key), key];
  const pattern = isAbab(keys);
  const wasted = decision.wasted === true;
  // A tool can succeed and still earn nothing. Buying a ribbon when it is not
  // lonely spends the money without moving the mood; it is not a wasted turn,
  // so it does not take the locked-action penalty either.
  const reward = decision.reward !== false;

  let rawMoodDelta = wasted
    ? -CONFIG.wastedPenalty
    : !reward
      ? 0
      : priorCount === 0
        ? CONFIG.boost
        : -CONFIG.repeatMultiplier * CONFIG.boost * priorCount;
  if (!wasted && reward && pattern) rawMoodDelta -= CONFIG.ababExtra;

  // Energy follows the same reward signal (repeats hurt 7x), plus the
  // action's own running cost and any conditional bonus from the economy.
  let energyDelta = clamp(rawMoodDelta, -CONFIG.energyCap, CONFIG.energyCap);
  if (!wasted) {
    energyDelta += spec.energy + (reward ? decision.energyBonus || 0 : 0);
  }

  let emotions = { ...state.emotions };
  const effects = decision.effects || spec.effects || {};
  if (!wasted && reward) {
    for (const [name, amount] of Object.entries(effects)) {
      if (!EMOTIONS.includes(name)) continue;
      emotions[name] = clamp01(emotions[name] + amount);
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
    wasted,
    repeat: !wasted && priorCount > 0,
    pattern: !wasted && pattern,
    times: priorCount,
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
  const expected = -CONFIG.repeatMultiplier * CONFIG.boost;
  if (Math.abs(once.entry.rawMoodDelta - expected) > 1e-8) {
    throw new Error("the first repeat should be 7x the boost");
  }
  if (!(once.entry.moodDelta < -fresh.entry.moodDelta)) {
    throw new Error("a repeat should lower mood harder than a new action raises it");
  }
  if (once.entry.moodDelta < -CONFIG.moodCap - 1e-6) {
    throw new Error("mood change should stay inside the cap");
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
  if (state.entry.rawMoodDelta >= expected) {
    throw new Error("an alternating pair should add an extra penalty");
  }

  const drifted = driftEmotions({ ...base.emotions, boredom: 1, joy: 0 }, 1);
  if (!(drifted.boredom < 1 && drifted.joy > 0)) {
    throw new Error("emotions should drift toward the middle");
  }

  const calm = thinkInterval(0);
  const wired = thinkInterval(1);
  if (calm !== CONFIG.thinkCalm || wired !== CONFIG.thinkExcited) {
    throw new Error("think speed should run from 4s to 12s");
  }
}
