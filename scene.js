// Procedural low-poly 3D diorama of the 6x6 map. No external assets.
// Exposes window.HollowScene.create(container, {grid}) in the browser; buildTile is exported for tests.
import * as THREE from "./vendor/three.module.min.js";

const PAL = {
  grass: 0x5d8c4a, forest: 0x2f5a3a, hill: 0x7a8a52, road: 0x8a6d46, stone: 0x6f6f68,
  rock: 0x58544e, water: 0x2a5d8f, wall: 0xc9b48a, roof: 0x8a3b2e, trunk: 0x5a3d26,
  leaf: 0x2a6b3c, tower: 0x4b4a55, dark: 0x0b0b0d, gold: 0xe8b04a
};
const mats = {};
const mat = c => mats[c] ||= new THREE.MeshLambertMaterial({ color: c, flatShading: true });

// Small seeded RNG so every tile looks the same on every load.
function rng(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }

function part(geo, color, x, y, z, ry = 0) {
  const m = new THREE.Mesh(geo, mat(color));
  m.position.set(x, y, z); m.rotation.y = ry; return m;
}
const base = (color, h = 0.12) => part(new THREE.BoxGeometry(0.98, h, 0.98), color, 0, h / 2, 0);

const BUILDERS = {
  V(g, r) { // village: three little houses
    g.add(base(PAL.grass));
    [[-0.25, -0.2], [0.22, -0.12], [0, 0.25]].forEach(([x, z], i) => {
      const w = 0.22 + r() * 0.06;
      g.add(part(new THREE.BoxGeometry(w, 0.16, w), PAL.wall, x, 0.2, z, r() * 0.6));
      g.add(part(new THREE.ConeGeometry(w * 0.85, 0.16, 4), PAL.roof, x, 0.36, z, Math.PI / 4 + i));
    });
  },
  R(g, r) { // old road
    g.add(base(PAL.grass));
    g.add(part(new THREE.BoxGeometry(0.34, 0.03, 1), PAL.road, 0, 0.135, 0, (r() - 0.5) * 0.3));
    g.add(part(new THREE.BoxGeometry(1, 0.03, 0.34), PAL.road, 0, 0.14, 0, (r() - 0.5) * 0.3));
  },
  F(g, r) { // whispering wood
    g.add(base(PAL.forest));
    for (let i = 0; i < 6; i++) {
      const x = (r() - 0.5) * 0.8, z = (r() - 0.5) * 0.8, h = 0.3 + r() * 0.25;
      g.add(part(new THREE.CylinderGeometry(0.03, 0.04, 0.12, 5), PAL.trunk, x, 0.18, z));
      g.add(part(new THREE.ConeGeometry(0.15 + r() * 0.05, h, 6), PAL.leaf, x, 0.24 + h / 2, z, r() * 3));
    }
  },
  H(g, r) { // windy hills
    g.add(base(PAL.hill));
    for (let i = 0; i < 2; i++) {
      const m = part(new THREE.IcosahedronGeometry(0.3 + r() * 0.1, 0), PAL.hill, (i - 0.5) * 0.4, 0.12, (r() - 0.5) * 0.4, r() * 3);
      m.scale.y = 0.7; g.add(m);
    }
  },
  M(g, r) { // sunken ruins
    g.add(base(PAL.stone));
    for (let i = 0; i < 5; i++) {
      const h = 0.1 + r() * 0.35;
      g.add(part(new THREE.CylinderGeometry(0.06, 0.07, h, 6), PAL.wall, -0.3 + (i % 3) * 0.3, 0.12 + h / 2, i < 3 ? -0.25 : 0.25));
    }
    g.add(part(new THREE.BoxGeometry(0.5, 0.18, 0.06), PAL.stone, 0, 0.21, 0.02, 0.2));
  },
  C(g, r) { // bone cave
    g.add(base(PAL.rock));
    const m = part(new THREE.IcosahedronGeometry(0.42, 0), PAL.rock, 0, 0.12, 0, r() * 3);
    m.scale.y = 0.75; g.add(m);
    g.add(part(new THREE.BoxGeometry(0.22, 0.2, 0.1), PAL.dark, 0, 0.22, 0.3));
  },
  W(g) { // black lake, sunk below the other tiles
    g.add(part(new THREE.BoxGeometry(0.98, 0.07, 0.98), PAL.water, 0, 0.035, 0));
  },
  T(g, r) { // hollow tower
    g.add(base(PAL.stone));
    g.add(part(new THREE.CylinderGeometry(0.16, 0.22, 0.9, 7), PAL.tower, 0, 0.57, 0));
    g.add(part(new THREE.CylinderGeometry(0.25, 0.2, 0.1, 7), PAL.tower, 0, 1.06, 0));
    g.add(part(new THREE.ConeGeometry(0.22, 0.3, 7), PAL.dark, 0, 1.26, 0));
    g.add(part(new THREE.SphereGeometry(0.04, 6, 4), PAL.gold, 0, 0.7, 0.16));
  }
};

export function buildTile(code, seed = 1) {
  const g = new THREE.Group();
  (BUILDERS[code] || BUILDERS.R)(g, rng(seed));
  return g;
}

export function buildWorld(grid) {
  const world = new THREE.Group(), n = grid.length, off = (n - 1) / 2;
  grid.forEach((row, y) => [...row].forEach((code, x) => {
    const t = buildTile(code, y * 31 + x * 17 + 7);
    t.position.set(x - off, 0, y - off);
    t.userData = { x, y, code };
    world.add(t);
  }));
  return world;
}

// Browser entry: renders the diorama into `container`. Returns {update, dispose}, or null if WebGL is unavailable.
function create(container, { grid }) {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { return null; }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  container.append(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 50);
  camera.position.set(0, 6.4, 6.6); camera.lookAt(0, 0, 0.2);
  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x2a3326, 1.1));
  const sun = new THREE.DirectionalLight(0xffe2b0, 1.6); sun.position.set(-4, 7, 3); scene.add(sun);
  const world = buildWorld(grid); scene.add(world);
  const resize = () => {
    const w = container.clientWidth || 240, h = container.clientHeight || 240;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.render(scene, camera);
  };
  const ro = new ResizeObserver(resize); ro.observe(container); resize();
  return {
    scene, camera, world, renderer, update() { renderer.render(scene, camera); },
    dispose() { ro.disconnect(); renderer.dispose(); renderer.domElement.remove(); }
  };
}

if (typeof window !== "undefined") window.HollowScene = { create };
