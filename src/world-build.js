// Manifest -> three.js scene. The only module that knows both a world manifest
// and the renderer. Props are built from procedural fallbacks immediately and
// upgraded in place when a GLB loads, so a missing or broken asset can never
// empty the world.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { areaAt } from "./physics.js";
import { describeProps } from "./world-manifest.js";

export { describeProps };

const GROUND_COLORS = {
  grass: 0x2c4a38,
  stone: 0x5a6472,
  dirt: 0x4a3c32,
  sand: 0x80765f,
  water: 0x0f2a3d,
  void: 0x05070d,
  asphalt: 0x232832,
  concrete: 0x474e59,
  pavement: 0x3c4552,
  plaza: 0x3f4858,
  deck: 0x39424f,
};

// Tileable PBR ground sets under assets/world/textures. Textures load in the
// background; until they arrive (or if they are missing) the flat ground
// colour above is what renders.
const GROUND_TEXTURES = {
  asphalt: {
    tile: 5,
    diffuse: "/assets/world/textures/asphalt-02-diff-1k.jpg",
    normal: "/assets/world/textures/asphalt-02-nor-1k.jpg",
    arm: "/assets/world/textures/asphalt-02-arm-1k.jpg",
    tint: 0x93a2bb,
    roughness: 0.5,
    normalScale: 0.6,
    envIntensity: 1.25,
  },
  concrete: {
    tile: 3.4,
    diffuse: "/assets/world/textures/concrete-01-diff-1k.jpg",
    normal: "/assets/world/textures/concrete-01-nor-1k.jpg",
    arm: "/assets/world/textures/concrete-01-arm-1k.jpg",
    tint: 0x7a879d,
    roughness: 0.95,
    normalScale: 0.45,
    envIntensity: 0.25,
  },
  pavement: {
    tile: 3.4,
    diffuse: "/assets/world/textures/concrete-01-diff-1k.jpg",
    normal: "/assets/world/textures/concrete-01-nor-1k.jpg",
    arm: "/assets/world/textures/concrete-01-arm-1k.jpg",
    tint: 0x7b879c,
    roughness: 0.78,
    normalScale: 0.45,
    envIntensity: 0.55,
  },
  stone: {
    tile: 3.4,
    diffuse: "/assets/world/textures/concrete-01-diff-1k.jpg",
    normal: "/assets/world/textures/concrete-01-nor-1k.jpg",
    arm: "/assets/world/textures/concrete-01-arm-1k.jpg",
    tint: 0x74808f,
    roughness: 0.95,
    normalScale: 0.4,
    envIntensity: 0.3,
  },
  plaza: {
    tile: 4.2,
    diffuse: "/assets/world/textures/neon/plaza-diff.png",
    normal: "/assets/world/textures/neon/plaza-nor.png",
    arm: "/assets/world/textures/neon/plaza-arm.png",
    tint: 0xdfe6f2,
    roughness: 0.72,
    normalScale: 0.85,
    envIntensity: 1.1,
  },
  deck: {
    tile: 3,
    diffuse: "/assets/world/textures/neon/deck-diff.png",
    normal: "/assets/world/textures/neon/deck-nor.png",
    arm: "/assets/world/textures/neon/deck-arm.png",
    tint: 0xd2dbe8,
    roughness: 0.62,
    normalScale: 0.8,
    envIntensity: 0.75,
  },
};

const LABEL_HEIGHT = {
  path: 0.55,
  puddle: 0.55,
  bench: 1.25,
  rock: 1.05,
  fence: 1.35,
  window: 2.2,
  tree: 2.7,
  lamp: 2.8,
  bush: 1.6,
  plinth: 1.15,
  shop: 3.3,
  tower: 6.2,
  "street-prop": 1.25,
  generic: 1.2,
};

// Fallback kinds that are cheaper as one InstancedMesh per part than as
// dozens of small per-prop groups. Only fallback-only props are instanced;
// modelled props keep a per-prop holder so the GLB can replace it in place.
const INSTANCED_KINDS = new Set([
  "neon-lamp",
  "neon-lamp-dim",
  "neon-sign",
  "tree",
  "crosswalk",
  "puddle",
]);

const LABEL_SKIP_FALLBACKS = new Set(["rock", "sidewalk", "puddle", "window"]);

const textureLoader = new THREE.TextureLoader();

function mat(color, extras = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.86,
    metalness: 0.02,
    ...extras,
  });
}

// Props on an upper level sit on that level's ground plane (e.g. the tram
// deck at y=6).
function propBaseY(world, prop) {
  const level = Math.max(0, Math.floor(Number(prop?.level) || 0));
  if (!level) return 0;
  const area = areaAt(world, prop.at.x, prop.at.z, level);
  return area ? Number(area.height) || 0 : 0;
}

function box(width, height, depth, material) {
  return new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
}

function sphere(radius, material, segments = 16, rings = 12) {
  return new THREE.Mesh(new THREE.SphereGeometry(radius, segments, rings), material);
}

function groundGeometry(walk, tile = 4) {
  const points = walk.map(([x, z]) => new THREE.Vector2(x, z));
  const faces = THREE.ShapeUtils.triangulateShape(points, []);
  const positions = [];
  const uvs = [];
  for (const face of faces) {
    for (const index of face) {
      const p = points[index];
      positions.push(p.x, 0, p.y);
      uvs.push(p.x / tile, p.y / tile);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

function labelSprite(text) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "rgba(10, 16, 30, 0.78)";
  ctx.beginPath();
  ctx.roundRect(10, 12, 236, 40, 20);
  ctx.fill();
  ctx.fillStyle = "#f2f7ff";
  ctx.font = "700 23px Nunito, Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 128, 33);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  sprite.scale.set(1.35, 0.34, 1);
  return sprite;
}

function neonLamp(lit) {
  const group = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.09, 4.2, 8),
    mat(0x222a35, { metalness: 0.4 }),
  );
  pole.position.y = 2.1;
  const glow = box(
    0.7,
    0.12,
    0.24,
    mat(lit ? 0x7fe7ff : 0x2a5566, {
      emissive: lit ? 0x27bfe8 : 0x14506a,
      emissiveIntensity: lit ? 2.4 : 0.9,
    }),
  );
  glow.position.set(0.25, 4.1, 0);
  group.add(pole, glow);
  return group;
}

