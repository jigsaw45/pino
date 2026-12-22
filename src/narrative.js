// A narrator's summary of the creature, not the creature's own voice. The
// headings and rhythm are deliberately close to pinos.world: right now, why he
// is there, where things stand, what he means to do, what changed lately.
//
// This is built from state that already exists. It never invents an event and
// it does not need a model call, so the summary stays live even when the brain
// is thinking about something else.
import { moodOf } from "./scoring.js";

const PLACES = {
  window: "the window",
  tree: "the tree",
  rock: "the rock",
  fence: "the fence",
  bench: "the bench",
  puddle: "the puddle",
  path: "the path",
  sky: "the sky",
  "berry-bush": "the berry bush",
  berry: "a berry",
  here: "here",
  ground: "the ground",
  somewhere: "somewhere new",
  around: "the district",
  "post-office": "the post office",
  "internet-cafe": "the internet cafe",
};

const ACTIVITY = {
  walk: "walking",
  explore: "exploring",
  look: "looking around",
  reach: "reaching for something",
  wait: "waiting",
  think: "thinking",
  listen: "listening",
  rest: "resting",
  sleep: "sleeping",
  stretch: "stretching",
  dance: "dancing",
  call_out: "calling out",
  forage: "foraging",
  eat: "eating",
  drink: "drinking",
  order_food: "ordering food",
  write: "writing something down",
  inspect: "inspecting",
  create: "making something",
  sell: "selling something",
  buy: "buying something",
  send_email: "writing a letter",
  doomscroll: "doomscrolling",
};

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function list(items) {
  if (items.length <= 1) return items[0] || "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`;
}

function lowerFirst(value) {
  const line = clean(value);
  return line ? line[0].toLowerCase() + line.slice(1) : line;
}

function withPeriod(value) {
  const line = clean(value);
  if (!line) return "";
  return /[.!?]$/.test(line) ? line : `${line}.`;
}

function capitalizeSentences(value) {
  return value.replace(/(^|[.!?]\s+)([a-z])/g, (match, start, letter) => {
    return `${start}${letter.toUpperCase()}`;
  });
}

