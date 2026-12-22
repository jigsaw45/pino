// Pack a .gltf + its external buffers/images into one .glb.
//
//   node scripts/pack-glb.mjs <file.gltf> --out <file.glb>
//     [--strip-extension KHR_materials_transmission,...]
//
// No npm dependencies: Node stdlib only. Screenshots and tri/bounds checks stay
// in scripts/inspect-glb.mjs; this script only repackages bytes and never
// changes geometry. Re-run the inspector on the output.
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

function pad4(length) {
  return (4 - (length % 4)) % 4;
}

function mimeForPath(path) {
  const ext = extname(path).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".ktx2") return "image/ktx2";
  return "application/octet-stream";
}

function decodeDataUri(uri) {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(uri);
  if (!match) throw new Error("bad data URI");
  const mimeType = match[1] || "application/octet-stream";
  const data = match[2]
    ? Buffer.from(match[3], "base64")
    : Buffer.from(decodeURIComponent(match[3]), "utf8");
  return { mimeType, data };
}

function readUri(uri, baseDir) {
  if (uri.startsWith("data:")) return decodeDataUri(uri);
  const path = resolve(baseDir, uri);
  return { mimeType: mimeForPath(path), data: readFileSync(path) };
}

function stripExtension(doc, names) {
  const drop = new Set(names);
  if (!drop.size) return;
  doc.extensionsUsed = (doc.extensionsUsed || []).filter((name) => !drop.has(name));
  if (Array.isArray(doc.extensionsRequired)) {
    doc.extensionsRequired = doc.extensionsRequired.filter((name) => !drop.has(name));
    if (!doc.extensionsRequired.length) delete doc.extensionsRequired;
  }
  if (!doc.extensionsUsed.length) delete doc.extensionsUsed;
  for (const material of doc.materials || []) {
    if (!material.extensions) continue;
    for (const name of drop) delete material.extensions[name];
    if (!Object.keys(material.extensions).length) delete material.extensions;
  }
}

/**
 * Pack a parsed glTF document into a GLB buffer.
 * @param {object} inputDoc parsed glTF JSON (not mutated)
 * @param {(uri: string) => { mimeType: string, data: Buffer }} inputReadUri
 * @param {{ stripExtensions?: string[] }} [options]
 * @returns {{ glb: Buffer, json: object }}
 */
export function packGlbBuffer(inputDoc, inputReadUri, options = {}) {
  const doc = structuredClone(inputDoc);
  const chunks = [];
  let offset = 0;
  const read = (uri) => (uri.startsWith("data:") ? decodeDataUri(uri) : inputReadUri(uri));

  const push = (data) => {
    const start = offset;
    chunks.push(data);
    const padding = pad4(data.length);
    if (padding) chunks.push(Buffer.alloc(padding));
    offset += data.length + padding;
    return start;
  };

  // Merge every buffer into one binary chunk and remember where each began.
  const bases = [];
  for (const buffer of doc.buffers || []) {
    if (buffer.uri) {
      const { data } = read(buffer.uri);
      bases.push(push(data));
    } else {
      bases.push(offset);
    }
  }
  for (const view of doc.bufferViews || []) {
    const base = bases[view.buffer ?? 0] ?? 0;
    if (view.buffer !== 0) view.buffer = 0;
    view.byteOffset = (view.byteOffset || 0) + base;
  }
  if (doc.buffers?.length) doc.buffers = [{ byteLength: 0 }];

  // Embed external images as bufferViews appended to the same chunk.
  for (const image of doc.images || []) {
    if (image.uri && !image.bufferView) {
      const { mimeType, data } = read(image.uri);
      const view = doc.bufferViews?.length ?? 0;
      doc.bufferViews = doc.bufferViews || [];
      doc.bufferViews.push({ buffer: 0, byteOffset: push(data), byteLength: data.length });
      delete image.uri;
      image.bufferView = view;
      image.mimeType = image.mimeType || mimeType;
    }
  }

  if (options.stripExtensions?.length) stripExtension(doc, options.stripExtensions);
  if (doc.bufferViews?.length && !doc.buffers?.length) doc.buffers = [{ byteLength: 0 }];

  const binary = Buffer.concat(chunks);
  if (doc.buffers?.length) doc.buffers[0].byteLength = binary.length;
  const bin = binary.length ? binary : null;

  const jsonText = JSON.stringify(doc);
  let jsonBytes = Buffer.from(jsonText, "utf8");
  const jsonPad = pad4(jsonBytes.length);
  if (jsonPad) jsonBytes = Buffer.concat([jsonBytes, Buffer.alloc(jsonPad, 0x20)]);

  const parts = [];
  let total = 12;
  parts.push(Buffer.alloc(12));
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBytes.length, 0);
  jsonHeader.writeUInt32LE(CHUNK_JSON, 4);
  parts.push(jsonHeader, jsonBytes);
  total += 8 + jsonBytes.length;

  if (bin) {
    const binHeader = Buffer.alloc(8);
    binHeader.writeUInt32LE(bin.length, 0);
    binHeader.writeUInt32LE(CHUNK_BIN, 4);
    parts.push(binHeader, bin);
    total += 8 + bin.length;
  }
  parts[0].writeUInt32LE(MAGIC, 0);
  parts[0].writeUInt32LE(2, 4);
  parts[0].writeUInt32LE(total, 8);
  return { glb: Buffer.concat(parts), json: doc };
}

export function packGlb(gltfPath, outPath, options = {}) {
  const absolute = resolve(gltfPath);
  const baseDir = dirname(absolute);
  const doc = JSON.parse(readFileSync(absolute, "utf8"));
  const { glb, json } = packGlbBuffer(
    doc,
    (uri) => readUri(uri, baseDir),
    options,
  );
  writeFileSync(outPath, glb);
  return { bytes: glb.length, json, outPath };
}

export function trianglesOf(doc) {
  let triangles = 0;
  for (const mesh of doc.meshes || []) {
    for (const prim of mesh.primitives || []) {
      const count =
        prim.indices != null
          ? doc.accessors?.[prim.indices]?.count || 0
          : doc.accessors?.[prim.attributes?.POSITION]?.count || 0;
      triangles += Math.floor(count / 3);
    }
  }
  return triangles;
}

function parseArgs(argv) {
  const args = { input: null, out: null, stripExtensions: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i];
    if (value === "--out") {
      args.out = argv[++i];
    } else if (value === "--strip-extension") {
      args.stripExtensions.push(...String(argv[++i] || "").split(",").filter(Boolean));
    } else if (!args.input) {
      args.input = value;
    } else {
      throw new Error(`unexpected argument: ${value}`);
    }
  }
  if (!args.input || !args.out) throw new Error("usage: pack-glb.mjs <in.gltf> --out <out.glb>");
  return args;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const result = packGlb(args.input, args.out, { stripExtensions: args.stripExtensions });
    const json = result.json;
    const images = (json.images || []).length;
    const materials = (json.materials || []).length;
    console.log(
      `${basename(args.out)}: ${result.bytes} bytes, ${trianglesOf(json)} tris, ` +
        `${(json.meshes || []).length} meshes, ${materials} materials, ${images} images` +
        (args.stripExtensions.length ? `, stripped: ${args.stripExtensions.join(", ")}` : ""),
    );
  } catch (error) {
    console.error(`pack-glb: ${error.message}`);
    process.exit(1);
  }
}
