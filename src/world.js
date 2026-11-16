import * as THREE from "three";
import { ACTIONS, CREATURE, SPOTS } from "./config.js";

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

function label(text) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "rgba(18, 24, 30, 0.62)";
  ctx.fillRect(18, 10, 220, 44);
  ctx.fillStyle = "#f5f8fb";
  ctx.font = "600 28px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 128, 32);
  const texture = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true }),
  );
  sprite.scale.set(1.55, 0.39, 1);
  return sprite;
}

// A body is just a group plus reset() and applyPose(). Add a new builder to
// FIGURES and point CREATURE.body at it; the rest of the framework is unchanged.
function createHumanoid() {
  const cloth = mat(0x6e90aa);
  const clothDark = mat(0x3d5568);
  const skin = mat(0xd7b39a);
  const shoe = mat(0x2b3138);

  const group = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 0.5;

  const torso = box(0.46, 0.56, 0.24, cloth);
  torso.position.y = 0.36;
  hips.add(torso);

  const headPivot = new THREE.Group();
  headPivot.position.y = 0.7;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 20, 16), skin);
  head.position.y = 0.16;
  const eyeMat = mat(0x1c2430);
  const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), eyeMat);
  const rightEye = leftEye.clone();
  leftEye.position.set(-0.06, 0.18, 0.15);
  rightEye.position.set(0.06, 0.18, 0.15);
  headPivot.add(head, leftEye, rightEye);

  function arm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.3, 0.56, 0);
    const limb = box(0.1, 0.42, 0.1, clothDark);
    limb.position.y = -0.22;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), skin);
    hand.position.y = -0.46;
    pivot.add(limb, hand);
    return pivot;
  }

  function leg(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.12, 0, 0);
    const limb = box(0.12, 0.42, 0.12, clothDark);
    limb.position.y = -0.22;
    const foot = box(0.13, 0.08, 0.2, shoe);
    foot.position.set(0, -0.46, 0.04);
    pivot.add(limb, foot);
    return pivot;
  }

  const leftArm = arm(-1);
  const rightArm = arm(1);
  const leftLeg = leg(-1);
  const rightLeg = leg(1);
  hips.add(headPivot, leftArm, rightArm, leftLeg, rightLeg);
  group.add(hips);
  group.position.set(0.2, 0, 0.8);

  function reset() {
    hips.position.set(0, 0.5, 0);
    hips.rotation.set(0, 0, 0);
    hips.scale.set(1, 1, 1);
    headPivot.rotation.set(0, 0, 0);
    for (const limb of [leftArm, rightArm, leftLeg, rightLeg]) {
      limb.rotation.set(0, 0, 0);
    }
  }

  function applyPose(action, moving, time) {
    if (action === "walk" || action === "explore") {
      const rate = action === "explore" ? 10 : 7.4;
      const amp = moving ? 0.75 : 0.22;
      const swing = Math.sin(time * rate) * amp;
      leftLeg.rotation.x = swing;
      rightLeg.rotation.x = -swing;
      leftArm.rotation.x = -swing * 0.55;
      rightArm.rotation.x = swing * 0.55;
      group.position.y = Math.abs(Math.sin(time * rate)) * (moving ? 0.05 : 0.02);
      if (action === "explore") {
        headPivot.rotation.y = Math.sin(time * 2.1) * 0.45;
      }
      return;
    }
    if (action === "look") {
      headPivot.rotation.y = Math.sin(time * 0.8) * 0.35;
      headPivot.rotation.x = 0.18;
      return;
    }
    if (action === "reach") {
      const reach = Math.min(1, time * 1.6);
      rightArm.rotation.x = reach * 1.55;
      hips.rotation.x = reach * 0.18;
      return;
    }
    if (action === "rest") {
      const sit = Math.min(1, time * 1.3);
      hips.position.y = 0.5 - sit * 0.24;
      leftLeg.rotation.x = sit * 1.15;
      rightLeg.rotation.x = sit * 1.15;
      leftArm.rotation.x = sit * 0.35;
      rightArm.rotation.x = sit * 0.35;
      return;
    }
    if (action === "stretch") {
      const lift = Math.min(1, time * 1.2);
      leftArm.rotation.x = lift * 2.7;
      rightArm.rotation.x = lift * 2.7;
      headPivot.rotation.x = -lift * 0.35;
      hips.scale.y = 1 + lift * 0.06;
      return;
    }
    if (action === "call_out") {
      leftArm.rotation.x = 1.45;
      rightArm.rotation.x = 1.45;
      headPivot.rotation.x = 0.35 + Math.sin(time * 7) * 0.06;
      group.position.y = Math.abs(Math.sin(time * 6)) * 0.04;
      return;
    }
    const breathe = Math.sin(time * 2);
    hips.scale.y = 1 + breathe * 0.02;
    hips.position.y = 0.5 + breathe * 0.01;
  }

  return { group, head: headPivot, reset, applyPose };
}