// Journal lines are written by the creature in first person. The summary is a
// narrator, so turn the pronouns around rather than quoting it as dialogue.
export function thirdPerson(value) {
  const line = clean(value)
    .replace(/\bI['’]m\b/gi, "he is")
    .replace(/\bI['’]ve\b/gi, "he has")
    .replace(/\bI['’]d\b/gi, "he would")
    .replace(/\bI['’]ll\b/gi, "he will")
    .replace(/\bI am\b/gi, "he is")
    .replace(/\bI have\b/gi, "he has")
    .replace(/\bI do not\b/gi, "he does not")
    .replace(/\bI don['’]t\b/gi, "he doesn't")
    .replace(/\bI wonder\b/gi, "he wonders")
    .replace(/\bI feel\b/gi, "he feels")
    .replace(/\bI think\b/gi, "he thinks")
    .replace(/\bI want\b/gi, "he wants")
    .replace(/\bI keep\b/gi, "he keeps")
    .replace(/\bI see\b/gi, "he sees")
    .replace(/\bI know\b/gi, "he knows")
    .replace(/\bI find\b/gi, "he finds")
    .replace(/\bI seem\b/gi, "he seems")
    .replace(/\bI look\b/gi, "he looks")
    .replace(/\bI need\b/gi, "he needs")
    .replace(/\bI like\b/gi, "he likes")
    .replace(/\bI love\b/gi, "he loves")
    .replace(/\bI miss\b/gi, "he misses")
    .replace(/\bI hope\b/gi, "he hopes")
    .replace(/\bI wish\b/gi, "he wishes")
    .replace(/\bI\b/g, "he")
    .replace(/\bmy\b/gi, "his")
    .replace(/\bmine\b/gi, "his")
    .replace(/\bme\b/gi, "him")
    .replace(/\bmyself\b/gi, "himself")
    .replace(/\bwondering ([A-Z])/g, (match, letter) => {
      return `wondering ${letter.toLowerCase()}`;
    });
  return capitalizeSentences(line);
}

export function agoLabel(ms) {
  const minutes = Math.max(0, Math.round(Number(ms) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function placeOf(target) {
  return PLACES[target] || (target ? `the ${target}` : "");
}

function rightNow(state) {
  const current = state.current;
  if (!current) return "Wamdarius is just waking up.";
  if (current.wasted) return "Wamdarius is stuck for a moment, trying again.";
  if (current.action === "look_up") {
    const topic = clean(current.target) || "something";
    return state.phase === "moving"
      ? `Wamdarius is heading to the internet cafe to read about ${topic}.`
      : `Wamdarius is reading about ${topic} at the internet cafe.`;
  }
  if (current.action === "walk") {
    return "Wamdarius is walking somewhere new.";
  }
  if (current.action === "explore") {
    return "Wamdarius is exploring, following a direction rather than a place.";
  }
  if (current.action === "inspect") {
    return "Wamdarius is looking at something a visitor left.";
  }
  if (current.action === "send_email") {
    const to = clean(current.mailTo) || "someone who asked";
    return state.phase === "moving"
      ? `Wamdarius is heading to the post office to write to ${to}.`
      : `Wamdarius is writing a letter to ${to} at the post office.`;
  }
  if (current.action === "doomscroll") {
    if (state.videoFeed?.status === "loading") {
      return "Wamdarius is waiting for a feed to load at the internet cafe.";
    }
    const about = clean(state.videoFeed?.query);
    if ((Number(state.doomscrollUntil) || 0) > Date.now()) {
      return `Wamdarius is doomscrolling at the internet cafe${
        about ? `, lost in ${about}` : ""
      }.`;
    }
    return "Wamdarius is sitting at the internet cafe, looking up from the screen.";
  }
  if (current.action === "look") {
    return current.target && current.target !== "around"
      ? `Wamdarius is looking at ${placeOf(current.target)}.`
      : "Wamdarius is looking around the district.";
  }
  if (current.action === "call_out") {
    return "Wamdarius is calling out across the district.";
  }
  if (current.action === "reach") {
    return current.target && current.target !== "around"
      ? `Wamdarius is reaching toward ${placeOf(current.target)}.`
      : "Wamdarius is reaching for something nearby.";
  }
  const activity = ACTIVITY[current.action] || clean(current.action).replaceAll("_", " ");
  const place = placeOf(current.target);
  const needsPlace = ["forage", "drink", "rest", "sleep", "order_food"].includes(
    current.action,
  ) && place;
  return `Wamdarius is ${activity}${needsPlace ? ` at ${place}` : ""}.`;
}

function whyThere(state) {
  const raw = clean(state.current?.thought);
  if (raw) {
    const third = thirdPerson(raw);
    if (/\b(he|his|him)\b/i.test(third)) return withPeriod(third);
    const question = /^(why|what|how|when|where|who|which|do|does|did|is|are|can|could|should|would)\b/i.test(
      raw,
    );
    return `${question ? "He is wondering" : "He is thinking"}: “${raw}”`;
  }

  const needs = state.needs || {};
  const emotions = state.emotions || {};
  if ((needs.hunger || 0) > 0.62) {
    return "He is hungry, and the day has narrowed to finding something to eat.";
  }
  if ((needs.rest || 0) > 0.72) {
    return "He is tired enough that resting is the only thing that makes sense.";
  }
  if ((emotions.boredom || 0) > 0.62) {
    return "He is bored, and the district has not shown him anything new for a while.";
  }
  if ((emotions.anxiety || 0) > 0.58) {
    return "He is uneasy, and moving is how he settles himself.";
  }
  if ((emotions.loneliness || 0) > 0.55) {
    return "He is lonely, and he is hoping someone or something will come by.";
  }
  if ((needs.curiosity || 0) > 0.55) {
    return "He is curious, and he is following the first thing that interests him.";
  }
  return "There is no large reason. It was simply the next thing to do.";
}

function whereStand(state, world) {
  const seen = Object.keys(state.seen || {}).length;
  const total = world?.props?.length || 0;
  const mood = moodOf(state.emotions || {});
  const energy = Number(state.energy) || 0;
  const bits = [];

  if (total) {
    bits.push(
      seen >= total
        ? `He has noticed all ${total} things in the district.`
        : `He has noticed ${seen} of the ${total} things in the district.`,
    );
  }
  bits.push(
    `His mood is ${mood.toFixed(2)} and his energy is ${energy.toFixed(2)}.`,
  );

  const needs = state.needs || {};
  const urgent = [];
  if ((needs.hunger || 0) > 0.6) urgent.push("hungry");
  if ((needs.rest || 0) > 0.6) urgent.push("tired");
  if ((needs.curiosity || 0) > 0.6) urgent.push("curious");
  if (urgent.length) bits.push(`He is ${list(urgent)}.`);

  const berries = Number(state.inventory?.berry) || 0;
  if (berries > 0) {
    bits.push(`He is carrying ${berries} berr${berries === 1 ? "y" : "ies"}.`);
  }
  return bits.join(" ");
}

function meansToDo(state, why = "") {
  const bits = [];
  const wants = Array.isArray(state.wants)
    ? state.wants
    : state.want
      ? [state.want]
      : [];
  const want = wants[0];
  if (want?.text) {
    const text = thirdPerson(String(want.text).replace(/^I want /i, ""));
    bits.push(`He wants ${withPeriod(lowerFirst(text))}`);
  }
  const wonder = clean(state.wonder?.text);
  if (wonder && !clean(why).toLowerCase().includes(wonder.toLowerCase().slice(0, 40))) {
    bits.push(`He is still wondering: “${wonder}”`);
  }
  if (!bits.length) {
    bits.push(
      wonder
        ? "He means to keep following that thought."
        : "He has no plan beyond whatever catches his attention next.",
    );
  }
  return bits.join(" ");
}

function changedLately(state, journal, now) {
  const bits = [];
  const latest = journal?.entries?.at(-1);
  if (latest?.text) {
    const ago = agoLabel(now - Number(latest.at || now));
    bits.push(
      `The last stretch, ${ago}: ${lowerFirst(thirdPerson(latest.text))}`,
    );
  }

  const reading = state.reading;
  if (reading?.topic && now - Number(reading.at || 0) < 60 * 60 * 1000) {
    bits.push(
      `He read about ${clean(reading.topic)} ${agoLabel(now - Number(reading.at || now))}.`,
    );
  }

  if (!latest) {
    const recent = (state.log || [])
      .filter((entry) => !entry.wasted && entry.action)
      .slice(-3)
      .map((entry) => ACTIVITY[entry.action] || clean(entry.action));
    if (recent.length) {
      bits.push(`Lately he has been ${list(recent)}.`);
    }
  }

  return bits.length ? bits.join(" ") : "Not much has changed yet.";
}

export function buildNarrative({ state, world, journal, now = Date.now() }) {
  const why = whyThere(state);
  return {
    at: now,
    rightNow: rightNow(state),
    whyThere: why,
    whereStand: whereStand(state, world),
    meansToDo: meansToDo(state, why),
    changedLately: changedLately(state, journal, now),
  };
}
