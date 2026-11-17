// One real hour is one in-world day. The clock lives on the server and is
// shared with the viewer so both agree on the label.
import { CONFIG } from "./config.js";

export function advanceClock(minutes, dt) {
  const step = (1440 / CONFIG.world.realSecondsPerDay) * dt;
  return (((Number(minutes) || 0) + step) % 1440 + 1440) % 1440;
}

export function formatClock(minutes) {
  const total = Math.floor((((Number(minutes) || 0) % 1440) + 1440) % 1440);
  const h24 = Math.floor(total / 60);
  const m = total % 60;
  const h = h24 % 12 || 12;
  return `${h}:${String(m).padStart(2, "0")}${h24 < 12 ? "am" : "pm"}`;
}

export function dayPart(minutes) {
  const total = (((Number(minutes) || 0) % 1440) + 1440) % 1440;
  if (total < 300) return "night";
  if (total < 420) return "morning";
  if (total < 720) return "late morning";
  if (total < 1020) return "afternoon";
  if (total < 1140) return "evening";
  return "night";
}
