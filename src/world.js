import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { CONFIG, CREATURE } from "./config.js";
import { createFreecam } from "./camera.js";
import { buildFromManifest } from "./world-build.js";
import { createNeonRain } from "./world-neon.js";
import { createOfferingMarkers } from "./offering-markers.js";
import { areaAt, clampToWorld } from "./physics.js";
import { spawnPoint, targetFor } from "./world-manifest.js";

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

function lerpAngle(from, to, amount) {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta * amount;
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

function createKiwi() {
  const group = new THREE.Group();
  const bob = new THREE.Group();
  group.add(bob);

  const feather = mat(0x7a5334);
  const featherDark = mat(0x5a3b22);
  const beakMat = mat(0xd9b27a);
  const eyeMat = mat(0x151515);

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 18), feather);
  body.scale.set(1.12, 1.0, 1.35);
  body.position.y = 0.46;
  bob.add(body);

  const head = new THREE.Group();
  head.position.set(0, 0.78, 0.22);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.15, 18, 14), feather);
  skull.position.y = 0.04;
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.38, 10), beakMat);
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, 0.01, 0.25);
  const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), eyeMat);
  const rightEye = leftEye.clone();
  leftEye.position.set(-0.065, 0.08, 0.14);
  rightEye.position.set(0.065, 0.08, 0.14);
  head.add(skull, beak, leftEye, rightEye);
  bob.add(head);

  function leg(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.13, 0.28, 0);
    const shin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.045, 0.24, 8),
      featherDark,
    );
    shin.position.y = -0.12;
    const foot = box(0.15, 0.035, 0.22, featherDark);
    foot.position.set(0, -0.25, 0.05);
    pivot.add(shin, foot);
    return pivot;
  }

  const leftLeg = leg(-1);
  const rightLeg = leg(1);
  bob.add(leftLeg, rightLeg);

  const wingMat = mat(0x68452b);
  const leftWing = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), wingMat);
  const rightWing = leftWing.clone();
  leftWing.scale.set(0.35, 1.2, 0.8);
  rightWing.scale.set(0.35, 1.2, 0.8);
  leftWing.position.set(-0.31, 0.5, 0.02);
  rightWing.position.set(0.31, 0.5, 0.02);
  leftWing.rotation.z = 0.25;
  rightWing.rotation.z = -0.25;
  bob.add(leftWing, rightWing);

  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), featherDark);
  tail.scale.set(1.2, 0.6, 0.7);
  tail.position.set(0, 0.42, -0.38);
  bob.add(tail);

  function reset() {
    bob.position.set(0, 0, 0);
    bob.rotation.set(0, 0, 0);
    bob.scale.set(1, 1, 1);
    head.rotation.set(0, 0, 0);
    beak.rotation.x = Math.PI / 2;
    leftLeg.rotation.set(0, 0, 0);
    rightLeg.rotation.set(0, 0, 0);
    leftWing.rotation.set(0, 0, 0.25);
    rightWing.rotation.set(0, 0, -0.25);
  }

  function applyPose(action, moving, time) {
    if (action === "walk" || action === "explore") {
      const rate = action === "explore" ? 11 : 8;
      const amp = moving ? 0.55 : 0.18;
      const swing = Math.sin(time * rate) * amp;
      leftLeg.rotation.x = swing;
      rightLeg.rotation.x = -swing;
      bob.position.y = Math.abs(Math.sin(time * rate)) * (moving ? 0.05 : 0.02);
      head.rotation.x = Math.sin(time * rate * 0.5) * 0.05;
      return;
    }
    if (action === "eat" || action === "forage") {
      head.rotation.x = 0.85 + Math.sin(time * 9) * 0.12;
      bob.rotation.x = 0.12;
      return;
    }
    if (action === "drink") {
      head.rotation.x = 0.72;
      bob.rotation.x = 0.1;
      return;
    }
    if (action === "look") {
      head.rotation.y = Math.sin(time * 0.8) * 0.5;
      head.rotation.x = 0.08;
      return;
    }
    if (action === "reach") {
      head.rotation.x = 0.5;
      bob.rotation.x = 0.18;
      return;
    }
    if (action === "rest" || action === "sleep") {
      const settle = Math.min(1, time * 1.2);
      bob.position.y = -settle * 0.12;
      bob.scale.y = 1 - settle * 0.1;
      leftLeg.rotation.x = settle * 1.1;
      rightLeg.rotation.x = settle * 1.1;
      head.rotation.x = settle * 0.35;
      return;
    }
    if (action === "stretch") {
      const lift = Math.min(1, time * 1.2);
      bob.scale.y = 1 + lift * 0.08;
      leftWing.rotation.z = 0.25 + lift * 0.8;
      rightWing.rotation.z = -0.25 - lift * 0.8;
      head.rotation.x = -lift * 0.25;
      return;
    }
    if (action === "call_out") {
      head.rotation.x = -0.5;
      beak.rotation.x = Math.PI / 2 - 0.2;
      bob.position.y = Math.abs(Math.sin(time * 6)) * 0.03;
      return;
    }
    if (action === "dance") {
      const wave = Math.sin(time * 9);
      bob.rotation.z = wave * 0.18;
      bob.position.y = Math.abs(wave) * 0.08;
      leftWing.rotation.z = 0.25 + Math.max(0, wave) * 0.9;
      rightWing.rotation.z = -0.25 - Math.max(0, -wave) * 0.9;
      head.rotation.y = wave * 0.3;
      return;
    }
    const breathe = Math.sin(time * 2.4);
    bob.scale.y = 1 + breathe * 0.02;
    head.rotation.x = breathe * 0.03;
  }

  return { group, head, reset, applyPose };
}

