import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packGlb, packGlbBuffer, trianglesOf } from "../scripts/pack-glb.mjs";

function readGlbJson(buffer) {
  assert.equal(buffer.toString("utf8", 0, 4), "glTF");
  let offset = 12;
  let json = null;
  let binLength = 0;
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32LE(offset);
    const type = buffer.readUInt32LE(offset + 4);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString("utf8"));
    if (type === 0x004e4942) binLength = length;
    offset += 8 + length + ((4 - (length % 4)) % 4);
  }
  return { json, binLength, bytes: buffer.length };
}

// A tiny glTF with two buffers, an external texture, and a transmission
// material extension: exactly the shape the packer has to rebase and strip.
function twoBufferGltf(baseDir) {
  const positionsA = Buffer.alloc(36);
  const indicesA = Buffer.from([0, 0, 1, 0, 2, 0, 0, 0, 2, 0, 0, 0]); // uint16 0,1,2
  const positionsB = Buffer.alloc(36);
  const binA = Buffer.concat([positionsA, indicesA]);
  const binB = Buffer.alloc(36 + 6); // includes padding (no alignment maths needed)
  writeFileSync(join(baseDir, "a.bin"), binA);
  writeFileSync(join(baseDir, "b.bin"), binB);
  writeFileSync(join(baseDir, "tex.png"), Buffer.from("89504e470d0a1a0a", "hex"));
  return {
    asset: { version: "2.0" },
    extensionsUsed: ["KHR_materials_transmission", "KHR_materials_specular"],
    buffers: [
      { byteLength: binA.length, uri: "a.bin" },
      { byteLength: binB.length, uri: "b.bin" },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 12 },
      { buffer: 1, byteOffset: 0, byteLength: 36 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 0, 0] },
      { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
      { bufferView: 2, componentType: 5126, count: 3, type: "VEC3" },
    ],
    images: [{ uri: "tex.png" }],
    materials: [
      {
        name: "glass",
        extensions: {
          KHR_materials_transmission: { transmissionFactor: 0.6 },
          KHR_materials_specular: { specularFactor: 0.5 },
        },
      },
    ],
    meshes: [
      {
        primitives: [
          { attributes: { POSITION: 0 }, indices: 1, material: 0 },
          { attributes: { POSITION: 2 } },
        ],
      },
    ],
  };
}

test("packGlb merges buffers, rebases bufferViews, embeds images and strips extensions", () => {
  const dir = mkdtempSync(join(tmpdir(), "pino-pack-"));
  try {
    const doc = twoBufferGltf(dir);
    writeFileSync(join(dir, "scene.gltf"), JSON.stringify(doc));
    const out = join(dir, "scene.glb");
    const result = packGlb(join(dir, "scene.gltf"), out, {
      stripExtensions: ["KHR_materials_transmission", "KHR_materials_specular"],
    });
    const glb = readFileSync(out);
    const { json, binLength } = readGlbJson(glb);

    assert.equal(result.bytes, glb.length);
    assert.equal(json.buffers.length, 1);
    assert.equal(json.buffers[0].uri, undefined);
    assert.ok(json.buffers[0].byteLength <= binLength);
    assert.ok(binLength % 4 === 0);

    // Buffer 0 started at 0; buffer 1 started at pad4(binA.length).
    const baseB = 36 + 12; // 48, already 4-byte aligned
    assert.equal(json.bufferViews[0].byteOffset, 0);
    assert.equal(json.bufferViews[1].byteOffset, 36);
    assert.equal(json.bufferViews[2].buffer, 0);
    assert.equal(json.bufferViews[2].byteOffset, baseB);
    assert.equal(json.bufferViews[2].byteLength, 36);

    // Image is embedded as a new bufferView, original bytes intact.
    const image = json.images[0];
    assert.equal(image.uri, undefined);
    assert.equal(image.mimeType, "image/png");
    const view = json.bufferViews[image.bufferView];
    assert.equal(view.buffer, 0);
    assert.equal(view.byteLength, 8);
    assert.ok(view.byteOffset >= baseB + 36);

    // Extensions are gone from the document and the material.
    assert.equal(json.extensionsUsed, undefined);
    assert.equal(json.materials[0].extensions, undefined);
    assert.equal(trianglesOf(json), 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("packGlbBuffer handles a data-URI buffer without touching the original doc", () => {
  const raw = Buffer.from(new Uint8Array(24));
  const doc = {
    asset: { version: "2.0" },
    buffers: [{ byteLength: raw.length, uri: `data:application/octet-stream;base64,${raw.toString("base64")}` }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 24 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 2, type: "VEC3" }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  };
  const { glb, json } = packGlbBuffer(doc, () => {
    throw new Error("no external reads expected");
  });
  const parsed = readGlbJson(glb);
  assert.equal(parsed.json.buffers.length, 1);
  assert.equal(parsed.json.buffers[0].uri, undefined);
  assert.equal(doc.buffers[0].uri.startsWith("data:"), true, "input doc must not be mutated");
  assert.equal(json.images, undefined);
  assert.equal(parsed.binLength, 24);
  assert.equal(trianglesOf(parsed.json), 0);
});

test("packGlb rejects missing external files instead of writing a broken GLB", () => {
  const dir = mkdtempSync(join(tmpdir(), "pino-pack-"));
  try {
    const doc = twoBufferGltf(dir);
    writeFileSync(join(dir, "scene.gltf"), JSON.stringify(doc));
    rmSync(join(dir, "b.bin"));
    assert.throws(() => packGlb(join(dir, "scene.gltf"), join(dir, "scene.glb")), /ENOENT/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
