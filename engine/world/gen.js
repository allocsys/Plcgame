// The island itself: terrain, generating a world from a seed, validating a stored
// world, and breadth-first paths over walkable tiles.
import { clamp, isInt, rollDie, seeded } from "../core/util.js";

// ---- World ----
export const TERRAIN = {
  G: { name: "grass", walk: true, cost: 1 },
  F: { name: "forest", walk: true, cost: 1 },
  S: { name: "sand", walk: true, cost: 1 },
  R: { name: "rocks", walk: true, cost: 2 },
  W: { name: "water", walk: false, cost: 1 },
  M: { name: "swamp", walk: true, cost: 2 },
  H: { name: "hills", walk: true, cost: 2 }
};

export const size = w => ({ w: w.rows[0].length, h: w.rows.length });

export const inside = (w, x, y) => isInt(x) && isInt(y) && y >= 0 && y < w.rows.length && x >= 0 && x < w.rows[0].length;

export const tile = (w, x, y) => inside(w, x, y) ? w.rows[y][x] : null;

export const walkable = (w, x, y) => !!TERRAIN[tile(w, x, y)]?.walk;

export const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export const neighbours = (w, x, y) => DIRS.map(([dx, dy]) => [x + dx, y + dy]).filter(([a, b]) => inside(w, a, b));

export const nearTile = (w, x, y, code) => neighbours(w, x, y).some(([a, b]) => tile(w, a, b) === code);

// Generate a w*h island: a lake near the centre with a sand shore, forests and rocky outcrops.
export function genWorld(seed, w = 24, h = 24) {
  const rng = seeded(seed);
  w = clamp(isInt(w) ? w : 24, 12, 48); h = clamp(isInt(h) ? h : 24, 12, 48);
  const g = Array.from({ length: h }, () => Array(w).fill("G"));
  const blob = (cx, cy, r, code, only) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - cx, y - cy) + (rng() - 0.5) * 1.4;
      if (d <= r && (!only || only.includes(g[y][x]))) g[y][x] = code;
    }
  };
  const mx = Math.floor(w / 2), my = Math.floor(h / 2);
  const lx = mx + rollDie(7, rng) - 4, ly = my + rollDie(7, rng) - 4;
  blob(lx, ly, 4.5, "S"); blob(lx, ly, 3, "W");
  for (let i = 0; i < 5; i++) blob(rollDie(w, rng) - 1, rollDie(h, rng) - 1, 2 + rng() * 2.5, "F", ["G"]);
  for (let i = 0; i < 3; i++) blob(rollDie(w, rng) - 1, rollDie(h, rng) - 1, 1.5 + rng() * 1.5, "R", ["G", "F"]);
  // Guarantee a forest and rocks exist, whatever the dice said.
  if (!g.some(r => r.includes("F"))) blob(2, 2, 3, "F", ["G"]);
  if (!g.some(r => r.includes("R"))) blob(w - 3, h - 3, 2, "R", ["G", "F"]);
  // Swamps and hills come after everything else, so they only take over open grass.
  for (let i = 0; i < 2; i++) blob(rollDie(w, rng) - 1, rollDie(h, rng) - 1, 1.6 + rng() * 1.4, "M", ["G"]);
  for (let i = 0; i < 3; i++) blob(rollDie(w, rng) - 1, rollDie(h, rng) - 1, 1.6 + rng() * 1.6, "H", ["G"]);
  // Start on dry land next to the lake shore if possible: the closest walkable tile to the lake.
  let best = null;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!TERRAIN[g[y][x]].walk || g[y][x] === "R") continue;
    const d = Math.hypot(x - lx, y - ly);
    if (d >= 6 && (!best || d < best.d)) best = { x, y, d };
  }
  best = best || { x: 0, y: 0 };
  const rows = g.map(r => r.join(""));
  return { rows, start: [best.x, best.y], seed: isInt(seed) ? seed : 1 };
}

// Check a stored world (also used when loading a save). Returns a safe world or null.
export function cleanWorld(v) {
  if (!v || !Array.isArray(v.rows) || !v.rows.length || v.rows.length > 48) return null;
  const w = v.rows[0]?.length;
  if (!isInt(w) || w < 4 || w > 48) return null;
  const rows = v.rows.map(r => typeof r === "string" && r.length === w && [...r].every(c => TERRAIN[c]) ? r : null);
  if (rows.includes(null)) return null;
  const s = Array.isArray(v.start) ? v.start : [0, 0];
  const start = walkable({ rows }, s[0], s[1]) ? [s[0], s[1]] : null;
  if (!start) return null;
  return { rows, start, seed: isInt(v.seed) ? v.seed : 1 };
}

// Shortest walkable path (breadth first). Returns the tiles after the start, or null if unreachable or too far.
export const MAX_PATH = 40;

export function findPath(w, x0, y0, x1, y1) {
  if (!inside(w, x0, y0) || !inside(w, x1, y1) || !walkable(w, x1, y1)) return null;
  if (x0 === x1 && y0 === y1) return [];
  const key = (x, y) => y * w.rows[0].length + x, prev = new Map([[key(x0, y0), null]]);
  let frontier = [[x0, y0]];
  while (frontier.length) {
    const next = [];
    for (const [x, y] of frontier) for (const [a, b] of neighbours(w, x, y)) {
      const k = key(a, b);
      if (prev.has(k) || !walkable(w, a, b)) continue;
      prev.set(k, [x, y]);
      if (a === x1 && b === y1) {
        const path = [];
        for (let c = [a, b]; c && !(c[0] === x0 && c[1] === y0); c = prev.get(key(c[0], c[1]))) path.unshift(c);
        return path.length <= MAX_PATH ? path : null;
      }
      next.push([a, b]);
    }
    frontier = next;
  }
  return null;
}
