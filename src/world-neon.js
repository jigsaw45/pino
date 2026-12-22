// Neon Rain atmosphere layer: rain streaks, puddle ripples, the mirror pool's
// planar reflection, the canal, bridges, viaduct dressing, rail stairs, and the
// animated tram / swaying lantern strings. Kept separate from world-build.js so
// the manifest builder stays general.
import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

function boxGeometry(w, h, d, x, y, z, rotZ = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotZ) g.rotateZ(rotZ);
  g.translate(x, y, z);
  return g.toNonIndexed();
}

function makeRain(count) {
  const positions = [];
  const ends = [];
  const speeds = [];
  let seed = 9917;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i += 1) {
    const x = (rnd() - 0.5) * 70;
    const y = rnd() * 26;
    const z = (rnd() - 0.5) * 70;
    const speed = rnd();
    positions.push(x, y, z, x, y, z);
    ends.push(0, 1);
    speeds.push(speed, speed);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aEnd", new THREE.Float32BufferAttribute(ends, 1));
  geometry.setAttribute("aSpeed", new THREE.Float32BufferAttribute(speeds, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uWind: { value: 0.55 },
      uIntensity: { value: 1 },
    },
    vertexShader: `
      attribute float aEnd;
      attribute float aSpeed;
      uniform float uTime;
      uniform vec3 uCam;
      uniform float uWind;
      varying float vA;
      void main() {
        float span = 26.0;
        float fall = mod(position.y - uTime * (17.0 + aSpeed * 13.0), span);
        vec3 wp = vec3(
          position.x + uCam.x + fall * uWind * 0.14,
          fall + 0.15,
          position.z + uCam.z + fall * uWind * 0.05
        );
        wp += aEnd * vec3(uWind * 0.32, 0.62 + aSpeed * 0.55, 0.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        vA = (0.3 + aSpeed * 0.35) * (1.0 - smoothstep(20.0, 26.0, fall));
      }`,
    fragmentShader: `
      uniform float uIntensity;
      varying float vA;
      void main() {
        gl_FragColor = vec4(0.52, 0.68, 0.95, vA * 0.62 * uIntensity);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
  });
  const lines = new THREE.LineSegments(geometry, material);
  lines.frustumCulled = false;
  lines.renderOrder = 6;
  lines.name = "rain";
  return lines;
}

function makeRipples(zones, count) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vP;
      varying float vPhase;
      void main() {
        float phase = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);
        float p = fract(uTime * 0.55 + phase);
        float s = 0.16 + p * 1.05;
        vec3 wp = (instanceMatrix * vec4(position.x * s, 0.0, position.z * s, 1.0)).xyz;
        vUv = uv;
        vP = p;
        vPhase = phase;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vUv;
      varying float vP;
      varying float vPhase;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float ring = smoothstep(0.11, 0.0, abs(d - 0.74));
        float fade = sin(vP * 3.14159) * (0.15 + vPhase * 0.15);
        float a = ring * fade;
        if (a < 0.012) discard;
        gl_FragColor = vec4(0.55, 0.76, 1.0, a);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  let seed = 4421;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i += 1) {
    const z = zones[Math.floor(rnd() * zones.length)];
    dummy.position.set(
      z.x0 + rnd() * (z.x1 - z.x0),
      z.y,
      z.z0 + rnd() * (z.z1 - z.z0),
    );
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.name = "rain-ripples";
  return mesh;
}

// Soft additive light columns floating on the canal surface: enough to read
// as reflected neon without a second planar reflector.
function makeCanalStreaks() {
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  const defs = [
    [-74, 62.2, 1.1, 5.4, 0xffa050, 2.4],
    [-68, 63.0, 0.9, 4.6, 0x59e6ff, 0.9],
    [-62, 62.6, 1.3, 6.0, 0x59e6ff, 0.2],
    [-56, 61.8, 0.8, 4.4, 0xff5fd6, 1.9],
    [-50, 62.0, 1.1, 5.4, 0xff5fd6, 1.3],
    [-44, 63.0, 0.9, 4.8, 0xffa050, 3.4],
    [-38, 62.8, 1.3, 6.0, 0xffa050, 2.1],
    [-32, 61.9, 0.9, 4.6, 0x59e6ff, 4.2],
    [-26, 62.2, 1.1, 5.4, 0x59e6ff, 3.2],
    [-20, 63.1, 0.8, 4.4, 0xff5fd6, 0.5],
    [-14, 62.6, 1.2, 5.6, 0xff5fd6, 0.9],
    [-8, 61.9, 0.9, 4.6, 0xffa050, 5.1],
    [-2, 62.1, 1.0, 5.0, 0x59e6ff, 3.0],
    [4, 63.0, 0.8, 4.4, 0xff5fd6, 2.2],
    [9, 62.6, 1.2, 5.6, 0xffa050, 4.1],
    [16, 62.0, 0.9, 4.6, 0x59e6ff, 1.4],
    [22, 62.2, 1.0, 5.0, 0xff5fd6, 0.8],
    [28, 63.0, 0.8, 4.4, 0xffa050, 3.6],
    [34, 62.6, 1.2, 5.4, 0x59e6ff, 5.0],
    [40, 62.0, 0.9, 4.6, 0xff5fd6, 2.9],
    [46, 62.1, 1.1, 5.2, 0xffa050, 1.6],
    [52, 63.0, 0.8, 4.4, 0x59e6ff, 4.4],
    [58, 62.6, 1.2, 5.4, 0xff5fd6, 2.6],
    [64, 62.0, 0.9, 4.6, 0xffa050, 0.7],
    [70, 62.2, 1.0, 5.0, 0x59e6ff, 1.8],
  ];
  const group = new THREE.Group();
  group.name = "canal-streaks";
  const materials = [];
  for (const [x, z, w, len, color, phase] of defs) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(color) },
        uPhase: { value: phase },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uPhase;
        varying vec2 vUv;
        void main() {
          float x = (vUv.x - 0.5) * 2.0;
          float y = vUv.y;
          float band = sin(y * 20.0 - uTime * 1.8 + uPhase) * 0.5 + 0.5;
          float wob = x + sin(y * 9.0 + uTime * 1.1 + uPhase) * 0.16;
          float core = smoothstep(0.98, 0.0, abs(wob)) * smoothstep(0.0, 0.22, y) * smoothstep(1.0, 0.66, y);
          float a = core * core * (0.3 + 0.26 * band) * 0.55;
          gl_FragColor = vec4(uColor * a, a);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, -1.22, z);
    mesh.scale.set(w, 1, len);
    mesh.renderOrder = 3;
    group.add(mesh);
    materials.push(mat);
  }
  return { group, geo, materials };
}

export function createNeonRain(scene, manifest, built, options = {}) {
  const root = new THREE.Group();
  root.name = "neon-rain-fx";
  scene.add(root);
  const disposables = [];
  const low = options.quality === "low";
  let time = 0;

  // --- Mirror pool: planar reflection + dark water tint ------------------
  // The water sheet sits a few centimetres above the plaza floor (y=0.012)
  // inside a low stone rim, so the reflection plane never fights the floor.
  // clipBias must stay 0 here: with the stock 0.003 the oblique clip plane
  // leaves the nearby ground unclipped and the whole mirror renders the
  // underside of the plaza instead of the city.
  const mirror = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 26),
    new THREE.MeshBasicMaterial({
      color: 0x0a1a2c,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    }),
  );
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.set(-4, 0.052, 8);
  root.add(mirror);
  disposables.push(mirror.geometry, mirror.material);

  if (!low) {
    const reflector = new Reflector(new THREE.PlaneGeometry(30, 26), {
      textureWidth: 512,
      textureHeight: 512,
      color: 0x93a6bf,
      clipBias: 0,
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.set(-4, 0.045, 8);
    reflector.name = "mirror-reflector";
    root.add(reflector);
  }

  // Low wet-stone rim framing the pool (hides the sheet edge, reads as a
  // shallow flooded basin rather than a floating plane).
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x39414f,
    roughness: 0.55,
    metalness: 0.15,
  });
  const rimGeos = [
    boxGeometry(30.8, 0.12, 0.34, -4, 0.06, -5.15),
    boxGeometry(30.8, 0.12, 0.34, -4, 0.06, 21.15),
    boxGeometry(0.34, 0.12, 26.3, -19.15, 0.06, 8),
    boxGeometry(0.34, 0.12, 26.3, 11.15, 0.06, 8),
  ];
  const rim = new THREE.Mesh(mergeGeometries(rimGeos, false), rimMat);
  rim.name = "mirror-rim";
  root.add(rim);
  disposables.push(rim.geometry, rimMat, ...rimGeos);

  // --- Canal: glossy water sheet + stone walls + neon reflections --------
  // Unlit on purpose: a lit plane next to the zone point lights washes out
  // into a blown gold/white sheet. The dark sheet plus the additive streaks
  // and ripple rings reads as night water and stays cheap.
  const canal = new THREE.Mesh(
    new THREE.PlaneGeometry(160, 9.6),
    new THREE.MeshBasicMaterial({
      color: 0x0b2436,
      transparent: true,
      opacity: 0.9,
    }),
  );
  canal.rotation.x = -Math.PI / 2;
  canal.position.set(0, -1.26, 61);
  root.add(canal);
  disposables.push(canal.geometry, canal.material);

  const streaks = makeCanalStreaks();
  root.add(streaks.group);
  disposables.push(streaks.geo, ...streaks.materials);

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.88 });
  const wallGeos = [
    boxGeometry(160, 1.5, 0.4, 0, -0.65, 56.2),
    boxGeometry(160, 1.5, 0.4, 0, -0.65, 65.8),
  ];
  // Bank coping stones catch the light and frame the water.
  wallGeos.push(boxGeometry(160, 0.1, 0.62, 0, 0.06, 56.2));
  wallGeos.push(boxGeometry(160, 0.1, 0.62, 0, 0.08, 65.8));
  const walls = new THREE.Mesh(mergeGeometries(wallGeos, false), wallMat);
  root.add(walls);
  disposables.push(walls.geometry, wallMat, ...wallGeos);

  // Small glowing bollards trace both banks (skipping bridge mouths).
  const bollardPostGeos = [];
  const bollardWarmGeos = [];
  const bollardCyanGeos = [];
  for (const [z0, y0, warm] of [[55.35, 0, false], [66.7, 0.02, true]]) {
    for (let x = -74; x <= 74; x += 9.25) {
      if ([-51, 0, 48].some((bx) => Math.abs(x - bx) < 8.2)) continue;
      bollardPostGeos.push(boxGeometry(0.16, 0.62, 0.16, x, y0 + 0.31, z0));
      (warm ? bollardWarmGeos : bollardCyanGeos).push(
        boxGeometry(0.2, 0.22, 0.2, x, y0 + 0.7, z0),
      );
    }
  }
  const bollardPostMat = new THREE.MeshStandardMaterial({ color: 0x1d2430, roughness: 0.6, metalness: 0.4 });
  const bollardCyanMat = new THREE.MeshStandardMaterial({
    color: 0x0a2630,
    emissive: 0x43dcff,
    emissiveIntensity: 2.2,
    roughness: 0.4,
  });
  const bollardWarmMat = new THREE.MeshStandardMaterial({
    color: 0x2e2014,
    emissive: 0xffb45a,
    emissiveIntensity: 2.2,
    roughness: 0.4,
  });
  for (const [geos, material, name] of [
    [bollardPostGeos, bollardPostMat, "canal-bollard-posts"],
    [bollardCyanGeos, bollardCyanMat, "canal-bollard-cyan"],
    [bollardWarmGeos, bollardWarmMat, "canal-bollard-warm"],
  ]) {
    if (!geos.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), material);
    mesh.name = name;
    root.add(mesh);
    disposables.push(mesh.geometry, ...geos);
  }
  disposables.push(bollardPostMat, bollardCyanMat, bollardWarmMat);

  // Bridge decks: solid slabs spanning wall to wall so crossings never read
  // as floating planes.
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x333d4d, roughness: 0.88 });
  const slabGeos = [];
  for (const bx of [-51, 0, 48]) {
    slabGeos.push(boxGeometry(8.6, 1.42, 10.4, bx, -0.70, 61));
  }
  const slabs = new THREE.Mesh(mergeGeometries(slabGeos, false), concreteMat);
  root.add(slabs);
  disposables.push(slabs.geometry, ...slabGeos);

  // --- Railings: bridges, canal banks, deck edges, stair handrails -------
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x3a4658,
    roughness: 0.5,
    metalness: 0.5,
  });
  const railGeos = [];
  for (const bx of [-51, 0, 48]) {
    for (const side of [-1, 1]) {
      railGeos.push(boxGeometry(0.09, 0.09, 9.8, bx + side * 3.9, 0.82, 61));
      railGeos.push(boxGeometry(0.07, 0.07, 9.8, bx + side * 3.9, 0.48, 61));
      for (const z of [56.6, 58.8, 61, 63.2, 65.4]) {
        railGeos.push(boxGeometry(0.07, 0.82, 0.07, bx + side * 3.9, 0.42, z));
      }
    }
  }
  // Promenade railings along both canal banks, with gaps at the bridges.
  const bankRuns = [[-80, -55.6], [-46.4, -4.6], [4.6, 43.4], [52.6, 80]];
  for (const [z, baseY] of [[56.36, 0], [65.64, 0.02]]) {
    for (const [x0, x1] of bankRuns) {
      const len = x1 - x0;
      const cx = (x0 + x1) / 2;
      railGeos.push(boxGeometry(len, 0.09, 0.09, cx, baseY + 0.95, z));
      railGeos.push(boxGeometry(len, 0.07, 0.07, cx, baseY + 0.58, z));
      const postCountBank = Math.max(2, Math.round(len / 2.6));
      for (let i = 0; i <= postCountBank; i += 1) {
        const x = x0 + (len * i) / postCountBank;
        railGeos.push(boxGeometry(0.08, 0.95, 0.08, x, baseY + 0.48, z));
      }
    }
  }

  // --- Viaduct + rail stairs ---------------------------------------------
  const viaductMat = new THREE.MeshStandardMaterial({ color: 0x39455a, roughness: 0.82 });
  const viaductGeos = [boxGeometry(80.6, 0.5, 10.6, -16, 5.72, -39)];
  for (const x of [-54, -38, -22, -6, 10, 22]) {
    // portal-frame bents: two columns per pier plus a cross beam
    viaductGeos.push(boxGeometry(1.15, 5.55, 1.15, x, 2.78, -43.3));
    viaductGeos.push(boxGeometry(1.15, 5.55, 1.15, x, 2.78, -34.7));
    viaductGeos.push(boxGeometry(1.3, 0.55, 10.6, x, 5.35, -39));
  }
  const viaduct = new THREE.Mesh(mergeGeometries(viaductGeos, false), viaductMat);
  root.add(viaduct);
  disposables.push(viaduct.geometry, viaductMat, ...viaductGeos);

  // Neon strips under the deck edges: read as service lighting over the lane.
  const stripMat = new THREE.MeshStandardMaterial({
    color: 0x0b2832,
    emissive: 0x3fd8ff,
    emissiveIntensity: 2.0,
    roughness: 0.4,
  });
  const stripGeos = [
    boxGeometry(78, 0.07, 0.12, -16, 5.45, -43.6),
    boxGeometry(78, 0.07, 0.12, -16, 5.45, -34.4),
  ];
  const strips = new THREE.Mesh(mergeGeometries(stripGeos, false), stripMat);
  strips.name = "viaduct-strips";
  root.add(strips);
  disposables.push(strips.geometry, stripMat, ...stripGeos);

  // Exterior stairs from the lane up to the deck, one at each stair house.
  // The portals do the actual moving; the flights make the level change read.
  const stairGeos = [];
  function buildStair(topX, stepDir) {
    const stepRun = 0.66;
    const stepRise = 0.375;
    const steps = 16;
    const width = 2.3;
    const zc = -32.2;
    const run = steps * stepRun;
    for (let i = 0; i < steps; i += 1) {
      const xc = topX + stepDir * (i + 0.5) * stepRun;
      const h = 6 - i * stepRise;
      stairGeos.push(boxGeometry(stepRun, h, width, xc, h / 2, zc));
    }
    const landX = topX - stepDir * 0.65;
    stairGeos.push(boxGeometry(1.3, 0.32, 3.1, landX, 5.84, -32.75));
    // sloped stringer + handrails
    const slopeLen = Math.hypot(run, 6);
    const rotZ = Math.atan2(-6, stepDir * run);
    const midX = topX + stepDir * (run / 2);
    for (const z of [zc - width / 2 + 0.06, zc + width / 2 - 0.06]) {
      stairGeos.push(boxGeometry(slopeLen, 0.28, 0.16, midX, 2.9, z, rotZ));
      railGeos.push(boxGeometry(slopeLen, 0.09, 0.09, midX, 3.93, z, rotZ));
      railGeos.push(boxGeometry(slopeLen, 0.06, 0.06, midX, 3.5, z, rotZ));
      for (let i = 1; i < steps; i += 3) {
        const px = topX + stepDir * i * stepRun;
        const top = 6 - i * stepRise;
        railGeos.push(boxGeometry(0.07, 0.95, 0.07, px, top + 0.48, z));
      }
    }
    // support columns under the top of the flight
    stairGeos.push(boxGeometry(0.5, 4.2, 0.5, topX + stepDir * 0.4, 2.1, zc));
  }
  buildStair(-53, 1);
  buildStair(21, -1);

  // Deck edge rails, with openings where the stair landings join the deck.
  const deckRailRuns = [
    [-56, 24, -43.92],
    [-56, -54.5, -34.08],
    [-52.8, 20.8, -34.08],
    [22.5, 24, -34.08],
  ];
  for (const [x0, x1, z] of deckRailRuns) {
    const len = x1 - x0;
    const cx = (x0 + x1) / 2;
    railGeos.push(boxGeometry(len, 0.09, 0.09, cx, 6.95, z));
    railGeos.push(boxGeometry(len, 0.07, 0.07, cx, 6.55, z));
  }
  const rails = new THREE.Mesh(mergeGeometries(railGeos, false), railMat);
  rails.name = "neon-rails";
  root.add(rails);
  disposables.push(rails.geometry, ...railGeos);

  const stairs = new THREE.Mesh(mergeGeometries(stairGeos, false), concreteMat);
  stairs.name = "rail-stairs";
  root.add(stairs);
  disposables.push(stairs.geometry, ...stairGeos);

  const postGeo = new THREE.BoxGeometry(0.08, 0.92, 0.08);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x2a3342, roughness: 0.6, metalness: 0.4 });
  const postPositions = [];
  for (let i = 0; i < 28; i += 1) {
    const x = -55 + i * 2.9;
    postPositions.push([x, -43.92]);
    if ((x > -54.8 && x < -52.8) || (x > 20.6 && x < 22.7)) continue;
    postPositions.push([x, -34.08]);
  }
  const posts = new THREE.InstancedMesh(postGeo, postMat, postPositions.length);
  const dummy = new THREE.Object3D();
  postPositions.forEach(([x, z], index) => {
    dummy.position.set(x, 6.48, z);
    dummy.updateMatrix();
    posts.setMatrixAt(index, dummy.matrix);
  });
  posts.instanceMatrix.needsUpdate = true;
  posts.frustumCulled = false;
  posts.name = "deck-posts";
  root.add(posts);
  disposables.push(postGeo, postMat);

  // --- Rain + ripples ----------------------------------------------------
  const rain = makeRain(low ? 1100 : 2600);
  root.add(rain);
  disposables.push(rain.geometry, rain.material);
  const zones = [
    { x0: -19, x1: 11, z0: -5, z1: 21, y: 0.058 },
    { x0: -25, x1: 17, z0: 21, z1: 27, y: 0.03 },
    { x0: -74, x1: -25, z0: -2, z1: 12, y: 0.045 },
    { x0: -12, x1: 12, z0: -54, z1: -11, y: 0.045 },
    { x0: -58, x1: -34, z0: 20, z1: 44, y: 0.045 },
    { x0: -80, x1: 80, z0: 66, z1: 80, y: 0.055 },
    { x0: -80, x1: 80, z0: 56.4, z1: 65.6, y: -1.24 },
    { x0: -56, x1: 24, z0: -44, z1: -34, y: 6.03 },
  ];
  const ripples = makeRipples(zones, low ? 150 : 320);
  root.add(ripples);
  disposables.push(ripples.geometry, ripples.material);

  // --- Zone lights (a few real lights; the rest is emissive + bloom) ----
  const lights = [
    [0x59e6ff, 42, 34, -4, 7, 4],
    [0xff8a45, 22, 18, -65, 3, 5],
    [0x8f9cff, 16, 22, 0, 4.5, -22],
    [0xff4fd8, 24, 20, -12, 4, -38],
    [0x4fe6d0, 20, 18, 0, 4, -57],
    [0x54d8ff, 34, 34, 0, 6, 61],
    [0xffc46b, 20, 20, 28, 3, 68],
    [0xffb066, 18, 22, -34, 4, 70],
    [0xffb066, 15, 18, -46, 3.5, 34],
  ];
  if (!low) {
    for (const [color, intensity, dist, x, y, z] of lights) {
      const light = new THREE.PointLight(color, intensity, dist, 2);
      light.position.set(x, y, z);
      root.add(light);
    }
  }

  // --- Animated props: tram + swaying lantern strings -------------------
  const tramProp = (manifest.props || []).find((p) => p.anim === "tram");
  const tramHolder = tramProp ? built.propGroups.get(tramProp.id) : null;
  const swayHolders = [];
  for (const prop of manifest.props || []) {
    if (prop.anim === "sway") {
      const holder = built.propGroups.get(prop.id);
      if (holder) swayHolders.push({ holder, phase: (prop.at.x * 0.13 + prop.at.z * 0.07) % 6.28 });
    }
  }

  function update(dt, camera) {
    time += dt;
    rain.material.uniforms.uTime.value = time;
    if (camera) rain.material.uniforms.uCam.value.copy(camera.position);
    ripples.material.uniforms.uTime.value = time;
    for (const mat of streaks.materials) mat.uniforms.uTime.value = time;
    if (tramHolder) {
      const cycle = 40;
      const ph = (time % cycle) / cycle;
      let x = 13;
      if (ph >= 0.15 && ph < 0.5) x = 13 - ((ph - 0.15) / 0.35) * 59;
      else if (ph >= 0.5 && ph < 0.65) x = -46;
      else if (ph >= 0.65) x = -46 + ((ph - 0.65) / 0.35) * 59;
      tramHolder.position.x = x;
    }
    for (const { holder, phase } of swayHolders) {
      holder.rotation.z = Math.sin(time * 0.9 + phase) * 0.045;
    }
  }

  function dispose() {
    scene.remove(root);
    for (const d of disposables) d?.dispose?.();
  }

  return { root, update, dispose };
}
