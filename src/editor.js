// In-page world editor. It is deliberately small: place a fallback asset, drag
// it, rotate/scale it, edit its tags and affordances, then save the manifest.
// Authored GLBs are still a Blender job; this is the placement tool.
import * as THREE from "three";
import { areaAt } from "./physics.js";
import { FALLBACK_NAMES } from "./world-manifest.js";
import { buildFallback } from "./world-build.js";

const SNAP = 0.25;
const AFFORDANCE_OPTIONS = ["inspect", "sit", "look", "reach"];

function cleanCopy(manifest) {
  const copy = JSON.parse(JSON.stringify(manifest));
  delete copy.tags;
  return copy;
}

function slug(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function newId(fallback, copy) {
  const used = new Set(copy.props.map((prop) => prop.id));
  let i = 1;
  while (i < 999) {
    const id = `${fallback}-${i}`;
    if (!used.has(id)) return id;
    i += 1;
  }
  return `${fallback}-${Date.now().toString(36).slice(-4)}`;
}

function defaultCollider(fallback) {
  if (["path", "puddle", "fence"].includes(fallback)) return { kind: "none" };
  return { kind: "circle", r: 0.4 };
}

export function startEditor({ world, manifest, view }) {
  const scene = world.getScene();
  const camera = world.getCamera();
  const renderer = world.getRenderer();
  const built = world.getBuilt();
  const copy = cleanCopy(manifest);

  world.setEditing(true);
  document.querySelector("#view-hint")?.remove();

  const grid = new THREE.GridHelper(32, 32, 0x5b7cfa, 0xcbd5e6);
  grid.position.y = 0.015;
  grid.material.opacity = 0.45;
  grid.material.transparent = true;
  scene.add(grid);

  const ui = document.createElement("div");
  ui.className = "editor-ui";
  view.appendChild(ui);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hitPoint = new THREE.Vector3();

  let selectedId = null;
  let selectedGroup = null;
  let outline = null;
  let dragging = false;
  let moved = false;
  let placing = true;
  let palette = "bench";
  let assets = FALLBACK_NAMES.map((name) => ({ name, kind: "fallback" }));
  const newGroups = new Map();
  let dirty = false;

  function props() {
    return copy.props;
  }

  function propById(id) {
    return props().find((prop) => prop.id === id) || null;
  }

  function groupFor(id) {
    return newGroups.get(id) || built.propGroups.get(id) || null;
  }

  function setStatus(text, kind = "") {
    const node = ui.querySelector("[data-editor-status]");
    if (!node) return;
    node.textContent = text;
    node.dataset.kind = kind;
  }

  function pointerFrom(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
  }

  function groundPoint(event) {
    pointerFrom(event);
    if (!raycaster.ray.intersectPlane(plane, hitPoint)) return null;
    return { x: Math.round(hitPoint.x / SNAP) * SNAP, z: Math.round(hitPoint.z / SNAP) * SNAP };
  }

  function pick(event) {
    pointerFrom(event);
    const hits = raycaster.intersectObjects(scene.children, true);
    for (const hit of hits) {
      const ids = hit.object.userData?.propIds;
      if (ids && hit.instanceId != null) return ids[hit.instanceId] ?? null;
      let node = hit.object;
      while (node) {
        if (node.userData?.propId) return node.userData.propId;
        node = node.parent;
      }
    }
    return null;
  }

  function select(id) {
    selectedId = id;
    selectedGroup = id ? groupFor(id) : null;
    if (outline) {
      scene.remove(outline);
      outline.geometry?.dispose?.();
      outline.material?.dispose?.();
      outline = null;
    }
    if (selectedGroup) {
      outline = new THREE.BoxHelper(selectedGroup, 0x5b7cfa);
      outline.material.depthTest = false;
      outline.material.transparent = true;
      scene.add(outline);
    }
    renderPanel();
  }

  function refreshOutline() {
    if (outline && selectedGroup) outline.setFromObject(selectedGroup);
  }

  function updateGroup(prop) {
    const group = groupFor(prop.id);
    if (group) {
      group.position.set(prop.at.x, 0, prop.at.z);
      group.rotation.y = prop.rotY || 0;
      group.scale.setScalar(prop.scale || 1);
    }
    built.setPropTransform?.(prop.id, prop);
    refreshOutline();
  }

  function applyToManifest(prop) {
    const target = propById(prop.id);
    if (!target) return;
    Object.assign(target, prop);
    updateGroup(target);
    dirty = true;
    renderPanel();
  }

  function addProp(asset, point) {
    if (!areaAt({ areas: copy.areas }, point.x, point.z)) {
      setStatus("that spot is outside the walkable area", "bad");
      return;
    }
    const isGlb = /\.glb$/i.test(asset);
    const base = asset.replace(/\.glb$/i, "");
    const fallback = isGlb ? "generic" : asset;
    const prop = {
      id: newId(slug(base) || "prop", copy),
      model: isGlb ? asset : null,
      fallback,
      at: point,
      rotY: 0,
      scale: 1,
      collider: defaultCollider(fallback),
      interact: { radius: 1.1, affordances: ["inspect"] },
      tags: [slug(base) || "prop"],
      label: isGlb ? base : fallback,
    };
    copy.props.push(prop);
    const group = buildFallback(fallback);
    group.position.set(point.x, 0, point.z);
    group.userData.propId = prop.id;
    scene.add(group);
    newGroups.set(prop.id, group);
    dirty = true;
    select(prop.id);
    setStatus(
      `${prop.id} placed${isGlb ? " (generic preview until reload)" : ""} — drag, R, [ ] or Delete`,
      "ok",
    );
  }

  function removeSelected() {
    if (!selectedId) return;
    const prop = propById(selectedId);
    if (!prop) return;
    const group = groupFor(selectedId);
    if (group) {
      group.visible = false;
      if (newGroups.has(selectedId)) {
        scene.remove(group);
        newGroups.delete(selectedId);
      }
    }
    built.setPropVisible?.(selectedId, false);
    copy.props = copy.props.filter((item) => item.id !== selectedId);
    dirty = true;
    select(null);
    setStatus("removed — save to apply", "ok");
  }

  function field(label, html) {
    return `<label class="editor-field"><span>${label}</span>${html}</label>`;
  }

  function renderPanel() {
    const prop = selectedId ? propById(selectedId) : null;
    ui.innerHTML = `
      <div class="editor-head">
        <b>World editor</b>
        <span class="chip" data-editor-mode>${placing ? "placing" : "selecting"}</span>
      </div>
      <p class="sub">Left click the ground to place. Click a prop to select. Drag to move. Right-drag to look.</p>
      <div class="row">
        <select data-editor-palette>
          ${assets
            .map(
              (asset) =>
                `<option value="${asset.name}" ${
                  asset.name === palette ? "selected" : ""
                }>${asset.name}${asset.kind === "glb" ? " · glb" : ""}</option>`,
            )
            .join("")}
        </select>
        <button class="btn" type="button" data-editor-place>Place</button>
      </div>
      ${
        prop
          ? `<div class="editor-inspector">
              ${field("id", `<input value="${prop.id}" readonly />`)}
              ${field(
                "tags",
                `<input value="${(prop.tags || []).join(", ")}" data-editor-tags />`,
              )}
              <div class="editor-affordances">
                ${AFFORDANCE_OPTIONS.map(
                  (name) => `<label><input type="checkbox" value="${name}" ${
                    prop.interact?.affordances?.includes(name) ? "checked" : ""
                  } data-editor-affordance /> ${name}</label>`,
                ).join("")}
              </div>
              <div class="row">
                ${field("collider", `<input type="number" min="0" step="0.05" value="${prop.collider?.kind === "circle" ? prop.collider.r : 0}" data-editor-collider />`)}
                ${field("rotation°", `<input type="number" step="15" value="${Math.round(((prop.rotY || 0) * 180) / Math.PI)}" data-editor-rot />`)}
                ${field("scale", `<input type="number" min="0.2" max="4" step="0.1" value="${prop.scale || 1}" data-editor-scale />`)}
              </div>
              ${field("interaction radius", `<input type="number" min="0.3" step="0.1" value="${prop.interact?.radius || 1.1}" data-editor-interact />`)}
              <div class="row">
                <button class="btn ghost" type="button" data-editor-delete>Delete</button>
              </div>
            </div>`
          : `<p class="sub">No prop selected.</p>`
      }
      <div class="row editor-actions">
        <button class="btn primary" type="button" data-editor-save>Save world</button>
        <button class="btn ghost" type="button" data-editor-revert>Revert</button>
      </div>
      <p class="sub" data-editor-status></p>
    `;
    bindPanel();
  }

  function bindPanel() {
    ui.querySelector("[data-editor-palette]")?.addEventListener("change", (event) => {
      palette = event.target.value;
    });
    ui.querySelector("[data-editor-place]")?.addEventListener("click", () => {
      placing = true;
      const mode = ui.querySelector("[data-editor-mode]");
      if (mode) mode.textContent = "placing";
      setStatus(`click the ground to place a ${palette}`, "ok");
    });
    ui.querySelector("[data-editor-delete]")?.addEventListener("click", removeSelected);
    ui.querySelector("[data-editor-revert]")?.addEventListener("click", () => location.reload());
    ui.querySelector("[data-editor-save]")?.addEventListener("click", save);

    const prop = selectedId ? propById(selectedId) : null;
    if (!prop) return;
    ui.querySelector("[data-editor-tags]")?.addEventListener("change", (event) => {
      prop.tags = String(event.target.value)
        .split(",")
        .map((value) => slug(value))
        .filter(Boolean);
      dirty = true;
      renderPanel();
    });
    for (const box of ui.querySelectorAll("[data-editor-affordance]")) {
      box.addEventListener("change", () => {
        const chosen = [...ui.querySelectorAll("[data-editor-affordance]")]
          .filter((item) => item.checked)
          .map((item) => item.value);
        prop.interact.affordances = chosen.length ? chosen : ["inspect"];
        dirty = true;
      });
    }
    ui.querySelector("[data-editor-collider]")?.addEventListener("change", (event) => {
      const r = Math.max(0, Number(event.target.value) || 0);
      prop.collider = r > 0 ? { kind: "circle", r } : { kind: "none" };
      dirty = true;
    });
    ui.querySelector("[data-editor-rot]")?.addEventListener("change", (event) => {
      prop.rotY = ((Number(event.target.value) || 0) * Math.PI) / 180;
      updateGroup(prop);
      dirty = true;
    });
    ui.querySelector("[data-editor-scale]")?.addEventListener("change", (event) => {
      prop.scale = Math.max(0.2, Math.min(4, Number(event.target.value) || 1));
      updateGroup(prop);
      dirty = true;
    });
    ui.querySelector("[data-editor-interact]")?.addEventListener("change", (event) => {
      prop.interact.radius = Math.max(0.3, Number(event.target.value) || 1.1);
      dirty = true;
    });
  }

  async function save() {
    setStatus("saving…");
    try {
      const res = await fetch("/api/admin/world", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ world: copy }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const problems = (data.problems || [data.error]).filter(Boolean);
        setStatus(problems.join(" · "), "bad");
        return;
      }
      setStatus("saved — reloading", "ok");
      setTimeout(() => location.reload(), 250);
    } catch (error) {
      setStatus(error.message, "bad");
    }
  }

  renderer.domElement.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    if (placing) {
      const point = groundPoint(event);
      if (point) addProp(palette, point);
      return;
    }
    const id = pick(event);
    if (!id) {
      select(null);
      return;
    }
    select(id);
    dragging = true;
    moved = false;
  });

  renderer.domElement.addEventListener("pointermove", (event) => {
    if (!dragging || !selectedId) return;
    const prop = propById(selectedId);
    const point = groundPoint(event);
    if (!prop || !point) return;
    prop.at = point;
    updateGroup(prop);
    moved = true;
    dirty = true;
  });

  window.addEventListener("pointerup", () => {
    if (dragging && moved) setStatus("moved — save to apply", "ok");
    dragging = false;
  });

  window.addEventListener("keydown", (event) => {
    const tag = event.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (event.code === "KeyP") {
      placing = !placing;
      const mode = ui.querySelector("[data-editor-mode]");
      if (mode) mode.textContent = placing ? "placing" : "selecting";
      return;
    }
    if (event.code === "Escape") {
      select(null);
      placing = false;
      return;
    }
    const prop = selectedId ? propById(selectedId) : null;
    if (!prop) return;
    if (event.code === "KeyR") {
      prop.rotY = (prop.rotY || 0) + Math.PI / 12;
      updateGroup(prop);
      dirty = true;
    } else if (event.code === "Delete" || event.code === "Backspace") {
      removeSelected();
    } else if (event.code === "BracketRight") {
      prop.scale = Math.min(4, (prop.scale || 1) * 1.1);
      updateGroup(prop);
      dirty = true;
    } else if (event.code === "BracketLeft") {
      prop.scale = Math.max(0.2, (prop.scale || 1) / 1.1);
      updateGroup(prop);
      dirty = true;
    }
  });

  renderPanel();
  setStatus("edit mode · changes are local until Save", "ok");

  fetch("/api/admin/assets")
    .then((res) => (res.ok ? res.json() : { assets: [] }))
    .then((data) => {
      const glbs = Array.isArray(data.assets) ? data.assets : [];
      if (!glbs.length) return;
      assets = [...FALLBACK_NAMES.map((name) => ({ name, kind: "fallback" })), ...glbs];
      renderPanel();
    })
    .catch(() => {});

  return {
    save,
    get manifest() {
      return copy;
    },
  };
}