// A GLB creature. The load is async, so a procedural kiwi stands in until the
// model is ready. If the GLB ships clips, they are preferred; a static model
// gets procedural root/head/tail motion instead.
function createModelFigure(options = {}) {
  const group = new THREE.Group();
  const visual = new THREE.Group();
  group.add(visual);

  const placeholder = createKiwi();
  visual.add(placeholder.group);

  let model = null;
  let mixer = null;
  let actions = {};
  let currentClip = "";
  let headPivot = null;
  let tailPivot = null;
  let ready = false;

  const loader = new GLTFLoader();
  const loadModel = new Promise((resolve) => {
    loader.load(
      options.url,
      (gltf) => resolve(gltf),
      undefined,
      (error) => {
        console.warn("creature model failed; keeping the placeholder", error);
        resolve(null);
      },
    );
  });
  const loadLibrary = options.animationUrl
    ? new Promise((resolve) => {
        loader.load(
          options.animationUrl,
          (gltf) => resolve(gltf.animations || []),
          undefined,
          (error) => {
            console.warn("creature animation library failed; using model clips only", error);
            resolve([]);
          },
        );
      })
    : Promise.resolve([]);

  Promise.all([loadModel, loadLibrary]).then(([gltf, libraryClips]) => {
      const root = gltf?.scene || gltf?.scenes?.[0];
      if (!root) return;

      // Normalize to metres, feet at y=0, centred on x/z. The source may be
      // authored in centimetres or metres; the height option fixes the scale.
      root.rotation.y += Number(options.facing) || 0;
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      const size = box.getSize(new THREE.Vector3());
      const height = Number(options.height) || 1.6;
      const scale = height / (size.y || 1);
      root.scale.multiplyScalar(scale);
      root.updateMatrixWorld(true);
      box.setFromObject(root);
      const center = box.getCenter(new THREE.Vector3());
      root.position.x -= center.x;
      root.position.z -= center.z;
      root.position.y -= box.min.y;

      root.traverse((child) => {
        child.castShadow = false;
        child.receiveShadow = false;
      });

      // Put a pivot at the head/tail centre so small rotations hinge there
      // rather than orbiting the whole model origin.
      function pivotFor(name) {
        let target = name ? root.getObjectByName(name) : null;
        if (!target) {
          root.traverse((node) => {
            const lower = (node.name || "").toLowerCase();
            if (!target && lower.includes("head")) target = node;
            if (!target && lower.includes("tail")) target = node;
          });
        }
        if (!target || !target.parent) return null;
        const parent = target.parent;
        parent.updateMatrixWorld(true);
        const targetBox = new THREE.Box3().setFromObject(target);
        if (targetBox.isEmpty()) return null;
        const localCenter = parent.worldToLocal(
          targetBox.getCenter(new THREE.Vector3()),
        );
        const pivot = new THREE.Group();
        pivot.position.copy(localCenter);
        parent.add(pivot);
        target.removeFromParent();
        target.position.sub(localCenter);
        pivot.add(target);
        return pivot;
      }

      let skinned = false;
      root.traverse((child) => {
        if (child.isSkinnedMesh) skinned = true;
      });
      const clips = [...(gltf.animations || []), ...libraryClips];
      const hasClips = Boolean(clips.length);
      // Reparenting a bone would break a skin, so only pivot a static mesh.
      if (!hasClips && !skinned) {
        headPivot = pivotFor(options.headNode);
        tailPivot = pivotFor(options.tailNode);
      }

      if (hasClips) {
        mixer = new THREE.AnimationMixer(root);
        const explicit = options.clips || {};
        const pickName = (key, ...words) => {
          const wanted = explicit[key];
          if (wanted) {
            return (
              clips.find((clip) => clip.name === wanted) ||
              clips.find(
                (clip) => clip.name.toLowerCase() === String(wanted).toLowerCase(),
              )
            );
          }
          return clips.find((clip) =>
            words.some((word) => clip.name.toLowerCase().includes(word)),
          );
        };
        actions = {
          idle: pickName("idle", "idle", "stand", "breath"),
          walk: pickName("walk", "walk", "trot"),
          run: pickName("run", "run", "gallop"),
          eat: pickName("eat", "eat", "graze"),
          rest: pickName("rest", "rest", "sleep", "lie"),
          dance: pickName("dance", "dance", "skill", "play"),
        };
        for (const [key, clip] of Object.entries(actions)) {
          if (clip) actions[key] = mixer.clipAction(clip);
        }
        const first = actions.idle || actions.walk || actions.run;
        if (first) {
          first.play();
          currentClip = actions.idle ? "idle" : actions.walk ? "walk" : "run";
        }
      }

      visual.remove(placeholder.group);
      visual.add(root);
      model = root;
      ready = true;
      update(0);
  });

  function reset() {
    visual.position.set(0, 0, 0);
    visual.rotation.set(0, 0, 0);
    visual.scale.set(1, 1, 1);
    if (headPivot) headPivot.rotation.set(0, 0, 0);
    if (tailPivot) tailPivot.rotation.set(0, 0, 0);
    if (!model) placeholder.reset();
  }

  function playClip(name, fade = 0.2, timeScale = 1) {
    const next = actions[name];
    if (!mixer || !next) return;
    if (currentClip === name) {
      next.setEffectiveTimeScale(timeScale);
      return;
    }
    const previous = currentClip ? actions[currentClip] : null;
    next.reset();
    next.setEffectiveTimeScale(timeScale);
    next.setEffectiveWeight(1);
    next.fadeIn(fade).play();
    if (previous && previous !== next) previous.fadeOut(fade);
    currentClip = name;
  }

  function applyPose(action, moving, time) {
    if (!model) {
      placeholder.applyPose(action, moving, time);
      return;
    }
    if (mixer) {
      let clip = "idle";
      let timeScale = 1;
      if (moving) {
        clip = action === "explore" && actions.run ? "run" : "walk";
        timeScale = action === "explore" ? 1.1 : 0.9;
      } else if (action === "dance" && actions.dance) {
        clip = "dance";
      } else if (
        (action === "eat" || action === "forage" || action === "drink") &&
        actions.eat
      ) {
        clip = "eat";
      } else if ((action === "rest" || action === "sleep") && actions.rest) {
        clip = "rest";
      } else if (!actions.idle) {
        // This asset has no id/long-rest clip. Idle is a slowed walk; sleep
        // holds a still frame instead of marching on the spot.
        clip = actions.walk ? "walk" : "run";
        timeScale = action === "rest" || action === "sleep" ? 0 : 0.12;
      }
      if (!actions[clip]) clip = actions.walk ? "walk" : "run";
      playClip(clip, 0.25, timeScale);
      visual.position.y =
        action === "rest" || action === "sleep" ? -0.06 : 0;
      return;
    }

    // Static model: animate the whole body and the head/tail pivots.
    const bob = Math.sin(time * 2.1) * 0.008;
    let y = bob;
    let lean = 0;
    let sway = 0;
    if (moving) {
      y += Math.abs(Math.sin(time * 7.4)) * 0.045;
      lean = 0.025;
      sway = Math.sin(time * 7.4) * 0.025;
    }
    if (action === "dance") {
      y += Math.abs(Math.sin(time * 9)) * 0.11;
      sway += Math.sin(time * 9) * 0.09;
    }
    if (action === "rest" || action === "sleep") {
      y -= 0.045;
      lean += 0.03;
    }
    visual.position.y = y;
    visual.rotation.x = lean;
    visual.rotation.z = sway;

    if (headPivot) {
      let nod = 0;
      let turn = 0;
      if (action === "eat" || action === "forage" || action === "drink") {
        nod = 0.34 + Math.sin(time * 7) * 0.05;
      } else if (action === "look") {
        turn = Math.sin(time * 0.8) * 0.32;
        nod = 0.04;
      } else if (action === "call_out") {
        nod = -0.22;
      } else if (action === "rest" || action === "sleep") {
        nod = 0.2;
      }
      headPivot.rotation.x = nod;
      headPivot.rotation.y = turn;
    }
    if (tailPivot) {
      tailPivot.rotation.x = Math.sin(time * 2.6) * 0.1;
      tailPivot.rotation.z = Math.sin(time * 1.9) * 0.08;
    }
  }

  function update(dt) {
    if (mixer) mixer.update(dt);
  }

  return {
    group,
    head: null,
    reset,
    applyPose,
    update,
    get ready() {
      return ready;
    },
  };
}