/* -------------------------------------------------------------- fallbacks -- */
// Each fallback is built at the origin, feet on y=0, and is never scaled beyond
// its prop group. Add a new key here and to FALLBACK_NAMES in world-manifest.js.

const FALLBACK_BUILDERS = {
  tree() {
    const group = new THREE.Group();
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.22, 1.2, 8),
      mat(0x5e4732),
    );
    trunk.position.y = 0.6;
    const leaf = mat(0x2d6b5c, { roughness: 0.82, emissive: 0x0d3f3a, emissiveIntensity: 0.55 });
    const a = new THREE.Mesh(new THREE.IcosahedronGeometry(0.72, 1), leaf);
    a.position.y = 1.62;
    const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.46, 1), leaf);
    b.position.set(0.34, 1.98, 0.18);
    const c = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 1), leaf);
    c.position.set(-0.34, 1.86, -0.14);
    group.add(trunk, a, b, c);
    return group;
  },
  bench() {
    const group = new THREE.Group();
    const wood = mat(0x946b45);
    const seat = box(1.15, 0.08, 0.38, wood);
    seat.position.y = 0.42;
    const back = box(1.15, 0.36, 0.08, wood);
    back.position.set(0, 0.68, -0.16);
    const legMat = mat(0x4b413a, { metalness: 0.3 });
    for (const x of [-0.46, 0.46]) {
      const leg = box(0.08, 0.42, 0.32, legMat);
      leg.position.set(x, 0.21, 0);
      group.add(leg);
    }
    group.add(seat, back);
    return group;
  },
  rock() {
    const mesh = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.42, 0),
      mat(0x6e747e, { roughness: 0.95 }),
    );
    mesh.position.y = 0.28;
    const group = new THREE.Group();
    group.add(mesh);
    return group;
  },
  puddle() {
    const group = new THREE.Group();
    const water = new THREE.Mesh(
      new THREE.CircleGeometry(0.72, 26),
      new THREE.MeshStandardMaterial({
        color: 0x0d1c2e,
        roughness: 0.35,
        metalness: 0.0,
        envMapIntensity: 0.2,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.025;
    group.add(water);
    return group;
  },
  fence() {
    const group = new THREE.Group();
    const wood = mat(0xb89a70);
    for (let i = -1; i <= 1; i += 1) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.95, 8), wood);
      post.position.set(i * 1.2, 0.48, 0);
      group.add(post);
    }
    for (const y of [0.35, 0.72]) {
      const rail = box(2.8, 0.08, 0.08, wood);
      rail.position.y = y;
      group.add(rail);
    }
    return group;
  },
  window() {
    const group = new THREE.Group();
    const wall = box(0.16, 1.9, 2.3, mat(0x9aa6b4));
    wall.position.y = 0.95;
    const pane = box(
      0.06,
      0.85,
      0.7,
      mat(0xffd28a, { emissive: 0xffb347, emissiveIntensity: 1.1, roughness: 0.4 }),
    );
    pane.position.set(0.1, 1.15, 0);
    const frame = mat(0x2a3140);
    const top = box(0.08, 0.08, 0.86, frame);
    top.position.set(0.1, 1.62, 0);
    const bottom = box(0.08, 0.08, 0.86, frame);
    bottom.position.set(0.1, 0.68, 0);
    const left = box(0.08, 1.02, 0.08, frame);
    left.position.set(0.1, 1.15, -0.39);
    const right = box(0.08, 1.02, 0.08, frame);
    right.position.set(0.1, 1.15, 0.39);
    group.add(wall, pane, top, bottom, left, right);
    return group;
  },
  path() {
    const group = new THREE.Group();
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 1.0),
      mat(0x2c3745, { roughness: 0.32, metalness: 0.15, envMapIntensity: 0.9 }),
    );
    strip.rotation.x = -Math.PI / 2;
    strip.position.y = 0.018;
    group.add(strip);
    return group;
  },
  plinth() {
    const group = new THREE.Group();
    const stone = mat(0xc9c2b4);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.58, 0.22, 12), stone);
    base.position.y = 0.11;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.7, 12), stone);
    stem.position.y = 0.55;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.1, 12), stone);
    top.position.y = 0.95;
    group.add(base, stem, top);
    return group;
  },
  lamp() {
    const group = new THREE.Group();
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.065, 2.4, 10),
      mat(0x4a5058, { metalness: 0.35 }),
    );
    pole.position.y = 1.2;
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 14, 10),
      new THREE.MeshStandardMaterial({
        color: 0xfff1c2,
        emissive: 0xffd98a,
        emissiveIntensity: 1.4,
        roughness: 0.4,
      }),
    );
    glow.position.y = 2.45;
    group.add(pole, glow);
    return group;
  },
  bush() {
    const group = new THREE.Group();
    const leaf = mat(0x2f6b4c, { roughness: 0.85, emissive: 0x0d3a2a, emissiveIntensity: 0.4 });
    const a = sphere(0.4, leaf, 12, 10);
    a.position.set(0, 0.38, 0);
    const b = sphere(0.3, leaf, 12, 10);
    b.position.set(0.35, 0.3, 0.12);
    const c = sphere(0.28, leaf, 12, 10);
    c.position.set(-0.3, 0.28, 0.16);
    const berryMat = mat(0xd94a6a, { emissive: 0xb8204a, emissiveIntensity: 1.4 });
    for (const [x, z] of [[0.12, 0.3], [-0.2, 0.22], [0.3, -0.1]]) {
      const berry = sphere(0.05, berryMat, 8, 6);
      berry.position.set(x, 0.5, z);
      group.add(berry);
    }
    group.add(a, b, c);
    return group;
  },
  "internet-cafe"() {
    const group = new THREE.Group();
    const wall = box(3.2, 2.2, 2.6, mat(0x5d6b7a));
    wall.position.y = 1.1;
    const roof = box(3.5, 0.18, 2.9, mat(0x2a3340));
    roof.position.y = 2.3;
    const glass = box(
      2.4,
      1.05,
      0.07,
      mat(0x7fb8de, { transparent: true, opacity: 0.62, roughness: 0.2 }),
    );
    glass.position.set(0, 1.2, 1.33);
    const screen = box(
      0.72,
      0.46,
      0.06,
      mat(0xa9e7ff, { emissive: 0x35d7ff, emissiveIntensity: 1.2 }),
    );
    screen.position.set(0.7, 1.55, 1.37);
    const sign = box(
      2.1,
      0.4,
      0.08,
      mat(0x22303b, { emissive: 0x35d7ff, emissiveIntensity: 0.6 }),
    );
    sign.position.set(0, 2.02, 1.36);
    group.add(wall, roof, glass, screen, sign);
    return group;
  },
  restaurant() {
    const group = new THREE.Group();
    const wall = box(3.6, 2.3, 2.8, mat(0x6b5b4c));
    wall.position.y = 1.15;
    const roof = box(3.9, 0.2, 3.1, mat(0x3a2f2b));
    roof.position.y = 2.4;
    const door = box(0.9, 1.7, 0.08, mat(0x3b2c24));
    door.position.set(0.8, 0.85, 1.43);
    const awning = box(2.8, 0.12, 0.9, mat(0xa23c3c));
    awning.position.set(-0.3, 1.95, 1.55);
    for (let i = 0; i < 4; i += 1) {
      const stripe = box(0.25, 0.13, 0.92, mat(0xe9dccb));
      stripe.position.set(-1.4 + i * 0.7, 1.96, 1.56);
      group.add(stripe);
    }
    const sign = box(
      2.2,
      0.42,
      0.08,
      mat(0x3a2c26, { emissive: 0xffb347, emissiveIntensity: 0.8 }),
    );
    sign.position.set(-0.2, 2.12, 1.44);
    group.add(wall, roof, door, awning, sign);
    return group;
  },
  "post-office"() {
    const group = new THREE.Group();
    const trim = mat(0x263743, { roughness: 0.8 });
    const glowMat = mat(0xffcf8a, { emissive: 0xffb347, emissiveIntensity: 1.0 });
    const wall = box(3.2, 2.1, 2.5, mat(0xa7b0bc));
    wall.position.y = 1.05;
    const roof = box(3.5, 0.18, 2.8, trim);
    roof.position.y = 2.2;
    const door = box(0.85, 1.6, 0.08, trim);
    door.position.set(-0.55, 0.8, 1.28);
    const glass = box(1.15, 0.7, 0.07, glowMat);
    glass.position.set(0.75, 1.35, 1.29);
    const sign = box(2.3, 0.34, 0.08, trim);
    sign.position.set(0, 1.95, 1.29);
    const envelope = box(0.44, 0.3, 0.04, glowMat);
    envelope.position.set(0, 1.95, 1.35);
    const boxPedestal = box(0.18, 0.75, 0.18, trim);
    boxPedestal.position.set(1.55, 0.375, 1.55);
    const mailbox = box(0.55, 0.38, 0.34, trim);
    mailbox.position.set(1.55, 0.94, 1.55);
    group.add(wall, roof, door, glass, sign, envelope, boxPedestal, mailbox);
    return group;
  },
  sidewalk() {
    const group = new THREE.Group();
    const slab = box(8, 0.08, 3, mat(0x565e69, { roughness: 0.95 }));
    slab.position.y = 0.04;
    const edge = box(8.02, 0.03, 0.08, mat(0x7f8b99));
    edge.position.set(0, 0.09, 1.48);
    group.add(slab, edge);
    return group;
  },
  crosswalk() {
    const group = new THREE.Group();
    const base = box(8, 0.02, 4, mat(0x1c222c, { roughness: 1 }));
    base.position.y = 0.01;
    group.add(base);
    for (let i = -3; i <= 3; i += 1) {
      const stripe = box(0.48, 0.03, 3.7, mat(0xc4d0da, { roughness: 0.8 }));
      stripe.position.set(i * 1.05, 0.03, 0);
      group.add(stripe);
    }
    return group;
  },
  "road-lines"() {
    const group = new THREE.Group();
    const paint = mat(0xb9c7d4, {
      roughness: 0.7,
      emissive: 0x1b2530,
      emissiveIntensity: 0.3,
    });
    for (const arm of [-1, 1]) {
      for (let d = 14; d <= 46; d += 6.5) {
        const along = box(0.24, 0.02, 2.8, paint);
        along.position.set(0, 0.02, arm * d);
        const across = box(2.8, 0.02, 0.24, paint);
        across.position.set(arm * d, 0.02, 0);
        group.add(along, across);
      }
    }
    return group;
  },
  "neon-lamp"() {
    return neonLamp(true);
  },
  "neon-lamp-dim"() {
    return neonLamp(false);
  },
  "neon-sign"() {
    const group = new THREE.Group();
    const back = box(0.18, 3.2, 1.15, mat(0x10151f));
    back.position.y = 1.6;
    const a = box(
      0.06,
      1.25,
      0.72,
      mat(0xff5cc8, { emissive: 0xff2f9f, emissiveIntensity: 2.6 }),
    );
    a.position.set(0.11, 2.25, 0);
    const b = box(
      0.06,
      0.75,
      0.72,
      mat(0x77e9ff, { emissive: 0x25b8e0, emissiveIntensity: 2.6 }),
    );
    b.position.set(0.11, 1.05, 0);
    group.add(back, a, b);
    return group;
  },
  slab() {
    const group = new THREE.Group();
    const body = box(40, 0.06, 40, mat(0x242a33, { roughness: 1 }));
    body.position.y = -0.03;
    group.add(body);
    return group;
  },
  shop() {
    const group = new THREE.Group();
    const shell = mat(0x2b3442, { roughness: 0.85 });
    const glowMat = mat(0xffcf8a, { emissive: 0xffb347, emissiveIntensity: 1.1 });
    const body = box(3.2, 3.0, 3.4, shell);
    body.position.y = 1.5;
    const awning = box(3.4, 0.16, 0.9, shell);
    awning.position.set(0, 2.55, 1.95);
    const windowStrip = box(2.4, 1.15, 0.08, glowMat);
    windowStrip.position.set(0, 1.4, 1.74);
    const sign = box(2.2, 0.34, 0.08, glowMat);
    sign.position.set(0, 2.98, 1.74);
    group.add(body, awning, windowStrip, sign);
    return group;
  },
  tower() {
    const group = new THREE.Group();
    const body = box(6, 10, 5, mat(0x232c3a, { roughness: 0.9 }));
    body.position.y = 5;
    const glass = mat(0x9fd8e6, {
      emissive: 0x2a6f8a,
      emissiveIntensity: 0.7,
      roughness: 0.4,
    });
    for (let level = 0; level < 4; level += 1) {
      const strip = box(5.2, 0.5, 0.08, glass);
      strip.position.set(0, 1.6 + level * 2.1, 2.54);
      group.add(strip);
    }
    group.add(body);
    return group;
  },
  "street-prop"() {
    const group = new THREE.Group();
    const body = box(0.8, 1.0, 0.7, mat(0x39424f, { roughness: 0.8, metalness: 0.25 }));
    body.position.y = 0.5;
    const cap = box(0.86, 0.08, 0.76, mat(0x1c232e));
    cap.position.y = 1.04;
    const accent = box(
      0.5,
      0.12,
      0.06,
      mat(0xffb347, { emissive: 0xffb347, emissiveIntensity: 0.8 }),
    );
    accent.position.set(0, 0.72, 0.37);
    group.add(body, cap, accent);
    return group;
  },
  generic() {
    const group = new THREE.Group();
    const body = box(1.4, 1.6, 1.0, mat(0x5b6470, { roughness: 0.8, metalness: 0.2 }));
    body.position.y = 0.8;
    const cap = box(1.5, 0.12, 1.1, mat(0x2f3742));
    cap.position.y = 1.66;
    group.add(body, cap);
    return group;
  },
};

