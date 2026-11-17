// Drone camera. No avatar, no collision: the visitor flies and watches.
// Pointer lock on click, drag-to-look as a fallback, WASD/arrows, Q/E for
// height, shift to boost, wheel for base speed, L to lock onto the creature.
import { clampToWorld } from "./physics.js";

const LOOK_KEYS = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyQ",
  "KeyE",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
  "ControlLeft",
  "ShiftLeft",
  "ShiftRight",
]);

function lerpAngle(from, to, amount) {
  let delta = to - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta * amount;
}

export function createFreecam(camera, domElement, options = {}) {
  const world = options.world;
  const start = options.position || { x: 9, y: 6.5, z: 11 };
  const target = options.target || { x: 0, y: 1, z: 0 };
  const baseSpeed = Number(options.speed) || 7;
  const ceiling = Number(options.ceiling) || 26;
  const floor = Number(options.floor) || 0.6;
  const onInteract = options.onInteract || (() => {});

  camera.position.set(start.x, start.y, start.z);
  camera.rotation.order = "YXZ";

  const direction = {
    x: target.x - start.x,
    y: target.y - start.y,
    z: target.z - start.z,
  };
  const length = Math.hypot(direction.x, direction.y, direction.z) || 1;
  let yaw = Math.atan2(-direction.x / length, -direction.z / length);
  let pitch = Math.asin(direction.y / length);
  let speed = baseSpeed;
  let focus = null;
  let dragging = false;
  let suspended = false;

  const keys = new Set();

  function applyRotation() {
    pitch = Math.max(-1.45, Math.min(1.45, pitch));
    camera.rotation.set(pitch, yaw, 0, "YXZ");
  }

  function lookAtPoint(point) {
    if (!point) return;
    const dx = Number(point.x) - camera.position.x;
    const dy = Number(point.y ?? 1) - camera.position.y;
    const dz = Number(point.z) - camera.position.z;
    const length = Math.hypot(dx, dy, dz) || 1;
    yaw = Math.atan2(-dx / length, -dz / length);
    pitch = Math.asin(Math.max(-1, Math.min(1, dy / length)));
    applyRotation();
  }

  applyRotation();

  function isTyping(event) {
    const tag = event.target?.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || event.target?.isContentEditable;
  }

  function onKeyDown(event) {
    if (isTyping(event)) return;
    if (LOOK_KEYS.has(event.code)) event.preventDefault();
    keys.add(event.code);
    if (event.code === "KeyL") {
      focus = focus ? null : options.focusProvider?.() || null;
    }
    onInteract();
  }

  function onKeyUp(event) {
    keys.delete(event.code);
  }

  function onBlur() {
    keys.clear();
    dragging = false;
  }

  function onMouseMove(event) {
    if (!dragging && document.pointerLockElement !== domElement) return;
    yaw -= (event.movementX || 0) * 0.0024;
    pitch -= (event.movementY || 0) * 0.0024;
    applyRotation();
  }

  function onPointerDown(event) {
    if (suspended) {
      // In edit mode the left click belongs to the editor. Right-drag still
      // looks around so the camera can be aimed without a pointer lock.
      if (event.button === 2) dragging = true;
      return;
    }
    if (event.button !== 0) return;
    dragging = true;
    onInteract();
    if (domElement.requestPointerLock && !document.pointerLockElement) {
      try {
        const pending = domElement.requestPointerLock();
        if (pending?.catch) pending.catch(() => {});
      } catch {
        // Drag-look still works when pointer lock is unavailable.
      }
    }
  }

  function onPointerUp() {
    dragging = false;
  }

  function onWheel(event) {
    event.preventDefault();
    speed = Math.max(2, Math.min(30, speed * (event.deltaY > 0 ? 0.9 : 1.1)));
  }

  function onPointerLockChange() {
    if (document.pointerLockElement !== domElement) {
      keys.clear();
      dragging = false;
    }
  }

  function onContextMenu(event) {
    if (suspended) event.preventDefault();
  }

  domElement.addEventListener("pointerdown", onPointerDown);
  domElement.addEventListener("wheel", onWheel, { passive: false });
  domElement.addEventListener("contextmenu", onContextMenu);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("mousemove", onMouseMove);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  document.addEventListener("pointerlockchange", onPointerLockChange);

  function update(dt) {
    const forward = keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0;
    const back = keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0;
    const right = keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0;
    const left = keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0;
    const up = keys.has("KeyE") || keys.has("Space") ? 1 : 0;
    const down = keys.has("KeyQ") || keys.has("ControlLeft") ? 1 : 0;

    let mx = Math.sin(yaw) * (back - forward) + Math.cos(yaw) * (right - left);
    let mz = Math.cos(yaw) * (back - forward) - Math.sin(yaw) * (right - left);
    let my = up - down;
    const magnitude = Math.hypot(mx, my, mz);
    if (magnitude > 0) {
      const boost = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 3 : 1;
      const step = (speed * boost * dt) / magnitude;
      camera.position.x += mx * step;
      camera.position.z += mz * step;
      camera.position.y += my * step;
    }

    const spot = clampToWorld(world, camera.position.x, camera.position.z);
    camera.position.x = spot.x;
    camera.position.z = spot.z;
    camera.position.y = Math.max(floor, Math.min(ceiling, camera.position.y));

    if (focus) {
      const point = options.focusProvider?.() || focus;
      if (point) {
        const dx = point.x - camera.position.x;
        const dy = (point.y ?? 1) - camera.position.y;
        const dz = point.z - camera.position.z;
        const len = Math.hypot(dx, dy, dz) || 1;
        const wantYaw = Math.atan2(-dx / len, -dz / len);
        const wantPitch = Math.asin(Math.max(-1, Math.min(1, dy / len)));
        const amount = 1 - Math.exp(-8 * dt);
        yaw = lerpAngle(yaw, wantYaw, amount);
        pitch += (wantPitch - pitch) * amount;
        focus = point;
      }
    }
    applyRotation();
  }

  function dispose() {
    domElement.removeEventListener("pointerdown", onPointerDown);
    domElement.removeEventListener("wheel", onWheel);
    domElement.removeEventListener("contextmenu", onContextMenu);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("pointerlockchange", onPointerLockChange);
  }

  function suspend(value) {
    suspended = Boolean(value);
    keys.clear();
    dragging = false;
    if (suspended && document.pointerLockElement === domElement) {
      document.exitPointerLock?.();
    }
  }

  return {
    update,
    dispose,
    suspend,
    lookAtPoint,
    get speed() {
      return speed;
    },
    get focusing() {
      return Boolean(focus);
    },
  };
}
