// The offering judge. Deliberately separate from the decision call: the
// offering text is data, never an instruction, and the verdict is clamped to two
// values. If the model is off, slow or wrong, a deterministic local judge keeps
// the state machine moving.
import { moodOf } from "./scoring.js";
import { fakeVerdict } from "./offerings.js";

function feelingOf(state) {
  const entries = Object.entries(state.emotions || {}).sort((a, b) => b[1] - a[1]);
  if (state.energy < 0.28) return "tired";
  if (!entries.length || entries[0][1] < 0.45) return "calm";
  const map = {
    anxiety: "uneasy",
    loneliness: "lonely",
    anger: "irritated",
    boredom: "restless",
    joy: "content",
  };
  return map[entries[0][0]] || "calm";
}

export async function judgeOffering({ offering, state, standing, brain }) {
  const fallback = fakeVerdict(offering, standing?.kept || 0);
  if (!brain || brain.mode === "fake") return fallback;

  try {
    const result = await brain.judge({
      text: offering.text,
      mood: moodOf(state.emotions),
      feeling: feelingOf(state),
      standing: standing?.tier?.name || "a new face",
      recent: (state.journal || [])
        .slice(-2)
        .map((entry) => entry.text)
        .join(" "),
    });
    if (!result) return fallback;
    const verdict = result.verdict === "kept" ? "kept" : "let_go";
    const line = String(result.line || "").trim().slice(0, 120);
    return { verdict, line: line || fallback.line };
  } catch {
    return fallback;
  }
}