export const FIGURES = {
  humanoid: createHumanoid,
  kiwi: createKiwi,
  walker: () => createModelFigure(CREATURE.model),
  blob: createBlob,
};

export function createWorld(container, options = {}) {
  const manifest = options.manifest;
  if (!manifest) throw new Error("createWorld needs a validated world manifest");

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.info.autoReset = false;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0e1526);
  scene.fog = new THREE.Fog(0x0e1526, 50, 190);

  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 260);
  const spawn = spawnPoint(manifest);

  // Bloom is on by default for the neon district (?bloom=0 turns it off for
  // debugging) and disables itself if the frame rate cannot hold up.
  const query = new URLSearchParams(location.search);
  const quality = query.get("quality") === "low" ? "low" : "high";
  let composer = null;
  let bloomActive = false;
  let lowFpsWindows = 0;
  if (query.get("bloom") !== "0") {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(640, 360), 0.34, 0.5, 0.82));
    composer.addPass(new OutputPass());
    bloomActive = true;
  }

  const hemi = new THREE.HemisphereLight(0x9fb8e8, 0x262b40, 0.3);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xdfe9ff, 0.12);
  sun.position.set(18, 26, 12);
  scene.add(sun);

  // A gradient sky dome that follows the camera; the day clock recolours it.
  const skyUniforms = {
    topColor: { value: new THREE.Color(0x0b1020) },
    horizonColor: { value: new THREE.Color(0x1c2440) },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(230, 24, 12),
    new THREE.ShaderMaterial({
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      vertexShader: `
        varying vec3 vWorldPosition;
        void main() {
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          vWorldPosition = worldPosition.xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        varying vec3 vWorldPosition;
        void main() {
          float h = normalize(vWorldPosition - cameraPosition).y;
          float t = pow(clamp(h / 0.6, 0.0, 1.0), 0.8);
          gl_FragColor = vec4(mix(horizonColor, topColor, t), 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  // One real hour is one in-world day. Each key carries the whole mood: sky
  // gradient, fog, sun/hemi, environment strength and neon glow. Neon Rain is
  // authored as rain grades: deep night rain (signature, 20:00-04:00),
  // pre-dawn drizzle, overcast rain day, then neon dusk.
  const CLOCK_KEYS = [
    { at: 0, top: 0x070c1a, horizon: 0x17213f, fog: 0x0f1a2e, sun: 0.12, hemi: 0.36, env: 0.15, glow: 1.0 },
    { at: 240, top: 0x080e1e, horizon: 0x1b2646, fog: 0x111c32, sun: 0.14, hemi: 0.38, env: 0.16, glow: 0.96 },
    { at: 330, top: 0x16203a, horizon: 0x4c4a68, fog: 0x2b3450, sun: 0.28, hemi: 0.44, env: 0.2, glow: 0.8 },
    { at: 400, top: 0x3a4a60, horizon: 0x6d7f92, fog: 0x56677a, sun: 0.5, hemi: 0.6, env: 0.34, glow: 0.4 },
    { at: 1000, top: 0x3a4a60, horizon: 0x6d7f92, fog: 0x56677a, sun: 0.5, hemi: 0.6, env: 0.34, glow: 0.4 },
    { at: 1080, top: 0x2c2c54, horizon: 0x8a5a62, fog: 0x4a3b54, sun: 0.34, hemi: 0.48, env: 0.24, glow: 0.74 },
    { at: 1170, top: 0x101a36, horizon: 0x26335a, fog: 0x141e38, sun: 0.18, hemi: 0.4, env: 0.17, glow: 0.96 },
    { at: 1440, top: 0x070c1a, horizon: 0x17213f, fog: 0x0f1a2e, sun: 0.12, hemi: 0.36, env: 0.15, glow: 1.0 },
  ];
  let lastClock = -1;
  let envIntensity = 0.11;
  const tmpA = new THREE.Color();
  const tmpB = new THREE.Color();
  const mixHex = (target, a, b, t) => {
    tmpA.setHex(a);
    tmpB.setHex(b);
    target.copy(tmpA).lerp(tmpB, t);
  };
  let built = null;

  function setClock(minutes) {
    if (typeof minutes !== "number" || !Number.isFinite(minutes)) return;
    const value = ((minutes % 1440) + 1440) % 1440;
    if (Math.abs(value - lastClock) < 0.15) return;
    lastClock = value;
    let i = 0;
    while (i < CLOCK_KEYS.length - 2 && CLOCK_KEYS[i + 1].at <= value) i += 1;
    const a = CLOCK_KEYS[i];
    const b = CLOCK_KEYS[Math.min(i + 1, CLOCK_KEYS.length - 1)];
    const span = b.at - a.at || 1;
    const t = Math.max(0, Math.min(1, (value - a.at) / span));
    mixHex(skyUniforms.topColor.value, a.top, b.top, t);
    mixHex(skyUniforms.horizonColor.value, a.horizon, b.horizon, t);
    mixHex(scene.fog.color, a.fog, b.fog, t);
    scene.background.copy(scene.fog.color);
    sun.intensity = a.sun + (b.sun - a.sun) * t;
    hemi.intensity = a.hemi + (b.hemi - a.hemi) * t;
    envIntensity = a.env + (b.env - a.env) * t;
    if (scene.environment) scene.environmentIntensity = envIntensity;
    built?.setGlow(a.glow + (b.glow - a.glow) * t);
    const angle = (value / 1440) * Math.PI * 2 - Math.PI / 2;
    sun.position.set(
      Math.cos(angle) * 22,
      Math.max(2, 12 + Math.sin(angle) * 16),
      Math.sin(angle) * 22,
    );
  }

  // Night-city HDRI for PBR reflections and ambient fill. Missing env is fine:
  // the lighting still works without it.
  new RGBELoader().load(
    "/assets/world/sky/shanghai-bund-1k.hdr",
    (texture) => {
      texture.mapping = THREE.EquirectangularReflectionMapping;
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      const envMap = pmrem.fromEquirectangular(texture).texture;
      scene.environment = envMap;
      scene.environmentIntensity = envIntensity;
      texture.dispose();
      pmrem.dispose();
    },
    undefined,
    (error) => {
      console.warn("sky environment failed; keeping flat lighting", error);
    },
  );

  built = buildFromManifest(scene, manifest);
  setClock(CONFIG.world.startMinutes);
  const neon = createNeonRain(scene, manifest, built, { quality });
  const offeringMarkers = createOfferingMarkers(scene);

  const bodyName = options.body || CREATURE.body;
  const buildFigure = FIGURES[bodyName] || FIGURES[CREATURE.body];
  if (!buildFigure) throw new Error(`unknown body: ${bodyName}`);
  if (!FIGURES[bodyName]) {
    console.warn(`unknown body "${bodyName}"; using ${CREATURE.body}`);
  }
  const figure = buildFigure();
  figure.group.position.set(spawn.x, 0, spawn.z);
  scene.add(figure.group);

  // Soft blob under the creature so the body reads as grounded without a
  // real-time shadow pass.
  const blobCanvas = document.createElement("canvas");
  blobCanvas.width = 128;
  blobCanvas.height = 128;
  const blobCtx = blobCanvas.getContext("2d");
  const blobGradient = blobCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  blobGradient.addColorStop(0, "rgba(0, 0, 0, 0.86)");
  blobGradient.addColorStop(0.55, "rgba(0, 0, 0, 0.42)");
  blobGradient.addColorStop(1, "rgba(0, 0, 0, 0)");
  blobCtx.fillStyle = blobGradient;
  blobCtx.fillRect(0, 0, 128, 128);
  const blobTexture = new THREE.CanvasTexture(blobCanvas);
  blobTexture.colorSpace = THREE.SRGBColorSpace;
  const figureBlob = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: blobTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.62,
    }),
  );
  figureBlob.position.set(spawn.x, 0.034, spawn.z);
  figureBlob.renderOrder = 1;
  scene.add(figureBlob);

  const goalMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.28, 0.4, 24),
    new THREE.MeshBasicMaterial({
      color: 0xfff1c2,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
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

  // ?overview lifts the drone above the district for layout checks.
  const overview = query.has("overview");
  if (overview) {
    scene.fog.near = 190;
    scene.fog.far = 360;
  }
  const start = overview
    ? { x: 0, y: 118, z: 0.01 }
    : options.watch
      ? { x: 13, y: 10, z: 16 }
      : { x: 9, y: 6.5, z: 11 };
  const cameraRig = createFreecam(camera, renderer.domElement, {
    world: manifest,
    position: start,
    target: overview ? { x: 0, y: 0, z: 0 } : { x: spawn.x, y: 1.1, z: spawn.z },
    ceiling: overview ? 150 : 60,
    focusProvider: () => ({
      x: figure.group.position.x,
      y: 1.05,
      z: figure.group.position.z,
    }),
    onInteract: options.onInteract,
  });

  // Interpolation state: render from the last known body toward the newest
  // motion frame. The client never integrates position itself.
  let current = null;
  let phase = "idle";
  let actionTime = 0;
  let from = { x: spawn.x, z: spawn.z, heading: 0, speed: 0, level: 0 };
  let to = { ...from };
  let blend = { elapsed: 1, duration: 0.1 };
  let lastMotionAt = 0;
  let shownNews = "";
  let shownY = 0;
  let stats = { fps: 0, frameMs: 0, calls: 0, triangles: 0 };
  let statFrames = 0;
  let statTime = 0;
  let framed = false;

  function setSnapshot(snapshot = {}) {
    const nextCurrent = snapshot.current || current;
    const changedAction = nextCurrent?.at !== current?.at;
    current = nextCurrent;
    const nextPhase = snapshot.phase || phase;
    if (nextPhase === "acting" && phase === "moving") {
      // Arrival: let rest/reach play from the first frame instead of from the
      // middle of the walk.
      actionTime = 0;
    }
    phase = nextPhase;

    if (snapshot.body) {
      to = {
        x: snapshot.body.x,
        z: snapshot.body.z,
        heading: snapshot.body.heading || 0,
        speed: snapshot.body.speed || 0,
        level: Number(snapshot.body.level) || 0,
      };
      if (lastMotionAt === 0) {
        from = { ...to };
        blend = { elapsed: 1, duration: 0.1 };
      }
      if (!framed && !overview) {
        framed = true;
        // Start near the creature instead of at a fixed spawn framing. A body
        // that has wandered to the far side otherwise opens as a tiny speck.
        const spot = clampToWorld(
          manifest,
          snapshot.body.x + 11,
          snapshot.body.z + 14,
        );
        camera.position.set(spot.x, 10, spot.z);
        cameraRig.lookAtPoint({
          x: snapshot.body.x,
          y: 0.9,
          z: snapshot.body.z,
        });
      }
    }
    if (changedAction) actionTime = 0;
    if (snapshot.goal) {
      goalMarker.position.set(snapshot.goal.x, shownY + 0.05, snapshot.goal.z);
      goalMarker.visible = snapshot.phase === "moving";
    } else {
      goalMarker.visible = false;
    }
  }

  function pushMotion(frame) {
    if (!frame?.body) return;
    const previous = { ...from };
    // Freeze where the body is right now as the new "from" so a frame that
    // arrives mid-interpolation does not snap.
    previous.x = from.x + (to.x - from.x) * Math.min(1, blend.elapsed / blend.duration);
    previous.z = from.z + (to.z - from.z) * Math.min(1, blend.elapsed / blend.duration);
    previous.heading = lerpAngle(from.heading, to.heading, Math.min(1, blend.elapsed / blend.duration));
    previous.level = from.level || 0;
    from = previous;
    to = {
      x: frame.body.x,
      z: frame.body.z,
      heading: frame.body.heading || 0,
      speed: frame.body.speed || 0,
      level: Number(frame.body.level) || 0,
    };
    const elapsed = lastMotionAt ? (frame.at - lastMotionAt) / 1000 : 0.1;
    blend = {
      elapsed: 0,
      duration: Math.max(0.02, Math.min(0.3, elapsed || 0.1)),
    };
    lastMotionAt = frame.at || Date.now();
    if (frame.phase) {
      if (frame.phase === "acting" && phase === "moving") actionTime = 0;
      phase = frame.phase;
    }
  }

  function setNewsletter(text) {
    if (text === shownNews) return;
    shownNews = text || "";
    const place = (manifest.places || []).find((name) => shownNews.includes(name));
    if (!place) {
      newsMarker.visible = false;
      return;
    }
    const point = targetFor(manifest, place, spawn);
    if (!point) {
      newsMarker.visible = false;
      return;
    }
    newsMarker.position.set(point.x, 1.4, point.z);
    newsMarker.visible = true;
  }

  function resize() {
    const width = container.clientWidth || 1;
    const height = container.clientHeight || 1;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    built.setPixelScale(
      (height * renderer.getPixelRatio()) /
        (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)),
    );
    if (composer) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(width, height);
    }
  }

  resize();

  function update(dt) {
    actionTime += dt;
    figure.reset();

    blend.elapsed += dt;
    const t = blend.duration > 0 ? Math.min(1, blend.elapsed / blend.duration) : 1;
    const x = from.x + (to.x - from.x) * t;
    const z = from.z + (to.z - from.z) * t;
    const heading = lerpAngle(from.heading, to.heading, t);
    const level = Number(to.level) || 0;
    const levelArea = level ? areaAt(manifest, x, z, level) : null;
    const targetY = levelArea ? Number(levelArea.height) || 0 : 0;
    shownY += (targetY - shownY) * Math.min(1, dt * 7);
    figure.group.position.x = x;
    figure.group.position.y = shownY;
    figure.group.position.z = z;
    figure.group.rotation.y = heading;
    figureBlob.position.x = x;
    figureBlob.position.y = shownY + 0.034;
    figureBlob.position.z = z;

    const action = current?.action || null;
    const moving = phase === "moving" && (to.speed > 0.05 || t < 1);
    const poseAction =
      moving && action !== "walk" && action !== "explore" ? "walk" : action;
    figure.applyPose(poseAction, moving, actionTime);
    figure.update?.(dt);

    if (newsMarker.visible) {
      newsMarker.position.y = 1.3 + Math.sin(actionTime * 3) * 0.08;
    }

    built.update(dt);
    offeringMarkers.update(dt);
    built.updateLabels(camera);
    cameraRig.update(dt);
    sky.position.copy(camera.position);
    neon.update(dt, camera);
    renderer.info.reset();
    if (bloomActive && composer) composer.render(dt);
    else renderer.render(scene, camera);

    statFrames += 1;
    statTime += dt;
    if (statTime >= 0.5) {
      stats = {
        fps: statFrames / statTime,
        frameMs: (statTime / statFrames) * 1000,
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
      };
      statFrames = 0;
      statTime = 0;
      if (bloomActive && stats.fps > 0 && stats.fps < 52) {
        lowFpsWindows += 1;
        if (lowFpsWindows >= 4) {
          bloomActive = false;
          console.info("bloom auto-disabled to keep the frame rate");
        }
      } else if (bloomActive) {
        lowFpsWindows = 0;
      }
    }
  }

  function dispose() {
    cameraRig.dispose();
    offeringMarkers.dispose();
    neon.dispose();
    built.dispose();
    renderer.dispose();
    container.removeChild(renderer.domElement);
  }

  return {
    resize,
    update,
    dispose,
    setSnapshot,
    pushMotion,
    setNewsletter,
    setClock,
    setOfferings: offeringMarkers.setOfferings,
    setEditing: (value) => cameraRig.suspend(value),
    setLabelsVisible: built.setLabelsVisible,
    getCameraPosition: () => camera.position.clone(),
    setCameraPose: (position, target) => {
      if (position) {
        camera.position.set(position.x, position.y ?? camera.position.y, position.z);
      }
      if (target) cameraRig.lookAtPoint(target);
    },
    getStats: () => ({ ...stats }),
    getScene: () => scene,
    getCamera: () => camera,
    getRenderer: () => renderer,
    getBuilt: () => built,
    getNeon: () => neon,
    getManifest: () => manifest,
  };
}
