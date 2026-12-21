// Village houses (plan.md 19, HM-1): scenery read from the generator's
// layout, so no sim state, warmth, collision or save changes. The forge
// village has real shelter entities and is left alone.

import { genVillage } from "../rules/village-gen.ts";
import type { Rect } from "../rules/village-gen.ts";
import type { SimState } from "../sim/state.ts";
import type { Point } from "./iso.ts";
import { type Ctx, ell, line, poly } from "./paint.ts";

const NONE: readonly Rect[] = [];
const cache = new WeakMap<string[], readonly Rect[]>();

// House footprints of the map in view: the home village only, matched
// against the generator so other maps (forge, old island saves) get none.
export function homeHouses(state: SimState): readonly Rect[] {
  const rows = state.world.tiles;
  if (state.trip?.atForge) return NONE;
  let found = cache.get(rows);
  if (!found) {
    const made = genVillage(state.seed, state.world.width, state.world.height);
    found = made.rows.join("/") === rows.join("/") ? made.layout.houses : NONE;
    cache.set(rows, found);
  }
  return found;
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

// Sprite box in world units around the footprint middle.
const W = 60;
const H = 56;
const OX = 30;
const OY = 40;
const sprites = new Map<string, HTMLCanvasElement>();

export function drawHouse(x: Ctx, p: Point, s: number, bakeScale: number): void {
  const bake = Math.min(4, Math.max(1, bakeScale));
  const key = `${s.toFixed(2)}|${bake.toFixed(2)}`;
  let sprite = sprites.get(key);
  if (!sprite) {
    if (sprites.size > 8) sprites.clear();
    sprite = document.createElement("canvas");
    sprite.width = Math.ceil(W * s * bake);
    sprite.height = Math.ceil(H * s * bake);
    const sx = sprite.getContext("2d");
    if (!sx) { paintHouse(x, p, s); return; }
    sx.setTransform(bake, 0, 0, bake, 0, 0);
    paintHouse(sx, { x: OX * s, y: OY * s }, s);
    sprites.set(key, sprite);
  }
  x.drawImage(sprite, p.x - OX * s, p.y - OY * s, W * s, H * s);
}
