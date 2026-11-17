// World markers for offerings: a crystal for anything the creature kept, a
// smaller crystal plus a golden arrow for the visitor's own waiting offer.
// Kept markers persist because they come from the offering store, not the
// world manifest.
import * as THREE from "three";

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

export function createOfferingMarkers(scene) {
  const group = new THREE.Group();
  group.name = "offerings";
  scene.add(group);

  const items = new Map();
  let time = 0;

  function create(item) {
    const root = new THREE.Group();
    root.position.set(item.x, 0, item.z);

    const material = new THREE.MeshStandardMaterial({
      color: item.color,
      emissive: item.color,
      emissiveIntensity: 0.55,
      roughness: 0.3,
      metalness: 0.12,
    });
    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.17, 0),
      material,
    );
    crystal.position.y = 0.58;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.42, 22),
      new THREE.MeshBasicMaterial({
        color: item.color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.7,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.025;
    root.add(crystal, ring);

    let arrow = null;
    if (item.mine && item.state !== "kept") {
      arrow = new THREE.Mesh(
        new THREE.ConeGeometry(0.13, 0.32, 12),
        new THREE.MeshBasicMaterial({ color: 0xffc857 }),
      );
      arrow.rotation.x = Math.PI;
      arrow.position.y = 2.05;
      root.add(arrow);
    }

    group.add(root);
    return {
      root,
      crystal,
      ring,
      arrow,
      phase: Math.random() * Math.PI * 2,
      mine: Boolean(item.mine),
    };
  }

  function setOfferings(list = []) {
    const keep = new Set(list.map((item) => item.id));
    for (const [id, entry] of items) {
      if (keep.has(id)) continue;
      group.remove(entry.root);
      disposeObject(entry.root);
      items.delete(id);
    }
    for (const item of list) {
      let entry = items.get(item.id);
      if (!entry) {
        entry = create(item);
        items.set(item.id, entry);
      }
      entry.root.position.set(item.x, 0, item.z);
      entry.crystal.material.color.set(item.color);
      entry.crystal.material.emissive.set(item.color);
      entry.ring.material.color.set(item.color);
      entry.crystal.scale.setScalar(item.state === "kept" ? 1.3 : 1);
      entry.mine = Boolean(item.mine);
      if (entry.arrow) entry.arrow.visible = item.mine && item.state !== "kept";
    }
  }

  function update(dt) {
    time += dt;
    for (const entry of items.values()) {
      entry.crystal.rotation.y = time * 1.15 + entry.phase;
      entry.crystal.position.y = 0.58 + Math.sin(time * 2 + entry.phase) * 0.06;
      if (entry.arrow) {
        entry.arrow.position.y = 2.02 + Math.sin(time * 3 + entry.phase) * 0.09;
        entry.arrow.rotation.y = time * 1.6;
      }
    }
  }

  function dispose() {
    for (const entry of items.values()) disposeObject(entry.root);
    items.clear();
    scene.remove(group);
  }

  return { setOfferings, update, dispose };
}
