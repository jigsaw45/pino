import { CONFIG } from "./config.js";

// Asks the local Node server for a short piece of reading material. The
// server does the fetching so the browser never hits another origin.
export async function fetchLookup(topic, { signal } = {}) {
  const url = `${CONFIG.lookup.endpoint}?topic=${encodeURIComponent(
    topic,
  )}&max=${CONFIG.lookup.maxWords}`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`lookup failed (${res.status})`);
  const data = await res.json();
  if (!data || typeof data.text !== "string") {
    throw new Error("bad lookup response");
  }
  return data;
}
