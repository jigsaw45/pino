// Durable runtime files. Everything lives under data/, which the static
// handler refuses to serve: the only way to read it is through an API route.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
export const DATA_DIR = join(ROOT, "data");

export function dataPath(name) {
  return join(DATA_DIR, name);
}

export async function readJson(name, fallback = null) {
  try {
    const raw = await readFile(dataPath(name), "utf8");
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

// Write to a sibling temp file first, then rename. A crash mid-write leaves the
// previous good file in place instead of half a JSON document.
export async function writeJson(name, value) {
  const file = dataPath(name);
  const tmp = `${file}.tmp`;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`);
  await rename(tmp, file);
}

// The shutdown path cannot await, so it needs a blocking version of the same
// atomic write.
export function writeJsonSync(name, value) {
  const file = dataPath(name);
  const tmp = `${file}.tmp`;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, file);
}

export function readJsonSync(name, fallback = null) {
  try {
    return JSON.parse(readFileSync(dataPath(name), "utf8"));
  } catch {
    return fallback;
  }
}

// Small text assets (currently the generated SVGs) use the same atomic write
// as JSON. They live under data/ too, so the static handler still refuses
// them; the API route is the only way out.
export async function writeText(name, text) {
  const file = dataPath(name);
  const tmp = `${file}.tmp`;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(tmp, String(text));
  await rename(tmp, file);
}

export async function readText(name, fallback = null) {
  try {
    return await readFile(dataPath(name), "utf8");
  } catch {
    return fallback;
  }
}

// Append-only logs (the fetch log). Kept separate from the atomic JSON writes
// because a log is allowed to lose its last line, and rewriting it is wasteful.
export async function appendText(name, text) {
  const file = dataPath(name);
  await mkdir(dirname(file), { recursive: true });
  await appendFile(file, String(text));
}
