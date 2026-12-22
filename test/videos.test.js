import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { CONFIG } from "../src/config.js";
import { createState } from "../src/state.js";
import { validateWorld } from "../src/world-manifest.js";
import {
  normalizeVideoFeed,
  parseYouTubeResults,
  videoOffer,
  videoQuery,
} from "../src/videos.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const world = validateWorld(
  JSON.parse(readFileSync(join(root, "world", "world.json"), "utf8")),
);

function fresh(now = 1000000) {
  const state = createState(now);
  state.body.x = world.spawn.x;
  state.body.z = world.spawn.z;
  state.clockMinutes = 12 * 60;
  state.log = [];
  return state;
}

function seeCafe(state) {
  state.seen["internet-cafe-1"] = 1;
  state.knownTags = { ...(state.knownTags || {}), "internet-cafe": 1 };
}

const fixture = `
  "videoRenderer":{"videoId":"abcdefghijk","thumbnail":{"thumbnails":[]},
    "title":{"runs":[{"text":"Neon \\u0026 rain"}]},
    "ownerText":{"runs":[{"text":"Night Walks"}]},
    "lengthText":{"accessibility":{"accessibilityData":{"label":"3 minutes"}},"simpleText":"3:04"}}
  "videoRenderer":{"videoId":"abcdefghijk","title":{"runs":[{"text":"duplicate"}]}}
  "reelItemRenderer":{"videoId":"lmnopqrstuv","headline":{"simpleText":"A tiny cat"}}
  "videoRenderer":{"videoId":"short","title":{"runs":[{"text":"not an id"}]}}
`;

test("the YouTube parser keeps ids, titles, channels and durations", () => {
  const videos = parseYouTubeResults(fixture, 8);
  assert.equal(videos.length, 2);
  assert.equal(videos[0].id, "abcdefghijk");
  assert.equal(videos[0].title, "Neon & rain");
  assert.equal(videos[0].channel, "Night Walks");
  assert.equal(videos[0].duration, "3:04");
  assert.match(videos[0].url, /watch\?v=abcdefghijk$/);
  assert.equal(videos[1].id, "lmnopqrstuv");
  assert.equal(videos[1].title, "A tiny cat");
  assert.equal(parseYouTubeResults(fixture, 1).length, 1);
});

test("the feed query follows the open question and clamps to a few words", () => {
  const state = fresh();
  state.wonder = { text: "why do leaves change color?", at: 1000 };
  assert.equal(videoQuery(state), "why do leaves change color");

  state.wonder = null;
  const fallback = videoQuery(state);
  assert.ok(fallback.length > 3);
  assert.ok(!fallback.includes("?"));
});

test("doomscroll needs the cafe, a free screen and a daily slot", () => {
  const now = 1000000;
  const state = fresh(now);
  const unseen = videoOffer(state, world, now);
  assert.equal(unseen.ok, false);
  assert.match(unseen.reason, /internet cafe/);

  seeCafe(state);
  const ready = videoOffer(state, world, now);
  assert.equal(ready.ok, true);
  assert.deepEqual(ready.targets, ["feed"]);

  state.lastScrollAt = now;
  assert.equal(videoOffer(state, world, now).ok, false);

  state.lastScrollAt = 0;
  state.scrollDay = new Date(now).toISOString().slice(0, 10);
  state.scrollToday = CONFIG.video.maxPerDay;
  assert.equal(videoOffer(state, world, now).ok, false);

  state.scrollDay = "2000-01-01";
  const nextDay = videoOffer(state, world, now + 1);
  assert.equal(nextDay.ok, true);
  assert.equal(nextDay.remaining, CONFIG.video.maxPerDay);
});

test("a pending or active session is not offered again", () => {
  const now = 1000000;
  const state = fresh(now);
  seeCafe(state);
  state.pendingScroll = { at: now };
  assert.match(videoOffer(state, world, now).reason, /already watching/);

  state.pendingScroll = null;
  state.doomscrollUntil = now + 30000;
  assert.match(videoOffer(state, world, now).reason, /already watching/);

  assert.match(
    videoOffer(state, world, now, { busy: true }).reason,
    /still loading/,
  );
});

test("a saved feed drops bad ids and turns a stale loading state into an error", () => {
  const loading = normalizeVideoFeed({
    status: "loading",
    query: "rain",
    videos: [],
  });
  assert.equal(loading.status, "error");
  assert.match(loading.error, /stopped/);

  const feed = normalizeVideoFeed({
    status: "finished",
    query: "rain",
    videos: [
      {
        id: "abcdefghijk",
        title: "Rain on a window",
        channel: "Night Walks",
        duration: "10:00",
      },
      { id: "../../etc", title: "not a video" },
      { id: "lmnopqrstuv", title: "Rain again" },
    ],
  });
  assert.equal(feed.status, "finished");
  assert.equal(feed.videos.length, 2);
  assert.equal(feed.videos[0].id, "abcdefghijk");
  assert.equal(feed.videos[0].thumbnail, "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg");
});
