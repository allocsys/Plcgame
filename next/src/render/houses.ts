// Village houses (plan.md 19, HM-1): scenery read from the generator's
// layout, so no sim state, warmth, collision or save changes. The forge
// village has real shelter entities and is left alone.

import { genVillage } from "../rules/village-gen.ts";
import type { Rect, VillageLayout } from "../rules/village-gen.ts";
import type { SimState } from "../sim/state.ts";
import type { Point } from "./iso.ts";
import { type Ctx, ell, line, poly } from "./paint.ts";

const NONE: readonly Rect[] = [];
const cache = new WeakMap<string[], VillageLayout | null>();

// The layout of the map in view: the home village only, matched against
// the generator so other maps (forge, old island saves) get none.
export function homeLayout(state: SimState): VillageLayout | null {
  const rows = state.world.tiles;
  if (state.trip?.atForge) return null;
  let found = cache.get(rows);
  if (found === undefined) {
    const made = genVillage(state.seed, state.world.width, state.world.height);
    found = made.rows.join("/") === rows.join("/") ? made.layout : null;
    cache.set(rows, found);
  }
  return found;
}

export function homeHouses(state: SimState): readonly Rect[] {
  return homeLayout(state)?.houses ?? NONE;
}

// HM-3: the chapel stands on the first clear 2x2 patch beside the well.
const CHAPEL_SPOTS: readonly [number, number][] = [
  [-4, -4], [3, -4], [-5, -1], [4, -1], [-4, 3], [3, 3],
];

export function chapelPlot(rows: readonly string[], layout: VillageLayout): Rect | null {
  const { well, houses, fields } = layout;
  for (const [dx, dy] of CHAPEL_SPOTS) {
    const at: Rect = { x: well.x + dx, y: well.y + dy, w: 2, h: 2 };
    const open = [0, 1].every((a) => [0, 1].every((b) => {
      const code = rows[at.y + b]?.[at.x + a];
      return code === "G" || code === "S";
    }));
    const clear = [...houses, ...fields].every((o) =>
      at.x + at.w <= o.x || o.x + o.w <= at.x || at.y + at.h <= o.y || o.y + o.h <= at.y);
    if (open && clear) return at;
  }
  return null;
}

export interface Plot extends Rect {
  chapel?: boolean;
}

// Every scenery building of the home village in this era.
export function homeScenery(state: SimState): readonly Plot[] {
  const layout = homeLayout(state);
  if (!layout) return NONE;
  if (state.parasite.era.index < 1) return layout.houses;
  const chapel = chapelPlot(state.world.tiles, layout);
  return chapel ? [...layout.houses, { ...chapel, chapel: true }] : layout.houses;
}

// Early medieval: wattle walls under a steep thatch. p is the ground
// point at the middle of the 2x2 footprint.
export function paintHouse(x: Ctx, p: Point, s: number): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  const wall = 10;
  ell(x, p.x, p.y + 2 * s, 27 * s, 12 * s, "rgba(0,0,0,.28)");
  poly(x, [q(-22, 0), q(0, 11), q(0, 11 - wall), q(-22, -wall)], "#a9825a");
  poly(x, [q(0, 11), q(22, 0), q(22, -wall), q(0, 11 - wall)], "#8a6a44");
  for (const dx of [-17, -11, -5]) {
    const base = 11 + dx / 2;
    line(x, q(dx, base), q(dx, base - wall), "rgba(80,56,30,.55)", 0.9 * s);
  }
  poly(x, [q(8, 7), q(14, 4), q(14, -4), q(8, -1)], "#4a3220"); // door
  // thatch: back, front slope, then the end hip
  poly(x, [q(-25, -wall), q(0, -wall - 13), q(25, -wall), q(8, -27), q(-8, -35)], "#8f7440");
  poly(x, [q(-25, -wall), q(0, 13 - wall), q(8, -27), q(-8, -35)], "#c9a86a");
  poly(x, [q(0, 13 - wall), q(25, -wall), q(8, -27)], "#a8844e");
  for (const k of [0.25, 0.5, 0.75]) {
    line(x, q(-25 + 25 * k, -wall + 13 * k), q(-8 + 16 * k, -35 + 8 * k), "rgba(110,82,40,.5)", 0.8 * s);
  }
  line(x, q(-8, -35), q(8, -27), "#6f5a30", 2 * s);
}

