// Doomscrolling. The cafe has screens, so the body walks there, the server asks
// YouTube for a short feed, and the feed becomes state the viewer can actually
// play. The creature does not execute page text or choose arbitrary URLs: it
// gets a title, an id, and a place to sit.
//
// TikTok's search page is not usable without its own app API, so the live source
// is YouTube. The feed is deliberately small and the session is finite; the
// habit is made by the cooldown, the daily cap and the repetition model, not by
// an infinite scroll.
import { CONFIG, pick } from "./config.js";
import { fetchText, stripHtml } from "./fetch-page.js";
import { nearestSeenProp } from "./perception.js";

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const YT_LIMIT_BYTES = 4_500_000;

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function cleanText(value, max = 160) {
  return String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function dayKey(now) {
  return new Date(now).toISOString().slice(0, 10);
}

function decodeJsonString(value) {
  try {
    return JSON.parse(`"${value}"`);
  } catch {
    return String(value ?? "")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }
}

function titleOf(value) {
  return cleanText(stripHtml(decodeJsonString(value)), 160);
}

// The question in his head is the best feed seed; a reading or the last place
// he was is second. With none of those, pick something a bored walker would tap.
export function videoQuery(state) {
  const candidates = [
    state?.wonder?.text,
    state?.reading?.topic,
    state?.log?.at?.(-1)?.target,
  ]
    .map((value) => cleanText(value, 120))
    .filter(
      (value) =>
        value &&
        ![
          "feed",
          "somewhere",
          "around",
          "here",
          "ground",
          "internet-cafe",
          "post-office",
          "berry-bush",
          "puddle",
          "bench",
        ].includes(value.toLowerCase()),
    );
  const raw = candidates[0] || pick(CONFIG.video.topics);
  const words = raw
    .replace(/[?!.,;:()[\]{}"“”‘’]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .slice(0, CONFIG.video.queryWords);
  return words.length ? words.join(" ") : pick(CONFIG.video.topics);
}

export function rollVideoDay(state, now = Date.now()) {
  const day = dayKey(now);
  if (state.scrollDay !== day) {
    state.scrollDay = day;
    state.scrollToday = 0;
  }
}

export function videoOffer(state, world, now = Date.now(), { busy = false } = {}) {
  rollVideoDay(state, now);
  const cafe = nearestSeenProp(state, world, "internet-cafe");
  const scrolling =
    Boolean(state.pendingScroll) ||
    (Number(state.doomscrollUntil) || 0) > now;
  const remaining = Math.max(
    0,
    CONFIG.video.maxPerDay - (Number(state.scrollToday) || 0),
  );
  const wait = state.lastScrollAt
    ? Math.max(0, state.lastScrollAt + CONFIG.video.cooldownMs - now)
    : 0;
  let reason = "";
  if (busy) reason = "the screen is still loading";
  else if (scrolling) reason = "you are already watching something";
  else if (!cafe) reason = "no internet cafe in sight";
  else if (remaining <= 0) reason = "you have scrolled enough today";
  else if (wait > 0) reason = "you just put the screen down";
  return {
    ok: reason === "",
    reason,
    targets: ["feed"],
    remaining,
    sessionsToday: Number(state.scrollToday) || 0,
    cooldownUntil: state.lastScrollAt
      ? state.lastScrollAt + CONFIG.video.cooldownMs
      : 0,
  };
}

// A tiny, deliberately forgiving parser for the two renderer shapes YouTube
// puts in its initial results page. It only extracts public ids and titles; the
// payload is never executed and every field is clipped before it reaches state.
export function parseYouTubeResults(html, limit = CONFIG.video.maxResults) {
  const source = String(html || "");
  const videos = [];
  const seen = new Set();
  const patterns = [
    /"videoRenderer":\{"videoId":"([A-Za-z0-9_-]{11})"[\s\S]{0,3000}?"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"\}\]/g,
    /"reelItemRenderer":\{"videoId":"([A-Za-z0-9_-]{11})"[\s\S]{0,1600}?"headline":\{"simpleText":"((?:[^"\\]|\\.)*)"\}/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const id = match[1];
      if (!YT_ID.test(id) || seen.has(id)) continue;
      const title = titleOf(match[2]);
      if (title.length < 2) continue;
      const block = source.slice(match.index, match.index + 3600);
      const channelMatch = block.match(
        /"ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/,
      );
      const durationMatch = block.match(
        /"lengthText":\{[\s\S]{0,240}?"simpleText":"([^"]+)"/,
      );
      seen.add(id);
      videos.push({
        id,
        title,
        channel: channelMatch ? titleOf(channelMatch[1]) : "",
        duration: durationMatch ? cleanText(durationMatch[1], 20) : "",
        thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${id}`,
      });
      if (videos.length >= Math.max(1, Math.min(24, limit))) return videos;
    }
  }
  return videos;
}

export async function searchVideos(query, limit = CONFIG.video.maxResults) {
  const clean = cleanText(query, 120) || pick(CONFIG.video.topics);
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    clean,
  )}`;
  try {
    const html = await fetchText(url, {
      maxBytes: YT_LIMIT_BYTES,
      allowAnyPublicHost: true,
    });
    const videos = parseYouTubeResults(html, limit);
    return {
      source: "youtube",
      query: clean,
      videos,
      error: videos.length ? "" : "the feed came back empty",
    };
  } catch (error) {
    return {
      source: "youtube",
      query: clean,
      videos: [],
      error: String(error?.message || error).slice(0, 200),
    };
  }
}

export function normalizeVideoFeed(raw) {
  if (!raw || typeof raw !== "object") return null;
  const videos = [];
  for (const item of Array.isArray(raw.videos) ? raw.videos : []) {
    const id = cleanText(item?.id, 20);
    if (!YT_ID.test(id)) continue;
    if (videos.some((video) => video.id === id)) continue;
    videos.push({
      id,
      title: cleanText(item?.title, 160) || "a video",
      channel: cleanText(item?.channel, 80),
      duration: cleanText(item?.duration, 20),
      thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${id}`,
    });
    if (videos.length >= 12) break;
  }
  let status = ["loading", "ready", "empty", "error", "finished"].includes(
    raw.status,
  )
    ? raw.status
    : "empty";
  let error = cleanText(raw.error, 200);
  if (status === "loading") {
    status = "error";
    error = error || "the process stopped while the feed was loading";
  }
  if (!videos.length && (status === "ready" || status === "finished")) {
    status = "empty";
  }
  return {
    source: "youtube",
    query: cleanText(raw.query, 120) || "videos",
    status,
    error,
    videos,
    at: finite(raw.at, 0),
    startedAt: finite(raw.startedAt, 0),
    until: finite(raw.until, 0),
    endedAt: finite(raw.endedAt, 0),
  };
}

export function videoDayKey(now = Date.now()) {
  return dayKey(now);
}