function createBlob() {
  const group = new THREE.Group();
  const inner = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.34, 24, 18),
    mat(0x6e90aa),
  );
  body.position.y = 0.34;
  const eyeMat = mat(0x1c2430);
  const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), eyeMat);
  const rightEye = leftEye.clone();
  leftEye.position.set(-0.11, 0.44, 0.28);
  rightEye.position.set(0.11, 0.44, 0.28);
  inner.add(body, leftEye, rightEye);
  group.add(inner);
  group.position.set(0.2, 0, 0.8);

  function reset() {
    group.position.y = 0;
    inner.position.set(0, 0, 0);
    inner.rotation.set(0, 0, 0);
    inner.scale.set(1, 1, 1);
  }

  function applyPose(action, moving, time) {
    const rate = moving ? 9 : 2.6;
    const wave = Math.sin(time * rate);
    inner.position.y = Math.abs(wave) * (moving ? 0.14 : 0.035);
    const squash = 1 - wave * (moving ? 0.14 : 0.04);
    inner.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    if (action === "reach") {
      inner.scale.set(0.85, 1.25, 0.85);
    } else if (action === "stretch") {
      inner.scale.set(0.8, 1.35, 0.8);
      inner.position.y = 0.1;
    } else if (action === "rest") {
      inner.scale.set(1.15, 0.7, 1.15);
      inner.position.y = -0.05;
    } else if (action === "call_out") {
      inner.position.y = Math.abs(Math.sin(time * 6)) * 0.08;
    }
  }

  return { group, head: null, reset, applyPose };
}

export const FIGURES = {
  humanoid: createHumanoid,
  blob: createBlob,
};

function addYard(scene) {
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(16, 48),
    mat(0x7ea86a, { roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const path = new THREE.Mesh(
    new THREE.PlaneGeometry(7.6, 1.2),
    mat(0xc6b59a, { roughness: 1 }),
  );
  path.rotation.x = -Math.PI / 2;
  path.position.set(0.5, 0.015, 0.15);
  scene.add(path);

  const tree = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.22, 1.15, 8),
    mat(0x8a5a3a),
  );
  trunk.position.y = 0.58;
  const leaves = new THREE.Mesh(
    new THREE.SphereGeometry(0.72, 16, 12),
    mat(0x3f7d45),
  );
  leaves.position.y = 1.55;
  tree.add(trunk, leaves);
  tree.position.set(SPOTS.tree.x, 0, SPOTS.tree.z);
  scene.add(tree);

  const rock = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.42, 0),
    mat(0x8d8f95),
  );
  rock.position.set(SPOTS.rock.x, 0.28, SPOTS.rock.z);
  rock.rotation.y = 0.6;
  scene.add(rock);

  const puddle = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 20),
    mat(0x6e9eb8, { roughness: 0.25, metalness: 0.15 }),
  );
  puddle.rotation.x = -Math.PI / 2;
  puddle.position.set(SPOTS.puddle.x, 0.02, SPOTS.puddle.z);
  scene.add(puddle);

  const bench = new THREE.Group();
  const wood = mat(0xa57b52);
  const seat = box(1.15, 0.08, 0.38, wood);
  seat.position.y = 0.42;
  const back = box(1.15, 0.36, 0.08, wood);
  back.position.set(0, 0.68, -0.16);
  const legMat = mat(0x5e5148);
  for (const x of [-0.46, 0.46]) {
    const leg = box(0.08, 0.42, 0.32, legMat);
    leg.position.set(x, 0.21, 0);
    bench.add(leg);
  }
  bench.add(seat, back);
  bench.position.set(SPOTS.bench.x, 0, SPOTS.bench.z);
  scene.add(bench);

  const wall = box(0.16, 1.9, 2.3, mat(0xd9d3c8));
  wall.position.set(-4.15, 0.95, 0.15);
  scene.add(wall);
  const frame = mat(0xf4f7fb);
  const glass = mat(0x9ec7e6, { transparent: true, opacity: 0.55 });
  const pane = box(0.06, 0.85, 0.7, glass);
  pane.position.set(-4.02, 1.15, 0.15);
  const top = box(0.08, 0.08, 0.86, frame);
  top.position.set(-4.02, 1.62, 0.15);
  const bottom = box(0.08, 0.08, 0.86, frame);
  bottom.position.set(-4.02, 0.68, 0.15);
  const left = box(0.08, 1.02, 0.08, frame);
  left.position.set(-4.02, 1.15, -0.24);
  const right = box(0.08, 1.02, 0.08, frame);
  right.position.set(-4.02, 1.15, 0.54);
  scene.add(pane, top, bottom, left, right);

  const fenceMat = mat(0xcbb48a);
  for (let i = -2; i <= 2; i += 1) {
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.95, 8),
      fenceMat,
    );
    post.position.set(i * 1.45, 0.48, -4.15);
    scene.add(post);
  }
  for (const y of [0.35, 0.72]) {
    const rail = box(5.9, 0.08, 0.08, fenceMat);
    rail.position.set(0, y, -4.15);
    scene.add(rail);
  }

  const names = [
    ["tree", SPOTS.tree, 2.35],
    ["rock", SPOTS.rock, 0.95],
    ["puddle", SPOTS.puddle, 0.45],
    ["bench", SPOTS.bench, 1.15],
    ["window", SPOTS.window, 2.15],
    ["fence", { x: 0, z: -4.15 }, 1.2],
    ["path", SPOTS.path, 0.45],
  ];
  for (const [text, spot, y] of names) {
    const sprite = label(text);
    sprite.position.set(spot.x, y, spot.z);
    scene.add(sprite);
  }
}

