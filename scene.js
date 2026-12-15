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
// state = {seen:["x,y",...], x, y}. onLost fires if the GL context is lost so the caller can fall back to 2D.
function create(container, { grid, state, onLost }) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch { return null; }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const cv = renderer.domElement; cv.setAttribute("aria-hidden", "true");
  container.append(cv);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0f1a17, 8, 16);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
  const hemi = new THREE.HemisphereLight(0xaec6e8, 0x1d2620, 0.95); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffd9a0, 1.3); sun.position.set(-4, 7, 3); scene.add(sun);

  // Endless dark ground so the full-screen scene never shows void under the diorama.
  const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 32), mat(0x1a3324));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; scene.add(ground);
  const n = grid.length, off = (n - 1) / 2;
  const world = buildWorld(grid); scene.add(world);

  // Fog of war: a short dark slab over every tile that has not been seen yet; the tile itself is hidden while covered.
  const veils = new Map(), tiles = new Map();
  world.children.forEach(t => {
    const m = new THREE.MeshBasicMaterial({ color: 0x111c15, transparent: true, opacity: 0.94 });
    const v = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.34, 1.02), m);
    v.position.set(t.position.x, 0.17, t.position.z);
    const k = t.userData.x + "," + t.userData.y;
    v.userData.goal = 1; scene.add(v); veils.set(k, v); tiles.set(k, t);
  });

  // Player marker: lantern spirit with a ring and a warm light.
  const marker = new THREE.Group();
  const body = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.34, 6), mat(PAL.gold)); body.rotation.x = Math.PI; body.position.y = 0.52;
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe9a8 })); orb.position.y = 0.78;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.27, 24), new THREE.MeshBasicMaterial({ color: PAL.gold, transparent: true, opacity: 0.75, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.45;
  const lamp = new THREE.PointLight(0xffc870, 2.2, 3.4); lamp.position.y = 0.95;
  marker.add(body, orb, ring, lamp); scene.add(marker);

  // Camps: a small tent on the tile.
  const tents = new Map();
  const syncCamps = list => (list || []).forEach(k => {
    if (tents.has(k)) return;
    const [cx, cy] = k.split(",").map(Number), t = part(new THREE.ConeGeometry(0.13, 0.2, 4), PAL.roof, cx - off + 0.28, 0.24, cy - off + 0.28, Math.PI / 4);
    scene.add(t); tents.set(k, t);
  });
  // Night dims the daylight and warms the lantern.
  let nightCur = 0, nightGoal = 0;
  const light = n => { hemi.intensity = 0.95 - 0.5 * n; sun.intensity = 1.3 - 1.0 * n; lamp.distance = 3.4 + 1.2 * n; };
  const cur = { x: 0, z: 0 }, goal = { x: 0, z: 0 };
  function setState(s) {
    goal.x = s.x - off; goal.z = s.y - off; nightGoal = s.night ? 1 : 0; syncCamps(s.camps);
    const seen = new Set(s.seen);
    veils.forEach((v, k) => { v.userData.goal = seen.has(k) ? 0 : 1; });
  }
  setState(state);
  cur.x = goal.x; cur.z = goal.z; nightCur = nightGoal; light(nightCur);
  const syncVeils = () => veils.forEach((v, k) => { v.visible = v.material.opacity > 0.02; tiles.get(k).visible = v.material.opacity < 0.98; });
  veils.forEach(v => { v.material.opacity = v.userData.goal; });
  syncVeils();

  const resize = () => {
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize); ro.observe(container); resize();

  let raf = 0, last = performance.now(), active = true;
  const look = new THREE.Vector3();
  const tick = now => {
    raf = requestAnimationFrame(tick);
    if (document.hidden) { last = now; return; }
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const k = reduce ? 1 : 1 - Math.exp(-dt * 5);   // smooth travel; snaps when reduced motion is on
    cur.x += (goal.x - cur.x) * k; cur.z += (goal.z - cur.z) * k;
    const t = now / 1000, bob = reduce ? 0 : Math.sin(t * 2.2) * 0.04;
    marker.position.set(cur.x, bob, cur.z);
    if (!reduce) { ring.rotation.z = t * 0.8; ring.material.opacity = 0.55 + Math.sin(t * 3) * 0.2; lamp.intensity = 2.1 + Math.sin(t * 7) * 0.12; }
    nightCur += (nightGoal - nightCur) * (reduce ? 1 : 1 - Math.exp(-dt * 2)); light(nightCur);
    veils.forEach(v => {
      const g = v.userData.goal, o = v.material.opacity;
      v.material.opacity = reduce ? g : o + (g - o) * (1 - Math.exp(-dt * 4));
    });
    syncVeils();
    look.set(cur.x * 0.55, 0.2, cur.z * 0.55 + 1.5);
    camera.position.set(cur.x * 0.55, 7.4, cur.z * 0.55 + 6.0); camera.lookAt(look);
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(tick);

  // Pause the render loop while the map is hidden; snap to the current state when it comes back.
  function setActive(on) {
    if (on === active) return;
    active = on;
    if (!on) { cancelAnimationFrame(raf); raf = 0; return; }
    cur.x = goal.x; cur.z = goal.z; nightCur = nightGoal; light(nightCur);
    veils.forEach(v => { v.material.opacity = v.userData.goal; });
    last = performance.now(); raf = requestAnimationFrame(tick);
  }

  cv.addEventListener("webglcontextlost", e => { e.preventDefault(); cancelAnimationFrame(raf); onLost?.(); });
  return {
    update: setState, setActive,
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); renderer.dispose(); cv.remove(); }
  };
}

if (typeof window !== "undefined") {
  window.HollowScene = { create };
  window.dispatchEvent(new Event("hollowscene-ready"));
}
