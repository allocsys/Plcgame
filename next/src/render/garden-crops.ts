// What stands in a planted garden plot: leafy berry bushes (red berries once
// ripe) or, from the village mill (plan.md 16, rung 5), rows of grain (green
// while it grows, golden stalks with heavy ears once ripe).

import type { Point } from "./iso.ts";
import type { Ctx } from "./paint.ts";
import { ell, line } from "./paint.ts";

export interface CropLook {
  planted?: boolean;
  ripe?: boolean;
  grain?: boolean;
}

const BERRY_SPOTS: [number, number][] = [[-6, 0.6], [-2, -0.8], [2.4, -0.4], [6.4, 1], [-3.6, 2.6], [1.2, 3], [5.4, 3.4]];
const BERRIES: [number, number][] = [[-1.2, -1.8], [0.8, -2.6], [0, -1]];
const GRAIN_ROWS: [number, number][] = [[-7, 1], [-3.5, -0.6], [0, -1.8], [3.5, -0.6], [7, 1], [-5, 3.2], [-1.6, 2.2], [1.8, 2.2], [5.2, 3.2]];

function drawBerries(x: Ctx, p: Point, s: number, ripe: boolean): void {
  for (const [dx, dy] of BERRY_SPOTS) {
    ell(x, p.x + dx * s, p.y + (dy - 1.6) * s, 2.3 * s, 1.8 * s, ripe ? "#33703f" : "#4a8a4a");
    ell(x, p.x + (dx - 0.7) * s, p.y + (dy - 2.4) * s, 1.4 * s, 1.1 * s, ripe ? "#3d7f47" : "#5d9b52");
    if (ripe) {
      for (const [bx, by] of BERRIES) ell(x, p.x + (dx + bx) * s, p.y + (dy + by) * s, 0.62 * s, 0.62 * s, "#c94a5a");
    }
  }
}

function drawGrain(x: Ctx, p: Point, s: number, ripe: boolean): void {
  const stalk = ripe ? "#c9a443" : "#6fa34a";
  const ear = ripe ? "#e0b94c" : "#86b858";
  const height = ripe ? 5.6 : 3.4;
  for (const [dx, dy] of GRAIN_ROWS) {
    const base = { x: p.x + dx * s, y: p.y + (dy - 0.6) * s };
    line(x, base, { x: base.x + (ripe ? 0.5 : 0) * s, y: base.y - height * s }, stalk, 0.9 * s);
    ell(x, base.x + (ripe ? 0.5 : 0) * s, base.y - (height + 0.6) * s, 0.7 * s, (ripe ? 1.5 : 0.9) * s, ear);
  }
}

export function drawCrop(x: Ctx, p: Point, s: number, look: CropLook): void {
  if (!look.planted) return;
  if (look.grain) drawGrain(x, p, s, !!look.ripe);
  else drawBerries(x, p, s, !!look.ripe);
}
