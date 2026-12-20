// Island generation, ported line for line from the old engine/world/gen.js
// genWorld() plus the seeded() generator and rollDie()/clamp() helpers from
// engine/core/util.js (plan.md 8, S1-T3). The algorithm, the order of blobs
// and every random draw are unchanged, so the same seed gives the same
// island and the same start tile as the old game. A test compares the maps
// against the old engine for 20 fixed seeds.

import { TERRAIN } from "../../src/rules/terrain.ts";
import type { TerrainCode } from "../../src/rules/terrain.ts";

export interface GeneratedWorld {
  rows: string[];
  start: [number, number];
  seed: number;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

// Old seeded(): mulberry32 stream private to generation, so generating a
// world never advances the sim state's own PRNG.
function seeded(seed: number): () => number {
  let a = (Number.isInteger(seed) ? seed : 1) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rollDie(sides: number, rng: () => number): number {
  return 1 + Math.floor(rng() * sides);
}

// Generate a w*h island: a lake near the centre with a sand shore, forests
// and rocky outcrops. Defaults and clamping match the old genWorld().
export function genWorld(seed: number, w = 24, h = 24): GeneratedWorld {
  const rng = seeded(seed);
  const width = clamp(Number.isInteger(w) ? w : 24, 12, 48);
  const height = clamp(Number.isInteger(h) ? h : 24, 12, 48);
  const g: TerrainCode[][] = Array.from({ length: height }, () =>
    Array<TerrainCode>(width).fill("G"),
  );
  const blob = (cx: number, cy: number, r: number, code: TerrainCode, only?: TerrainCode[]): void => {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const d = Math.hypot(x - cx, y - cy) + (rng() - 0.5) * 1.4;
        if (d <= r && (!only || only.includes(g[y]?.[x] as TerrainCode))) {
          const row = g[y];
          if (row) row[x] = code;
        }
      }
    }
  };
  const mx = Math.floor(width / 2);
  const my = Math.floor(height / 2);
  const lx = mx + rollDie(7, rng) - 4;
  const ly = my + rollDie(7, rng) - 4;
  blob(lx, ly, 4.5, "S");
  blob(lx, ly, 3, "W");
  for (let i = 0; i < 5; i++) blob(rollDie(width, rng) - 1, rollDie(height, rng) - 1, 2 + rng() * 2.5, "F", ["G"]);
  for (let i = 0; i < 3; i++) blob(rollDie(width, rng) - 1, rollDie(height, rng) - 1, 1.5 + rng() * 1.5, "R", ["G", "F"]);
  // Guarantee a forest and rocks exist, whatever the dice said.
  if (!g.some((r) => r.includes("F"))) blob(2, 2, 3, "F", ["G"]);
  if (!g.some((r) => r.includes("R"))) blob(width - 3, height - 3, 2, "R", ["G", "F"]);
  // Swamps and hills come after everything else, so they only take over open grass.
  for (let i = 0; i < 2; i++) blob(rollDie(width, rng) - 1, rollDie(height, rng) - 1, 1.6 + rng() * 1.4, "M", ["G"]);
  for (let i = 0; i < 3; i++) blob(rollDie(width, rng) - 1, rollDie(height, rng) - 1, 1.6 + rng() * 1.6, "H", ["G"]);
  // Start on dry land next to the lake shore if possible: the closest
  // walkable, non-rock tile to the lake, at least 6 tiles away.
  let best: { x: number; y: number; d: number } | null = null;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const code = g[y]?.[x];
      if (code === undefined || !TERRAIN[code].walk || code === "R") continue;
      const d = Math.hypot(x - lx, y - ly);
      if (d >= 6 && (!best || d < best.d)) best = { x, y, d };
    }
  }
  const start = best ?? { x: 0, y: 0 };
  const rows = g.map((r) => r.join(""));
  return { rows, start: [start.x, start.y], seed: Number.isInteger(seed) ? seed : 1 };
}