// Merge a fallback group's meshes into one mesh per material. All fallback
// primitives are boxes/spheres/cylinders with position/normal/uv, so the
// merged geometry stays renderable by the same MeshStandardMaterials.
function mergeGroup(group) {
  const buckets = new Map();
  const keep = [];
  for (const child of group.children) {
    if (child.isMesh && child.children.length === 0) {
      child.updateMatrix();
      let geo = child.geometry.clone();
      geo.applyMatrix4(child.matrix);
      if (geo.index) geo = geo.toNonIndexed();
      for (const name of Object.keys(geo.attributes)) {
        if (!["position", "normal", "uv"].includes(name)) geo.deleteAttribute(name);
      }
      const list = buckets.get(child.material);
      if (list) list.push(geo);
      else buckets.set(child.material, [geo]);
    } else {
      keep.push(child);
    }
  }
  const out = new THREE.Group();
  for (const [material, list] of buckets) {
    const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
    if (merged) out.add(new THREE.Mesh(merged, material));
  }
  for (const child of keep) out.add(child);
  return out;
}

export function buildFallback(kind) {
  const builder = FALLBACK_BUILDERS[kind] || FALLBACK_BUILDERS.generic;
  return mergeGroup(builder());
}

// A loaded static GLB often ships several primitives that share one material
// (after the packer deduped identical materials). Merge them in place so each
// material costs one draw call. Skinned/animated models are left untouched.
function collapseStatic(root) {
  let skinned = false;
  root.traverse((child) => {
    if (child.isSkinnedMesh) skinned = true;
  });
  if (skinned) return;
  root.updateMatrixWorld(true);
  const meshes = [];
  root.traverse((child) => {
    if (child.isMesh && child.children.length === 0 && !child.isSkinnedMesh) meshes.push(child);
  });
  if (meshes.length < 2) return;
  const inverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  for (const mesh of meshes) {
    let geo = mesh.geometry.clone();
    const rel = new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
    geo.applyMatrix4(rel);
    if (geo.index) geo = geo.toNonIndexed();
    for (const name of Object.keys(geo.attributes)) {
      if (!["position", "normal", "uv"].includes(name)) geo.deleteAttribute(name);
    }
    if (!geo.attributes.uv) {
      const count = geo.attributes.position.count;
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const list = buckets.get(mesh.material);
    if (list) list.push(geo);
    else buckets.set(mesh.material, [geo]);
  }
  for (const mesh of meshes) mesh.removeFromParent();
  for (const [material, list] of buckets) {
    const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.frustumCulled = true;
    root.add(mesh);
  }
}

function disposeObject(object) {
  object.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    const materials = Array.isArray(child.material)
      ? child.material
      : child.material
        ? [child.material]
        : [];
    for (const material of materials) {
      if (material.map) material.map.dispose();
      material.dispose();
    }
  });
}

