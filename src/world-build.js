// Manifest -> three.js scene. The only module that knows both a world manifest
// and the renderer. Props are built from procedural fallbacks immediately and
// upgraded in place when a GLB loads, so a missing or broken asset can never
// empty the world.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { describeProps } from "./world-manifest.js";

export { describeProps };

const GROUND_COLORS = {
  grass: 0x7ea86a,
  stone: 0x6d7480,
  dirt: 0xb58e63,
  sand: 0xd8c79a,
  water: 0x7aa8bf,
  asphalt: 0x232832,
  concrete: 0x474e59,
  pavement: 0x5b6470,
  plaza: 0x4c5562,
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
  generic: 1.1,
};

function mat(color, extras = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.86,
    metalness: 0.02,
    ...extras,
  });
}

function box(width, height, depth, material) {
  return new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
}

function sphere(radius, material, segments = 16, rings = 12) {
  return new THREE.Mesh(new THREE.SphereGeometry(radius, segments, rings), material);
}

function groundGeometry(walk) {
  const points = walk.map(([x, z]) => new THREE.Vector2(x, z));
  const faces = THREE.ShapeUtils.triangulateShape(points, []);
  const positions = [];
  for (const face of faces) {
    for (const index of face) {
      positions.push(points[index].x, 0, points[index].y);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function labelSprite(text) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "rgba(255, 255, 255, 0.82)";
  ctx.beginPath();
  ctx.roundRect(10, 12, 236, 40, 20);
  ctx.fill();
  ctx.fillStyle = "#3a4560";
  ctx.font = "700 24px Nunito, Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 128, 33);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }),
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
    mat(0x7fe7ff, { emissive: 0x27bfe8, emissiveIntensity: 2.4 }),
  );
  glow.position.set(0.25, 4.1, 0);
  group.add(pole, glow);
  if (lit) {
    const light = new THREE.PointLight(0x67d9ff, 10, 16, 2);
    light.position.set(0.25, 4, 0);
    group.add(light);
  }
  return group;
}

/* -------------------------------------------------------------- fallbacks -- */
// Each fallback is built at the origin, feet on y=0, and is never scaled beyond
// its prop group. Add a new key here and to FALLBACK_NAMES in world-manifest.js.

const FALLBACK_BUILDERS = {
  tree() {
    const group = new THREE.Group();
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.22, 1.15, 8),
      mat(0x8a5a3a),
    );
    trunk.position.y = 0.58;
    const leaves = sphere(0.72, mat(0x3f7d45), 18, 14);
    leaves.position.y = 1.55;
    const crown = sphere(0.46, mat(0x4b8c50), 14, 10);
    crown.position.set(0.32, 1.92, 0.16);
    group.add(trunk, leaves, crown);
    return group;
  },
  bench() {
    const group = new THREE.Group();
    const wood = mat(0xa57b52);
    const seat = box(1.15, 0.08, 0.38, wood);
    seat.position.y = 0.42;
    const back = box(1.15, 0.36, 0.08, wood);
    back.position.set(0, 0.68, -0.16);
    const legMat = mat(0x5e5148);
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
      mat(0x8d8f95),
    );
    mesh.position.y = 0.28;
    const group = new THREE.Group();
    group.add(mesh);
    return group;
  },
  puddle() {
    const group = new THREE.Group();
    const water = new THREE.Mesh(
      new THREE.CircleGeometry(0.55, 22),
      mat(0x6e9eb8, { roughness: 0.22, metalness: 0.18 }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.02;
    group.add(water);
    return group;
  },
  fence() {
    const group = new THREE.Group();
    const wood = mat(0xcbb48a);
    for (let i = -1; i <= 1; i += 1) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 0.95, 8),
        wood,
      );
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
    const wall = box(0.16, 1.9, 2.3, mat(0xd9d3c8));
    wall.position.y = 0.95;
    const pane = box(0.06, 0.85, 0.7, mat(0x9ec7e6, { transparent: true, opacity: 0.55 }));
    pane.position.set(0.1, 1.15, 0);
    const frame = mat(0xf4f7fb);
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
      new THREE.PlaneGeometry(4.2, 1.25),
      mat(0xc6b59a, { roughness: 1 }),
    );
    strip.rotation.x = -Math.PI / 2;
    strip.position.y = 0.015;
    group.add(strip);
    return group;
  },
  plinth() {
    const group = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.58, 0.22, 12),
      mat(0xc9c2b4),
    );
    base.position.y = 0.11;
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.4, 0.7, 12),
      mat(0xd8d2c6),
    );
    stem.position.y = 0.55;
    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.46, 0.1, 12),
      mat(0xe6e1d7),
    );
    top.position.y = 0.95;
    group.add(base, stem, top);
    return group;
  },
  lamp() {
    const group = new THREE.Group();
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.065, 2.4, 10),
      mat(0x4a5058),
    );
    pole.position.y = 1.2;
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 14, 10),
      new THREE.MeshStandardMaterial({
        color: 0xfff1c2,
        emissive: 0xffd98a,
        emissiveIntensity: 1.1,
        roughness: 0.4,
      }),
    );
    glow.position.y = 2.45;
    group.add(pole, glow);
    group.userData.glow = glow.material;
    return group;
  },
  bush() {
    const group = new THREE.Group();
    const leaf = mat(0x4f8a4a);
    const a = sphere(0.4, leaf);
    a.position.set(0, 0.38, 0);
    const b = sphere(0.3, leaf);
    b.position.set(0.35, 0.3, 0.12);
    const c = sphere(0.28, mat(0x5b9a53));
    c.position.set(-0.3, 0.28, 0.16);
    const berryMat = mat(0xb23b4a);
    for (const [x, z] of [[0.12, 0.3], [-0.2, 0.22], [0.3, -0.1]]) {
      const berry = sphere(0.045, berryMat, 8, 6);
      berry.position.set(x, 0.5, z);
      group.add(berry);
    }
    group.add(a, b, c);
    return group;
  },
  "internet-cafe"() {
    const group = new THREE.Group();
    const wall = box(3.2, 2.2, 2.6, mat(0xd8e1e8));
    wall.position.y = 1.1;
    const roof = box(3.5, 0.18, 2.9, mat(0x48525d));
    roof.position.y = 2.3;
    const glass = box(
      2.4,
      1.05,
      0.07,
      mat(0x7fb8de, { transparent: true, opacity: 0.62 }),
    );
    glass.position.set(0, 1.2, 1.33);
    const screen = box(0.72, 0.46, 0.06, mat(0xa9e7ff, { emissive: 0x1a6d8a }));
    screen.position.set(0.7, 1.55, 1.37);
    const sign = box(2.1, 0.4, 0.08, mat(0x22303b));
    sign.position.set(0, 2.02, 1.36);
    group.add(wall, roof, glass, screen, sign);
    return group;
  },
  restaurant() {
    const group = new THREE.Group();
    const wall = box(3.6, 2.3, 2.8, mat(0xe8dfcf));
    wall.position.y = 1.15;
    const roof = box(3.9, 0.2, 3.1, mat(0x6e4f43));
    roof.position.y = 2.4;
    const door = box(0.9, 1.7, 0.08, mat(0x5a4438));
    door.position.set(0.8, 0.85, 1.43);
    const awning = box(2.8, 0.12, 0.9, mat(0xb54b4b));
    awning.position.set(-0.3, 1.95, 1.55);
    for (let i = 0; i < 4; i += 1) {
      const stripe = box(0.25, 0.13, 0.92, mat(0xf2e7d5));
      stripe.position.set(-1.4 + i * 0.7, 1.96, 1.56);
      group.add(stripe);
    }
    const sign = box(2.2, 0.42, 0.08, mat(0x3a2c26));
    sign.position.set(-0.2, 2.12, 1.44);
    group.add(wall, roof, door, awning, sign);
    return group;
  },
  sidewalk() {
    const group = new THREE.Group();
    const slab = box(8, 0.08, 3, mat(0x565e69, { roughness: 0.95 }));
    slab.position.y = 0.04;
    const edge = box(8.02, 0.03, 0.08, mat(0x8c98a8));
    edge.position.set(0, 0.09, 1.48);
    group.add(slab, edge);
    return group;
  },
  crosswalk() {
    const group = new THREE.Group();
    const base = box(8, 0.02, 4, mat(0x252b35, { roughness: 1 }));
    base.position.y = 0.01;
    group.add(base);
    for (let i = -3; i <= 3; i += 1) {
      const stripe = box(0.48, 0.03, 3.7, mat(0xd6e2ea));
      stripe.position.set(i * 1.05, 0.03, 0);
      group.add(stripe);
    }
    return group;
  },
  "road-lines"() {
    const group = new THREE.Group();
    const paint = mat(0xc9d5df, {
      roughness: 0.9,
      emissive: 0x1b2530,
      emissiveIntensity: 0.2,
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
    const back = box(0.18, 3.2, 1.15, mat(0x141923));
    back.position.y = 1.6;
    const a = box(
      0.06,
      1.25,
      0.72,
      mat(0xff5cc8, { emissive: 0xff2f9f, emissiveIntensity: 2.8 }),
    );
    a.position.set(0.11, 2.25, 0);
    const b = box(
      0.06,
      0.75,
      0.72,
      mat(0x77e9ff, { emissive: 0x25b8e0, emissiveIntensity: 2.8 }),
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
  generic() {
    const group = new THREE.Group();
    const body = box(0.6, 0.8, 0.6, mat(0x9aa3b2));
    body.position.y = 0.4;
    group.add(body);
    return group;
  },
};

export function buildFallback(kind) {
  const builder = FALLBACK_BUILDERS[kind] || FALLBACK_BUILDERS.generic;
  return builder();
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

function worldBounds(world) {
  const bounds = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  for (const area of world.areas) {
    for (const [x, z] of area.walk) {
      bounds.minX = Math.min(bounds.minX, x);
      bounds.minZ = Math.min(bounds.minZ, z);
      bounds.maxX = Math.max(bounds.maxX, x);
      bounds.maxZ = Math.max(bounds.maxZ, z);
    }
  }
  return bounds;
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
    new THREE.MeshStandardMaterial({ color: 0x1d2433, roughness: 1, metalness: 0 }),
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
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(600, 600),
    mat(0x1a202c, { roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(centerX, -0.12, centerZ);
  group.add(floor);
  if (bands.instanceColor) bands.instanceColor.needsUpdate = true;
  bodies.instanceMatrix.needsUpdate = true;
  bands.instanceMatrix.needsUpdate = true;
  group.add(bodies, bands);
  return group;
}

export function buildFromManifest(scene, world, options = {}) {
  const root = new THREE.Group();
  root.name = "world";
  const propGroups = new Map();
  const labels = [];
  const glows = [];
  const loader = options.loader || new GLTFLoader();
  const modelCache = new Map();
  const labelsEnabled = options.labels !== false;
  let time = 0;

  for (const area of world.areas) {
    const geometry = groundGeometry(area.walk);
    const material = mat(GROUND_COLORS[area.ground] ?? GROUND_COLORS.grass, {
      roughness: 1,
      side: THREE.DoubleSide,
    });
    const ground = new THREE.Mesh(geometry, material);
    ground.position.y = area.height || 0;
    ground.receiveShadow = false;
    ground.name = `ground:${area.id}`;
    root.add(ground);
  }

  root.add(buildSkyline(world));

  for (const prop of world.props) {
    const holder = new THREE.Group();
    holder.position.set(prop.at.x, prop.offsetY || 0, prop.at.z);
    holder.rotation.y = prop.rotY;
    holder.scale.setScalar(prop.scale);
    holder.name = prop.id;
    holder.userData.propId = prop.id;

    const fallback = buildFallback(prop.fallback);
    holder.add(fallback);
    if (fallback.userData?.glow) glows.push(fallback.userData.glow);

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
          if (child.isMesh) child.frustumCulled = true;
        });
      });
    }

    root.add(holder);
    propGroups.set(prop.id, holder);

    if (labelsEnabled) {
      const text =
        prop.label === ""
          ? ""
          : prop.label || prop.tags[0] || prop.id;
      if (text) {
        const sprite = labelSprite(text);
        sprite.position.set(
          prop.at.x,
          LABEL_HEIGHT[prop.fallback] ?? LABEL_HEIGHT.generic,
          prop.at.z,
        );
        sprite.userData.baseY = sprite.position.y;
        labels.push(sprite);
        root.add(sprite);
      }
    }
  }

  scene.add(root);

  function update(dt) {
    time += dt;
    for (const glow of glows) {
      glow.emissiveIntensity = 1.05 + Math.sin(time * 2.2) * 0.18;
    }
  }

  function updateLabels(camera, maxDistance = 20) {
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

  return { root, propGroups, labels, update, updateLabels, setLabelsVisible, dispose };
}