function moveToward(group, spot, gap, dt, speed) {
  const dx = spot.x - group.position.x;
  const dz = spot.z - group.position.z;
  const dist = Math.hypot(dx, dz);
  const remain = dist - gap;
  if (remain <= 0.03) return 0;
  const step = Math.min(remain, speed * dt);
  group.position.x += (dx / dist) * step;
  group.position.z += (dz / dist) * step;
  group.rotation.y = Math.atan2(dx, dz);
  return remain - step;
}

function faceSpot(group, headPivot, spot, lift) {
  const dx = spot.x - group.position.x;
  const dz = spot.z - group.position.z;
  if (dx * dx + dz * dz > 0.0008) {
    group.rotation.y = Math.atan2(dx, dz);
  }
  headPivot.rotation.x = lift;
}

export function createWorld(container, options = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xb7d4f0);
  scene.fog = new THREE.Fog(0xb7d4f0, 18, 32);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 80);
  camera.position.set(7.4, 5.5, 8.8);
  camera.lookAt(0, 0.7, 0);

  scene.add(new THREE.HemisphereLight(0xfff6e8, 0x6d915c, 1.2));
  const sun = new THREE.DirectionalLight(0xfff8ef, 1.45);
  sun.position.set(7, 11, 5);
  scene.add(sun);

  addYard(scene);

  const bodyName = options.body || CREATURE.body;
  const buildFigure = FIGURES[bodyName];
  if (!buildFigure) throw new Error(`unknown body: ${bodyName}`);
  const figure = buildFigure();
  scene.add(figure.group);

  const goalMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.28, 0.4, 24),
    new THREE.MeshBasicMaterial({
      color: 0xfff1c2,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    }),
  );
  goalMarker.rotation.x = -Math.PI / 2;
  goalMarker.position.y = 0.03;
  goalMarker.visible = false;
  scene.add(goalMarker);

  const newsMarker = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xffd166 }),
  );
  newsMarker.visible = false;
  scene.add(newsMarker);

  let current = null;
  let actionTime = 0;
  let newsText = "";
  let baseX = figure.group.position.x;
  let baseZ = figure.group.position.z;

  function resize() {
    const width = container.clientWidth || 1;
    const height = container.clientHeight || 1;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  }

  resize();

  return {
    resize,
    setAction(next) {
      current = next;
      actionTime = 0;
      baseX = figure.group.position.x;
      baseZ = figure.group.position.z;
    },
    setNewsletter(text) {
      if (text === newsText) return;
      newsText = text || "";
      const place = Object.keys(SPOTS).find((name) => newsText.includes(name));
      if (!place || place === "sky" || place === "ground") {
        newsMarker.visible = false;
        return;
      }
      const spot = SPOTS[place];
      newsMarker.position.set(spot.x, 1.35, spot.z);
      newsMarker.visible = true;
    },
    update(dt) {
      actionTime += dt;
      figure.reset();
      figure.group.position.y = 0;

      const action = current?.action;
      const target = current?.target;
      const wasted = Boolean(current?.wasted);
      const spec = action ? ACTIONS[action] : null;
      const spot = target ? SPOTS[target] : null;
      const travel =
        Boolean(spot) && target !== "sky" && !wasted && Boolean(spec?.travel);
      let remain = 0;
      if (travel) {
        const gap = action === "rest" ? 0.2 : 0.72;
        const speed = action === "explore" ? 1.85 : 1.15;
        remain = moveToward(figure.group, spot, gap, dt, speed);
        goalMarker.position.set(spot.x, 0.03, spot.z);
        goalMarker.visible = true;
      } else {
        goalMarker.visible = false;
      }

      if (wasted) {
        figure.group.position.x = baseX + Math.sin(actionTime * 28) * 0.03;
        figure.group.position.z = baseZ + Math.cos(actionTime * 24) * 0.02;
      } else if (remain > 0.08) {
        figure.applyPose(action === "explore" ? "explore" : "walk", true, actionTime);
      } else {
        figure.applyPose(action, false, actionTime);
      }

      if (
        figure.head &&
        spot &&
        (target === "sky" || action === "look" || action === "call_out")
      ) {
        const lift =
          target === "sky" ? 0.75 : action === "call_out" ? 0.35 : 0.16;
        faceSpot(figure.group, figure.head, spot, lift);
      }

      if (newsMarker.visible) {
        newsMarker.position.y = 1.25 + Math.sin(actionTime * 3) * 0.08;
      }
      renderer.render(scene, camera);
    },
  };
}
