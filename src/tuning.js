// The live tuning knobs, in one place. The server validates and persists them;
// the viewer renders sliders from the same list, so the two cannot disagree
// about ranges or labels.
import { CONFIG } from "./config.js";

export const TUNING = [
  { key: "boost", label: "New-action boost", min: 0.005, max: 0.05, step: 0.005, digits: 3 },
  { key: "repeatMultiplier", label: "Rut penalty", min: 1, max: 12, step: 0.5, digits: 1, suffix: "×" },
  { key: "setbackWeight", label: "Setback weight", min: 1, max: 15, step: 0.5, digits: 1, suffix: "×" },
  { key: "actionFatigue", label: "Action fatigue", min: 0, max: 1, step: 0.05, digits: 2 },
  { key: "energyRecovery", label: "Energy recovery", min: 0, max: 0.1, step: 0.005, digits: 3 },
  { key: "drift", label: "Emotion drift", min: 0, max: 0.1, step: 0.005, digits: 3 },
  { key: "moodCap", label: "Mood cap / turn", min: 0.02, max: 0.3, step: 0.01, digits: 2 },
  { key: "thinkCalm", label: "Think · calm", min: 4, max: 40, step: 1, digits: 0, suffix: "s" },
  { key: "thinkExcited", label: "Think · excited", min: 1, max: 20, step: 0.5, digits: 1, suffix: "s" },
  { key: "lockDurationMin", label: "Lock minimum", min: 10, max: 300, step: 10, digits: 0, suffix: "s" },
];

export const DEFAULT_TUNING = Object.fromEntries(
  TUNING.map((item) => [item.key, CONFIG[item.key]]),
);

export function tuningValues() {
  return Object.fromEntries(TUNING.map((item) => [item.key, CONFIG[item.key]]));
}

// Excited must stay faster than calm: the loop schedules the next thought from
// these two numbers and would otherwise wait longer when it is wired.
export function enforceTuningOrder() {
  if (CONFIG.thinkExcited >= CONFIG.thinkCalm) {
    CONFIG.thinkExcited = Math.max(1, CONFIG.thinkCalm - 1);
  }
}

// Apply a partial patch of slider values. Unknown keys and non-finite values
// are ignored, and every value is clamped to the slider's own range so a hand
// written request cannot push the simulation somewhere the UI cannot undo.
export function applyTuning(patch) {
  const applied = {};
  if (!patch || typeof patch !== "object") return applied;
  for (const item of TUNING) {
    if (!(item.key in patch)) continue;
    const value = Number(patch[item.key]);
    if (!Number.isFinite(value)) continue;
    CONFIG[item.key] = Math.max(item.min, Math.min(item.max, value));
    applied[item.key] = CONFIG[item.key];
  }
  enforceTuningOrder();
  if ("thinkExcited" in applied) applied.thinkExcited = CONFIG.thinkExcited;
  if ("thinkCalm" in applied) applied.thinkExcited = CONFIG.thinkExcited;
  return applied;
}

export function resetTuning() {
  Object.assign(CONFIG, DEFAULT_TUNING);
  enforceTuningOrder();
  return tuningValues();
}
