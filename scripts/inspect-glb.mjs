// Minimal GLB inspector. Helps choose scale, origin and placement before a
// model is written into world.json. No dependencies.
import { readFileSync } from "node:fs";

function readGlb(path) {
  const buffer = readFileSync(path);
  if (buffer.toString("utf8", 0, 4) !== "glTF") throw new Error("not a GLB");
  const version = buffer.readUInt32LE(4);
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
  return { json, version, binLength, bytes: buffer.length };
}

function mat4Identity() {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function multiply(a, b) {
  const out = new Array(16).fill(0);
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      for (let k = 0; k < 4; k += 1) {
        out[col * 4 + row] += b[k * 4 + row] * a[col * 4 + k];
      }
    }
  }
  return out;
}

function fromTrs(node) {
  const [tx, ty, tz] = node.translation || [0, 0, 0];
  const [qx, qy, qz, qw] = node.quaternion || [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale || [1, 1, 1];
  const x2 = qx + qx;
  const y2 = qy + qy;
  const z2 = qz + qz;
  const xx = qx * x2;
  const xy = qx * y2;
  const xz = qx * z2;
  const yy = qy * y2;
  const yz = qy * z2;
  const zz = qz * z2;
  const wx = qw * x2;
  const wy = qw * y2;
  const wz = qw * z2;
  return [
    (1 - (yy + zz)) * sx,
    (xy + wz) * sx,
    (xz - wy) * sx,
    0,
    (xy - wz) * sy,
    (1 - (xx + zz)) * sy,
    (yz + wx) * sy,
    0,
    (xz + wy) * sz,
    (yz - wx) * sz,
    (1 - (xx + yy)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}

function nodeMatrix(node) {
  if (node.matrix) return node.matrix;
  return fromTrs(node);
}

function transformPoint(m, p) {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

function primBounds(json, prim) {
  const accessor = json.accessors?.[prim.attributes?.POSITION];
  if (!accessor?.min || !accessor?.max) return null;
  const [x0, y0, z0] = accessor.min;
  const [x1, y1, z1] = accessor.max;
  return {
    min: [x0, y0, z0],
    max: [x1, y1, z1],
    corners: [
      [x0, y0, z0], [x1, y0, z0], [x0, y1, z0], [x1, y1, z0],
      [x0, y0, z1], [x1, y0, z1], [x0, y1, z1], [x1, y1, z1],
    ],
  };
}

function inspect(path) {
  const { json, version, bytes, binLength } = readGlb(path);
  const meshes = json.meshes || [];
  const nodes = json.nodes || [];
  const accessors = json.accessors || [];
  const scenes = json.scenes || [];
  const rootNodes = scenes.flatMap((scene) => scene.nodes || []);
  const world = {
    min: [Infinity, Infinity, Infinity],
    max: [-Infinity, -Infinity, -Infinity],
  };
  let triangles = 0;
  let meshNodes = 0;
  const names = [];

  function addBounds(bounds, matrix) {
    for (const corner of bounds.corners) {
      const p = transformPoint(matrix, corner);
      for (let i = 0; i < 3; i += 1) {
        world.min[i] = Math.min(world.min[i], p[i]);
        world.max[i] = Math.max(world.max[i], p[i]);
      }
    }
  }

  function walk(index, parent) {
    const node = nodes[index];
    if (!node) return;
    const matrix = multiply(nodeMatrix(node), parent);
    if (node.name) names.push(node.name);
    if (node.mesh != null) {
      meshNodes += 1;
      const mesh = meshes[node.mesh];
      for (const prim of mesh.primitives || []) {
        const bounds = primBounds(json, prim);
        if (bounds) addBounds(bounds, matrix);
        const count = prim.indices != null
          ? accessors[prim.indices]?.count || 0
          : accessors[prim.attributes?.POSITION]?.count || 0;
        triangles += Math.floor(count / 3);
      }
    }
    for (const child of node.children || []) walk(child, matrix);
  }

  for (const root of rootNodes) walk(root, mat4Identity());

  const animations = (json.animations || []).map((animation) => {
    let duration = 0;
    for (const sampler of animation.samplers || []) {
      const accessor = accessors[sampler.input];
      if (accessor?.max?.[0]) duration = Math.max(duration, accessor.max[0]);
    }
    return { name: animation.name || "", duration: Number(duration.toFixed(3)) };
  });

  const images = (json.images || []).map((image) => ({
    name: image.name || "",
    mime: image.mimeType || "",
    uri: image.uri ? "external" : "embedded",
    bytes: image.uri ? 0 : (json.bufferViews?.[image.bufferView]?.byteLength || 0),
  }));

  return {
    file: path,
    version,
    bytes,
    binLength,
    scenes: scenes.length,
    rootNodes,
    meshNodes,
    nodeNames: names.slice(0, 40),
    meshes: meshes.length,
    materials: (json.materials || []).map((m) => m.name || ""),
    images,
    animations,
    triangles,
    bounds: {
      min: world.min.map((n) => Number(n.toFixed(3))),
      max: world.max.map((n) => Number(n.toFixed(3))),
      size: world.min[0] === Infinity
        ? null
        : world.max.map((n, i) => Number((n - world.min[i]).toFixed(3))),
    },
    extensionsUsed: json.extensionsUsed || [],
  };
}

const paths = process.argv.slice(2);
console.log(JSON.stringify(paths.map(inspect), null, 2));