// High medieval (HM-2): taller plaster walls in a timber frame under a
// steep tiled roof.
export function paintTimberHouse(x: Ctx, p: Point, s: number): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  const wall = 17;
  const beam = "#5a3d26";
  ell(x, p.x, p.y + 2 * s, 27 * s, 12 * s, "rgba(0,0,0,.28)");
  poly(x, [q(-21, 0), q(0, 10.5), q(0, 10.5 - wall), q(-21, -wall)], "#e3d6b8");
  poly(x, [q(0, 10.5), q(21, 0), q(21, -wall), q(0, 10.5 - wall)], "#c2b496");
  for (const dx of [-21, -14, -7, 0, 7, 14, 21]) {
    const base = 10.5 - Math.abs(dx) / 2;
    line(x, q(dx, base), q(dx, base - wall), beam, 1.2 * s);
  }
  for (const h of [0, 8.5, wall]) {
    line(x, q(-21, -h), q(0, 10.5 - h), beam, 1.2 * s);
    line(x, q(0, 10.5 - h), q(21, -h), beam, 1.2 * s);
  }
  line(x, q(-14, -5), q(-7, -5), beam, 1 * s); // braces
  line(x, q(-14, 3.5 - 8.5), q(-7, 7 - wall), beam, 1 * s);
  poly(x, [q(8, 6.5), q(13, 4), q(13, -5), q(8, -2.5)], "#4a3220"); // door
  poly(x, [q(-18, -10), q(-16, -9), q(-16, -13), q(-18, -14)], "#2b2a30"); // window
  poly(x, [q(-24, -wall), q(0, -wall - 12), q(24, -wall), q(7, -34), q(-7, -41)], "#7d3f30");
  poly(x, [q(-24, -wall), q(0, 12 - wall), q(7, -34), q(-7, -41)], "#b35a42");
  poly(x, [q(0, 12 - wall), q(24, -wall), q(7, -34)], "#984a37");
  for (const k of [0.25, 0.5, 0.75]) {
    line(x, q(-24 + 24 * k, -wall + 12 * k), q(-7 + 14 * k, -41 + 7 * k), "rgba(80,30,22,.5)", 0.8 * s);
  }
  line(x, q(-7, -41), q(7, -34), "#5d2c22", 2 * s);
}

// HM-3: a small stone chapel, one tall window and a cross on the gable.
export function paintChapel(x: Ctx, p: Point, s: number): void {
  const q = (dx: number, dy: number): Point => ({ x: p.x + dx * s, y: p.y + dy * s });
  const wall = 16;
  ell(x, p.x, p.y + 2 * s, 25 * s, 11 * s, "rgba(0,0,0,.28)");
  poly(x, [q(-18, 0), q(0, 9), q(0, 9 - wall), q(-9, -wall - 14), q(-18, -wall)], "#b9b4a8");
  poly(x, [q(0, 9), q(21, -1.5), q(21, -1.5 - wall), q(0, 9 - wall)], "#928d82");
  poly(x, [q(-12, 3), q(-6, 6), q(-6, -3), q(-9, -7), q(-12, -6)], "#4a3220"); // door
  poly(x, [q(9, -3), q(12, -4.5), q(12, -11), q(10.5, -12.5), q(9, -9.5)], "#2b2a30");
  poly(x, [q(-9, -wall - 14), q(12, -wall - 24), q(21, -wall - 1.5), q(0, 9 - wall)], "#5f6370");
  line(x, q(-18, -wall), q(-9, -wall - 14), "#6d685f", 1.4 * s);
  line(x, q(-9, -wall - 14), q(0, 9 - wall), "#6d685f", 1.4 * s);
  line(x, q(-9, -wall - 14), q(12, -wall - 24), "#454955", 2 * s);
  line(x, q(-9, -wall - 13), q(-9, -wall - 21), "#e3d6b8", 1.4 * s);
  line(x, q(-11.5, -wall - 18), q(-6.5, -wall - 18), "#e3d6b8", 1.4 * s);
}

// Sprite box in world units around the footprint middle.
const W = 60;
const H = 60;
const OX = 30;
const OY = 44;
const sprites = new Map<string, HTMLCanvasElement>();

export function drawHouse(
  x: Ctx, p: Point, s: number, bakeScale: number, era: number, chapel = false,
): void {
  const paint = chapel ? paintChapel : era >= 1 ? paintTimberHouse : paintHouse;
  const bake = Math.min(4, Math.max(1, bakeScale));
  const key = `${chapel ? "c" : era >= 1 ? 1 : 0}|${s.toFixed(2)}|${bake.toFixed(2)}`;
  let sprite = sprites.get(key);
  if (!sprite) {
    if (sprites.size > 8) sprites.clear();
    sprite = document.createElement("canvas");
    sprite.width = Math.ceil(W * s * bake);
    sprite.height = Math.ceil(H * s * bake);
    const sx = sprite.getContext("2d");
    if (!sx) { paint(x, p, s); return; }
    sx.setTransform(bake, 0, 0, bake, 0, 0);
    paint(sx, { x: OX * s, y: OY * s }, s);
    sprites.set(key, sprite);
  }
  x.drawImage(sprite, p.x - OX * s, p.y - OY * s, W * s, H * s);
}