/* ----------------------------------------------------------------- world -- */

function worldBounds(world, level = 0) {
  const bounds = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  for (const area of world.areas) {
    if ((Number(area.level) || 0) !== level) continue;
    for (const [x, z] of area.walk) {
      bounds.minX = Math.min(bounds.minX, x);
      bounds.minZ = Math.min(bounds.minZ, z);
      bounds.maxX = Math.max(bounds.maxX, x);
      bounds.maxZ = Math.max(bounds.maxZ, z);
    }
  }
  return bounds;
}

function boundsOfPolygon(walk) {
  const b = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  for (const [x, z] of walk) {
    b.minX = Math.min(b.minX, x);
    b.minZ = Math.min(b.minZ, z);
    b.maxX = Math.max(b.maxX, x);
    b.maxZ = Math.max(b.maxZ, z);
  }
  return b;
}

function boxGeometry(w, h, d, x = 0, y = 0, z = 0, ry = 0) {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (ry) geo.rotateY(ry);
  geo.translate(x, y, z);
  return geo.toNonIndexed();
}

function mergeBoxes(list, material) {
  return new THREE.Mesh(mergeGeometries(list, false), material);
}

// A cheap ring of procedural towers outside the walkable district. It gives
// the street ends a skyline instead of an empty horizon without adding art
// assets or collision. Two instanced draws total.
function buildSkyline(world) {
  const bounds = worldBounds(world);
  if (!Number.isFinite(bounds.minX)) return new THREE.Group();
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerZ = (bounds.minZ + bounds.maxZ) / 2;
  const half = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2;

  let seed = 20261117;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const count = 36;
  const bodies = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x121a2b, roughness: 1, metalness: 0 }),
    count,
  );
  const bands = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    count * 2,
  );
  bodies.frustumCulled = false;
  bands.frustumCulled = false;

  const palette = [0x35d7ff, 0xff4fd8, 0xffb347, 0x7d8bff];
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let bandIndex = 0;
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + (random() - 0.5) * 0.14;
    const ring = half + 46 + random() * 46;
    const x = centerX + Math.cos(angle) * ring;
    const z = centerZ + Math.sin(angle) * ring;
    const width = 7 + random() * 9;
    const depth = 7 + random() * 9;
    const height = 12 + random() * 24;

    dummy.position.set(x, height / 2, z);
    dummy.rotation.set(0, random() * 0.3, 0);
    dummy.scale.set(width, height, depth);
    dummy.updateMatrix();
    bodies.setMatrixAt(i, dummy.matrix);

    for (const level of [0.42, 0.72]) {
      dummy.position.y = height * level;
      dummy.scale.set(width + 0.5, 0.32, depth + 0.5);
      dummy.updateMatrix();
      bands.setMatrixAt(bandIndex, dummy.matrix);
      bands.setColorAt(
        bandIndex,
        color.setHex(palette[Math.floor(random() * palette.length)]),
      );
      bandIndex += 1;
    }
  }
  const group = new THREE.Group();
  group.name = "skyline";
  // Kept below the canal bed (y=-1.3) so it never hides the sunken water.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(600, 600),
    mat(0x0a0f18, { roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(centerX, -1.55, centerZ);
  group.add(floor);
  if (bands.instanceColor) bands.instanceColor.needsUpdate = true;
  bodies.instanceMatrix.needsUpdate = true;
  bands.instanceMatrix.needsUpdate = true;
  group.add(bodies, bands);
  return group;
}

function buildCurbs(world) {
  const pieces = [];
  for (const area of world.areas) {
    if (area.ground !== "concrete") continue;
    if (Number(area.level) || 0) continue;
    const b = boundsOfPolygon(area.walk);
    const w = 0.22;
    const top = (area.height || 0) + 0.05;
    pieces.push(boxGeometry(b.maxX - b.minX + w, 0.12, w, (b.minX + b.maxX) / 2, top, b.minZ - w / 2));
    pieces.push(boxGeometry(b.maxX - b.minX + w, 0.12, w, (b.minX + b.maxX) / 2, top, b.maxZ + w / 2));
    pieces.push(boxGeometry(w, 0.12, b.maxZ - b.minZ + w, b.minX - w / 2, top, (b.minZ + b.maxZ) / 2));
    pieces.push(boxGeometry(w, 0.12, b.maxZ - b.minZ + w, b.maxX + w / 2, top, (b.minZ + b.maxZ) / 2));
  }
  if (!pieces.length) return null;
  return mergeBoxes(pieces, mat(0x707b8a, { roughness: 0.9 }));
}

function buildBoundary(world) {
  const b = worldBounds(world);
  if (!Number.isFinite(b.minX)) return new THREE.Group();
  const pad = 0.22;
  const h = 0.72;
  const t = 0.26;
  const lengthX = b.maxX - b.minX + t * 2;
  const lengthZ = b.maxZ - b.minZ + t * 2;
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const edges = [
    boxGeometry(lengthX, h, t, cx, h / 2, b.minZ - pad),
    boxGeometry(lengthX, h, t, cx, h / 2, b.maxZ + pad),
    boxGeometry(t, h, lengthZ, b.minX - pad, h / 2, cz),
    boxGeometry(t, h, lengthZ, b.maxX + pad, h / 2, cz),
  ];
  const bandY = 0.5;
  const bands = [
    boxGeometry(lengthX, 0.055, 0.06, cx, bandY, b.minZ - pad + t / 2),
    boxGeometry(lengthX, 0.055, 0.06, cx, bandY, b.maxZ + pad - t / 2),
    boxGeometry(0.06, 0.055, lengthZ, b.minX - pad + t / 2, bandY, cz),
    boxGeometry(0.06, 0.055, lengthZ, b.maxX + pad - t / 2, bandY, cz),
  ];
  const group = new THREE.Group();
  group.name = "boundary";
  group.add(mergeBoxes(edges, mat(0x111a28, { roughness: 0.8, metalness: 0.2 })));
  group.add(
    mergeBoxes(
      bands,
      new THREE.MeshBasicMaterial({ color: 0x2c7fa8, toneMapped: false }),
    ),
  );
  return group;
}

function makeBlobTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  gradient.addColorStop(0, "rgba(0, 0, 0, 0.85)");
  gradient.addColorStop(0.55, "rgba(0, 0, 0, 0.42)");
  gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildBlobShadows(world) {
  const props = world.props.filter((p) => p.collider?.kind === "circle" && p.collider.r > 0);
  if (!props.length) return null;
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    map: makeBlobTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.62,
    toneMapped: false,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, props.length);
  const dummy = new THREE.Object3D();
  props.forEach((prop, index) => {
    const size = Math.min(22, Math.max(1.2, prop.collider.r * 2.9));
    dummy.position.set(prop.at.x, propBaseY(world, prop) + 0.032, prop.at.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(size, 1, size);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.name = "blob-shadows";
  return mesh;
}

function buildGlowPoints(world) {
  const points = [];
  const push = (x, y, z, size, color, strength = 1) => {
    points.push({
      x,
      y,
      z,
      size,
      color: [color[0] * strength, color[1] * strength, color[2] * strength],
    });
  };
  const CYAN = [0.25, 0.82, 1];
  const MAGENTA = [1, 0.28, 0.82];
  const WARM = [1, 0.62, 0.3];
  const COOL = [0.45, 0.65, 1];
  let signIndex = 0;
  let shopIndex = 0;
  for (const prop of world.props) {
    const tags = prop.tags || [];
    const fallback = prop.fallback;
    const baseY = propBaseY(world, prop);
    const pushAt = (x, y, z, size, color, strength) =>
      push(x, baseY + y, z, size, color, strength);
    if (fallback === "neon-lamp" || prop.model === "street/street-lamp-01.glb") {
      pushAt(prop.at.x, prop.model ? 3.45 : 4.05, prop.at.z, prop.model ? 4.2 : 3.4, CYAN, 0.5);
    } else if (fallback === "neon-lamp-dim") {
      pushAt(prop.at.x, 4.1, prop.at.z, 1.5, CYAN, 0.3);
    } else if (fallback === "neon-sign") {
      const color = signIndex % 2 === 0 ? MAGENTA : CYAN;
      pushAt(prop.at.x, 1.75, prop.at.z, 2.4, color, 0.45);
      signIndex += 1;
    } else if (tags.includes("spire")) {
      pushAt(prop.at.x, 9, prop.at.z, 11, CYAN, 0.42);
      pushAt(prop.at.x, 17, prop.at.z, 7, MAGENTA, 0.34);
    } else if (prop.id === "internet-cafe-1") {
      pushAt(prop.at.x, 3.4, prop.at.z, 6.5, CYAN, 0.42);
    } else if (prop.id === "restaurant-1") {
      pushAt(prop.at.x, 3.2, prop.at.z, 6.5, WARM, 0.45);
    } else if (prop.id === "post-office-1") {
      pushAt(prop.at.x, 2.2, prop.at.z, 3.0, WARM, 0.4);
    } else if (tags.includes("shop") || tags.includes("arcade")) {
      const palette = [MAGENTA, CYAN, WARM];
      const color = palette[shopIndex % palette.length];
      pushAt(prop.at.x, 2.8, prop.at.z, 3.2, color, tags.includes("arcade") ? 0.4 : 0.3);
      shopIndex += 1;
    } else if (tags.includes("tower")) {
      pushAt(prop.at.x, 7, prop.at.z, 5.5, COOL, 0.22);
    } else if (tags.includes("lantern")) {
      pushAt(prop.at.x, 2.4, prop.at.z, 2.6, WARM, 0.26);
    } else if (fallback === "bush") {
      pushAt(prop.at.x, 0.9, prop.at.z, 1.4, MAGENTA, 0.22);
    }
  }
  if (!points.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(points.flatMap((p) => [p.x, p.y, p.z]), 3),
  );
  geometry.setAttribute(
    "aSize",
    new THREE.Float32BufferAttribute(points.map((p) => p.size), 1),
  );
  geometry.setAttribute(
    "aColor",
    new THREE.Float32BufferAttribute(points.flatMap((p) => p.color), 3),
  );
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uGlow: { value: 1 },
      uPixelScale: { value: 900 },
    },
    vertexShader: `
      attribute float aSize;
      attribute vec3 aColor;
      uniform float uGlow;
      uniform float uPixelScale;
      varying vec3 vColor;
      void main() {
        vColor = aColor * uGlow;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aSize * uPixelScale * 0.6 / max(1.0, -mv.z), 1.0, 300.0);
      }`,
    fragmentShader: `
      varying vec3 vColor;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float d = length(p);
        float a = smoothstep(0.5, 0.0, d);
        a *= a;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vColor * a, a);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
  });
  const cloud = new THREE.Points(geometry, material);
  cloud.name = "glow-points";
  cloud.frustumCulled = false;
  cloud.renderOrder = 4;
  return cloud;
}

function applyGroundTextures(material, kind) {
  const cfg = GROUND_TEXTURES[kind];
  if (!cfg) return;
  const load = (url, onLoad, onError) =>
    textureLoader.load(url, onLoad, undefined, onError);
  load(
    cfg.diffuse,
    (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = 4;
      material.map = texture;
      material.color.setHex(cfg.tint);
      material.needsUpdate = true;
    },
    () => {},
  );
  load(
    cfg.normal,
    (texture) => {
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = 4;
      material.normalMap = texture;
      material.normalScale.set(cfg.normalScale, cfg.normalScale);
      material.needsUpdate = true;
    },
    () => {},
  );
  load(
    cfg.arm,
    (texture) => {
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      material.roughnessMap = texture;
      material.roughness = cfg.roughness;
      material.metalness = 0;
      material.envMapIntensity = cfg.envIntensity;
      material.needsUpdate = true;
    },
    () => {},
  );
}

const UP = new THREE.Vector3(0, 1, 0);

export function buildFromManifest(scene, world, options = {}) {
  const root = new THREE.Group();
  root.name = "world";
  const propGroups = new Map();
  const labels = [];
  const loader = options.loader || new GLTFLoader();
  const modelCache = new Map();
  const labelsEnabled = options.labels !== false;
  let time = 0;
  let baseGlow = 1;

  for (const area of world.areas) {
    const kind = area.ground;
    // "void" areas are far backdrop bounds, not visible ground; rendering
    // them would cover the sunken canal and its water sheet.
    if (kind === "void") continue;
    const tile = GROUND_TEXTURES[kind]?.tile ?? 4;
    const geometry = groundGeometry(area.walk, tile);
    const material = mat(GROUND_COLORS[kind] ?? GROUND_COLORS.grass, {
      roughness: 1,
      side: THREE.DoubleSide,
    });
    applyGroundTextures(material, kind);
    const ground = new THREE.Mesh(geometry, material);
    ground.position.y = area.height || 0;
    ground.receiveShadow = false;
    ground.name = `ground:${area.id}`;
    root.add(ground);
  }

  root.add(buildSkyline(world));
  const curbs = buildCurbs(world);
  if (curbs) {
    curbs.name = "curbs";
    root.add(curbs);
  }
  root.add(buildBoundary(world));

  const blobs = buildBlobShadows(world);
  if (blobs) root.add(blobs);
  const glowCloud = buildGlowPoints(world);
  if (glowCloud) root.add(glowCloud);

  // Two real point lights at the hero lamps; the rest of the neon is emissive
  // material + the additive glow cloud (much cheaper on the integrated GPU).
  for (const prop of world.props) {
    if (prop.id === "neon-lamp-1" || prop.id === "neon-lamp-4") {
      const light = new THREE.PointLight(0x9fdcff, 24, 22, 2);
      light.position.set(prop.at.x, 3.9, prop.at.z);
      root.add(light);
    }
  }

  const instancedState = new Map();
  const instancedBuckets = new Map();
  const normalProps = [];
  for (const prop of world.props) {
    if (!prop.model && INSTANCED_KINDS.has(prop.fallback)) {
      const list = instancedBuckets.get(prop.fallback) || [];
      list.push(prop);
      instancedBuckets.set(prop.fallback, list);
    } else {
      normalProps.push(prop);
    }
  }

  function addInstancedKind(kind, props) {
    const template = mergeGroup(FALLBACK_BUILDERS[kind]());
    const parts = template.children.filter((child) => child.isMesh);
    const holderOf = new Map();
    for (const prop of props) {
      const holder = new THREE.Group();
      holder.position.set(prop.at.x, propBaseY(world, prop) + (prop.offsetY || 0), prop.at.z);
      holder.rotation.y = prop.rotY;
      holder.scale.setScalar(prop.scale);
      holder.name = prop.id;
      holder.userData.propId = prop.id;
      if (parts[0]) {
        const proxy = new THREE.Mesh(parts[0].geometry, parts[0].material);
        proxy.visible = false;
        holder.add(proxy);
      }
      root.add(holder);
      propGroups.set(prop.id, holder);
      holderOf.set(prop.id, holder);
    }
    parts.forEach((part) => {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, props.length);
      mesh.userData.propIds = props.map((prop) => prop.id);
      const matrix = new THREE.Matrix4();
      const position = new THREE.Vector3();
      const quaternion = new THREE.Quaternion();
      const scale = new THREE.Vector3();
      props.forEach((prop, index) => {
        position.set(prop.at.x, propBaseY(world, prop) + (prop.offsetY || 0), prop.at.z);
        quaternion.setFromAxisAngle(UP, prop.rotY || 0);
        scale.setScalar(prop.scale || 1);
        matrix.compose(position, quaternion, scale);
        mesh.setMatrixAt(index, matrix);
        const entry = instancedState.get(prop.id) || { parts: [], holder: holderOf.get(prop.id) };
        entry.parts.push({ mesh, index });
        instancedState.set(prop.id, entry);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (typeof mesh.computeBoundingSphere === "function") mesh.computeBoundingSphere();
      root.add(mesh);
    });
  }

  for (const [kind, props] of instancedBuckets) addInstancedKind(kind, props);

  for (const prop of normalProps) {
    const holder = new THREE.Group();
    holder.position.set(prop.at.x, propBaseY(world, prop) + (prop.offsetY || 0), prop.at.z);
    holder.rotation.y = prop.rotY;
    holder.scale.setScalar(prop.scale);
    holder.name = prop.id;
    holder.userData.propId = prop.id;

    const fallback = buildFallback(prop.fallback);
    holder.add(fallback);

    if (prop.model) {
      const url = `/assets/world/${prop.model}`;
      if (!modelCache.has(url)) {
        modelCache.set(url, new Promise((resolve) => {
          loader.load(
            url,
            (gltf) => resolve(gltf.scene || null),
            undefined,
            (error) => {
              console.warn(`asset ${prop.model} failed; using its fallback`, error);
              resolve(null);
            },
          );
        }));
      }
      modelCache.get(url).then((model) => {
        if (!model) return;
        model.updateMatrixWorld(true);
        let source = model;
        if (prop.modelNode) {
          source = model.getObjectByName(prop.modelNode);
          if (!source) {
            console.warn(`asset ${prop.model} has no node ${prop.modelNode}`);
            return;
          }
        }
        const instance = source.clone(true);
        if (prop.modelNode) {
          const pos = new THREE.Vector3();
          const quat = new THREE.Quaternion();
          const scale = new THREE.Vector3();
          source.matrixWorld.decompose(pos, quat, scale);
          instance.position.copy(pos);
          instance.quaternion.copy(quat);
          instance.scale.copy(scale);
        }
        collapseStatic(instance);
        if (prop.normalize) {
          const wrapper = new THREE.Group();
          wrapper.add(instance);
          wrapper.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(wrapper);
          if (Number.isFinite(box.min.x)) {
            const center = new THREE.Vector3();
            box.getCenter(center);
            instance.position.x -= center.x;
            instance.position.z -= center.z;
            instance.position.y -= box.min.y;
          }
          disposeObject(holder);
          holder.clear();
          holder.add(wrapper);
        } else {
          disposeObject(holder);
          holder.clear();
          holder.add(instance);
        }
        instance.traverse((child) => {
          child.castShadow = false;
          child.receiveShadow = false;
          if (child.isMesh) {
            child.frustumCulled = true;
            const materials = Array.isArray(child.material) ? child.material : [child.material];
            for (const material of materials) {
              if (!material) continue;
              // Quaternius "fake interior" window panes are baked interior
              // photos; let them glow at night instead of going black.
              if (
                /fakeinterior/i.test(material.name || "") &&
                material.map &&
                !material.emissiveMap
              ) {
                material.emissive = new THREE.Color(0xffffff);
                material.emissiveMap = material.map;
                material.emissiveIntensity = 0.8;
                material.needsUpdate = true;
              }
            }
          }
        });
      });
    }

    root.add(holder);
    propGroups.set(prop.id, holder);
  }

  if (labelsEnabled) {
    const seenLabels = new Set();
    for (const prop of world.props) {
      if (LABEL_SKIP_FALLBACKS.has(prop.fallback)) continue;
      const text =
        prop.label === "" ? "" : prop.label || prop.tags[0] || prop.id;
      if (!text || seenLabels.has(text)) continue;
      seenLabels.add(text);
      const sprite = labelSprite(text);
      sprite.position.set(
        prop.at.x,
        propBaseY(world, prop) + (LABEL_HEIGHT[prop.fallback] ?? LABEL_HEIGHT.generic),
        prop.at.z,
      );
      sprite.userData.baseY = sprite.position.y;
      labels.push(sprite);
      root.add(sprite);
    }
  }

  scene.add(root);

  function setPropTransform(id, prop) {
    const entry = instancedState.get(id);
    if (!entry || !prop) return;
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(prop.at.x, propBaseY(world, prop) + (prop.offsetY || 0), prop.at.z),
      new THREE.Quaternion().setFromAxisAngle(UP, prop.rotY || 0),
      new THREE.Vector3(prop.scale || 1, prop.scale || 1, prop.scale || 1),
    );
    for (const part of entry.parts) {
      part.mesh.setMatrixAt(part.index, matrix);
      part.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  function setPropVisible(id, visible) {
    const entry = instancedState.get(id);
    if (!entry) return;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const part of entry.parts) {
      if (!visible) part.mesh.setMatrixAt(part.index, zero);
      part.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  function setGlow(value) {
    baseGlow = Number.isFinite(value) ? value : 1;
  }

  function setPixelScale(scale) {
    if (glowCloud && Number.isFinite(scale) && scale > 0) {
      glowCloud.material.uniforms.uPixelScale.value = scale;
    }
  }

  function update(dt) {
    time += dt;
    if (glowCloud) {
      glowCloud.material.uniforms.uGlow.value =
        baseGlow * (0.94 + Math.sin(time * 2.4) * 0.06);
    }
  }

  function updateLabels(camera, maxDistance = 15) {
    if (!camera) return;
    const p = camera.position;
    for (const sprite of labels) {
      const dx = sprite.position.x - p.x;
      const dz = sprite.position.z - p.z;
      sprite.visible = Math.hypot(dx, dz) < maxDistance;
    }
  }

  function setLabelsVisible(visible) {
    for (const sprite of labels) sprite.visible = visible;
  }

  function dispose() {
    root.traverse((child) => {
      if (child.geometry) child.geometry.dispose();
      const materials = Array.isArray(child.material)
        ? child.material
        : child.material
          ? [child.material]
          : [];
      for (const material of materials) {
        if (material.map) material.map.dispose();
        material.dispose();
      }
    });
    scene.remove(root);
  }

  return {
    root,
    propGroups,
    labels,
    update,
    updateLabels,
    setLabelsVisible,
    setGlow,
    setPixelScale,
    setPropTransform,
    setPropVisible,
    dispose,
  };
}
