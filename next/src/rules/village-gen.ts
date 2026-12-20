// Roman village generation (plan.md 16, VILLAGE-1). A second generator next
// to genWorld, drawn on the same seven terrain codes so the renderer, pathing
// and the static band cache need no change: road and yard = sand, fields and
// meadow = grass, woods = forest, the river = water with one sand ford, the
// mine mouth and quarry = rocks, the ridge = hills. It returns the rows, a
// start tile and a layout of the places the sim will turn into sites.
// Pure and deterministic: a private seeded stream, never the sim PRNG.

import type { TerrainCode } from "./terrain.ts";

export interface Spot {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VillageLayout {
  houses: Rect[]; // 2x2 footprints; houses[0] is the hero's own
  well: Spot;
  mine: Spot;
  cave: Spot;
  dock: Spot; // east bank of the river, where the barge ties up
  ford: Spot; // centre of the sand crossing
  fields: Rect[];
}

export interface GeneratedVillage {
  rows: string[];
  start: [number, number];
  seed: number;
  layout: VillageLayout;
}

export const VILLAGE_MIN = 32;
export const VILLAGE_MAX = 48;
export const VILLAGE_DEFAULT = 40;

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

// Same mulberry32 stream as genWorld, private to generation.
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

function size(n: number): number {
  return clamp(Number.isInteger(n) ? n : VILLAGE_DEFAULT, VILLAGE_MIN, VILLAGE_MAX);
}

// Generate a w*h village (32 to 48 a side, 40 by default).
export function genVillage(seed: number, w = VILLAGE_DEFAULT, h = VILLAGE_DEFAULT): GeneratedVillage {
  const rng = seeded(seed);
  const width = size(w);
  const height = size(h);
  const g: TerrainCode[][] = Array.from({ length: height }, () => Array<TerrainCode>(width).fill("G"));
  // Tiles the scatter passes (woods, swamp) must leave alone.
  const kept: boolean[][] = Array.from({ length: height }, () => Array<boolean>(width).fill(false));

  const put = (x: number, y: number, code: TerrainCode, keep = false): void => {
    const row = g[y];
    const flags = kept[y];
    if (!row || !flags || x < 0 || x >= width) return;
    row[x] = code;
    if (keep) flags[x] = true;
  };
  const at = (x: number, y: number): TerrainCode | undefined => g[y]?.[x];
  const free = (x: number, y: number): boolean => kept[y]?.[x] === false;

  // The ridge along the north edge, with a wavering foot.
  const ridgePhase = rng() * 6.28;
  const ridgeY = (x: number): number => Math.round(height * 0.2 + Math.sin(x * 0.35 + ridgePhase) * 1.5);
  for (let x = 0; x < width; x++) for (let y = 0; y < ridgeY(x); y++) put(x, y, "H", true);

  // The river down the west side: three tiles wide, wavering, with a ford
  // and a dock on its east bank. The west bank is a narrow strip.
  const riverPhase = rng() * 6.28;
  const riverX = (y: number): number => Math.round(4 + Math.sin(y * 0.3 + riverPhase) * 1.2);
  for (let y = 0; y < height; y++) {
    const rx = riverX(y);
    for (let x = rx - 1; x <= rx + 1; x++) put(x, y, "W", true);
  }
  const fordY = Math.round(height * 0.62) + rollDie(3, rng) - 2;
  for (let x = riverX(fordY) - 1; x <= riverX(fordY) + 1; x++) put(x, fordY, "S", true);
  const ford: Spot = { x: riverX(fordY), y: fordY };
  const dockY = Math.round(height * 0.3) + rollDie(3, rng) - 2;
  const dock: Spot = { x: riverX(dockY) + 2, y: dockY };
  put(dock.x, dock.y, "S", true);

  // The well at the heart of the village, on a sand yard.
  const cx = Math.round(width * 0.5) + rollDie(3, rng) - 2;
  const cy = Math.round(height * 0.55) + rollDie(3, rng) - 2;
  const well: Spot = { x: cx, y: cy };
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) if (Math.hypot(dx, dy) <= 2.5) put(cx + dx, cy + dy, "S", true);
  }

  // Houses in an arc across the north half, a gap of one tile between them.
  const houses: Rect[] = [];
  const minX = riverX(cy) + 5;
  const minY = Math.round(height * 0.2) + 3;
  const fits = (x: number, y: number): boolean => {
    if (x < minX || x > width - 4 || y < minY || y > height - 6) return false;
    if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) < 4.5) return false;
    return houses.every((o) => Math.abs(o.x - x) >= 3 || Math.abs(o.y - y) >= 3);
  };
  const count = 5 + rollDie(3, rng) - 1;
  const ring = Math.max(7, Math.round(Math.min(width, height) * 0.22));
  for (let i = 0; i < count; i++) {
    const base = ((-175 + (i * 170) / (count - 1)) * Math.PI) / 180;
    for (let attempt = 0; attempt < 40; attempt++) {
      const a = base + (rng() - 0.5) * 0.24;
      const r = ring + rng() * 2.5 + Math.max(0, attempt - 12) * 0.25;
      const x = Math.round(cx + Math.cos(a) * r) - 1;
      const y = Math.round(cy + Math.sin(a) * r) - 1;
      if (fits(x, y)) {
        houses.push({ x, y, w: 2, h: 2 });
        break;
      }
    }
  }
  // Never fewer than five: fall back to a scan around the well.
  for (let r = 6; houses.length < 5 && r < 16; r++) {
    for (let deg = 0; houses.length < 5 && deg < 360; deg += 15) {
      const a = (deg * Math.PI) / 180;
      const x = Math.round(cx + Math.cos(a) * r) - 1;
      const y = Math.round(cy + Math.sin(a) * r) - 1;
      if (fits(x, y)) houses.push({ x, y, w: 2, h: 2 });
    }
  }
  // The hero's house is the north-most one, so its door faces the well.
  let heroAt = 0;
  houses.forEach((o, i) => {
    if (o.y < (houses[heroAt]?.y ?? 0)) heroAt = i;
  });
  const hero = houses.splice(heroAt, 1)[0];
  if (hero) houses.unshift(hero);
  for (const o of houses) {
    for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 2; dx++) put(o.x + dx, o.y + dy, "S", true);
  }

  // The mine at the foot of the ridge, a quarry further east, the cave far
  // in the north-east corner of the hills.
  const mineX = Math.round(width * 0.32);
  const mine: Spot = { x: mineX, y: ridgeY(mineX) };
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) put(mine.x + dx, mine.y + dy, "R", true);
  const quarryX = Math.round(width * 0.62);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) put(quarryX + dx, ridgeY(quarryX) + dy, "R", true);
  const cave: Spot = { x: width - 6 + rollDie(3, rng) - 2, y: 3 + rollDie(2, rng) };
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) if (Math.hypot(dx, dy) <= 2.5) put(cave.x + dx, cave.y + dy, "H", true);
  }

  // Dirt roads: well to ford, to the mine, and from every door to the well.
  const road = (from: Spot, to: Spot): void => {
    let { x, y } = from;
    const horizontalFirst = rng() < 0.5;
    const walkX = (): void => {
      while (x !== to.x) {
        x += Math.sign(to.x - x);
        if (at(x, y) !== "W") put(x, y, "S", true);
      }
    };
    const walkY = (): void => {
      while (y !== to.y) {
        y += Math.sign(to.y - y);
        if (at(x, y) !== "W") put(x, y, "S", true);
      }
    };
    if (horizontalFirst) {
      walkX();
      walkY();
    } else {
      walkY();
      walkX();
    }
  };
  road(well, { x: riverX(fordY) + 2, y: fordY });
  road(well, { x: mine.x, y: mine.y + 2 });
  for (const o of houses) road({ x: o.x, y: o.y + 2 }, well);

  // Fields south of the houses.
  const fields: Rect[] = [];
  for (const dx of [-12, -3, 6]) {
    const x = clamp(cx + dx, riverX(cy) + 5, width - 8);
    const y = clamp(cy + 4 + rollDie(2, rng), minY, height - 6);
    fields.push({ x, y, w: 6, h: 4 });
    for (let yy = y; yy < y + 4; yy++) for (let xx = x; xx < x + 6; xx++) if (at(xx, yy) === "G") put(xx, yy, "G", true);
  }

  // Woods and a little swamp, only on open grass.
  const scatter = (bx: number, by: number, r: number, code: TerrainCode): void => {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const d = Math.hypot(x - bx, y - by) + (rng() - 0.5) * 1.4;
        if (d <= r && at(x, y) === "G" && free(x, y)) put(x, y, code);
      }
    }
  };
  scatter(width - 5, height - 6, 4.5, "F");
  scatter(width - 4, Math.round(height * 0.45), 3.5, "F");
  scatter(Math.round(width * 0.3), height - 4, 4, "F");
  scatter(Math.round(width * 0.55), height - 3, 3, "F");
  scatter(riverX(height - 6) + 5, Math.round(height * 0.8), 2.5, "F");
  for (let i = 0; i < 4; i++) scatter(rollDie(width, rng) - 1, rollDie(height, rng) - 1, 1.5 + rng() * 1.5, "F");
  scatter(riverX(height - 4) + 3, height - 4, 2, "M");

  const door = houses[0] ?? { x: cx, y: cy - 4, w: 2, h: 2 };
  const start: [number, number] = [door.x, door.y + 2];
  return {
    rows: g.map((r) => r.join("")),
    start,
    seed: Number.isInteger(seed) ? seed : 1,
    layout: { houses, well, mine, cave, dock, ford, fields },
  };
}
