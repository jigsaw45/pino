// Keep the narrator inside the world. Pino's mind separates what the world
// reports from what the model says, and validates the choice after thinking.
// We do the same for perception claims: a thought may not see a bird, a person,
// a train or a piece of music unless that thing is actually in the world, in a
// memory, in a reading, or in a visitor's offering. Rain is the constant
// weather of the Neon Rain district; the unmanned tram is the one rail machine.
import { thoughtFor } from "./brain.js";
import { seenProps } from "./perception.js";

const UNSEEN = [
  "bird",
  "birds",
  "cat",
  "cats",
  "dog",
  "dogs",
  "crow",
  "crows",
  "rabbit",
  "rabbits",
  "fox",
  "foxes",
  "butterfly",
  "butterflies",
  "bee",
  "bees",
  "insect",
  "insects",
  "horse",
  "horses",
  "cow",
  "cows",
  "sheep",
  "mouse",
  "mice",
  "fish",
  "person",
  "people",
  "child",
  "children",
  "man",
  "woman",
  "stranger",
  "crowd",
  "train",
  "trains",
  "car",
  "cars",
  "bus",
  "buses",
  "bicycle",
  "bicycles",
  "music",
  "radio",
  "television",
  "snow",
  "storm",
  "thunder",
  "lightning",
];

function allowedText(state, world) {
  const chunks = [];
  for (const prop of seenProps(state, world)) {
    chunks.push(prop.label || "", prop.fallback || "");
    chunks.push(...(prop.tags || []));
  }
  chunks.push(state.reading?.text || "");
  chunks.push(state.newsletter?.text || "");
  chunks.push(state.want?.text || "");
  for (const want of state.wants || []) {
    chunks.push(want.text || "", want.why || "");
  }
  for (const person of state.mailOffer?.people || []) {
    chunks.push(person.name || "", person.id || "");
  }
  for (const video of state.videoFeed?.videos || []) {
    chunks.push(video.title || "", video.channel || "");
  }
  for (const memory of state.memory || []) chunks.push(memory.text || "");
  return chunks.join(" ").toLowerCase();
}

const ALSO_ALLOWED_BY = {
  train: "tram",
  trains: "tram",
};

function unseenWords(text, allowed) {
  const line = String(text || "").toLowerCase();
  if (!line) return [];
  return UNSEEN.filter((word) => {
    const pattern = new RegExp(`\\b${word}\\b`, "i");
    if (!pattern.test(line)) return false;
    if (pattern.test(allowed)) return false;
    const alias = ALSO_ALLOWED_BY[word];
    if (alias && new RegExp(`\\b${alias}\\b`, "i").test(allowed)) return false;
    return true;
  });
}

export function groundDecision(decision, state, world) {
  if (!decision || typeof decision !== "object") return decision;
  const allowed = allowedText(state, world);
  const badThought = unseenWords(decision.thought, allowed);
  const badWonder = unseenWords(decision.wonder, allowed);
  if (!badThought.length && !badWonder.length) return decision;

  const grounded = { ...decision };
  if (badThought.length) {
    try {
      grounded.thought =
        thoughtFor(state, decision.action) ||
        "I only know what is actually in front of me.";
    } catch {
      grounded.thought = "I only know what is actually in front of me.";
    }
  }
  if (badWonder.length) grounded.wonder = "";
  grounded.grounded = {
    removed: [...new Set([...badThought, ...badWonder])],
  };
  return grounded;
}
