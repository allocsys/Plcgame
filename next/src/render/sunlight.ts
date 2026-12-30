// One sun for the whole picture: light falls from the north-west
// (top-left, matching the lit left faces and roof slopes the
// painters already use), so every cast shadow stretches to the
// south-east. Everything here is baked -- into the static terrain
// cache or a building/house sprite -- so a frame still costs one
// scene blit plus the dynamic people/fx, with no fullscreen blend
// and no change to adaptive resolution.

import type { Point } from "./iso.ts";
import { type Ctx, ell, line, poly } from "./paint.ts";

// Shadow cast direction in sprite units: east and a little south,
// flattened by the 2:1 iso projection.
export const SUN_CAST = { x: 0.34, y: 0.18 } as const;

// Warm lit-window palette, shared so every era glows the same amber.
export const WINDOW_WARM = "#ffb84d";
export const WINDOW_CORE = "#ffe3a1";
export const WINDOW_GLOW = "rgba(255,170,60,.28)";

// A cast shadow under something standing at (cx, by): a soft outer
// pool offset south-east of the footprint plus a darker contact
// core, replacing the old centred blob. rx/ry are the footprint
// radii in sprite units; lift (height of the thing) lengthens it.
export function sunShadow(
  x: Ctx, cx: number, by: number, s: number, rx: number, ry: number,
  alpha = 0.26, lift = 0,
): void {
  const cast = 1 + Math.min(lift, 12) * 0.015;
  const ox = (rx * SUN_CAST.x + lift * 0.35) * s;
  const oy = (ry * SUN_CAST.y + lift * 0.18) * s;
  ell(x, cx + ox, by + oy, rx * cast * s, ry * cast * s,
    `rgba(24,32,18,${(alpha * 0.55).toFixed(3)})`);
  ell(x, cx + ox * 0.55, by + oy * 0.55, rx * 0.82 * s, ry * 0.82 * s,
    `rgba(24,32,18,${alpha.toFixed(3)})`);
}

// A warm window: glow halo, amber pane, pale core where the lamp
// sits, and a dark frame line along the top edge. pts is the pane
// polygon in painter order; the halo is centred on it.
export function warmWindow(x: Ctx, pts: Point[], s: number): void {
  const cx = pts.reduce((sum, p) => sum + p.x, 0) / pts.length;
  const cy = pts.reduce((sum, p) => sum + p.y, 0) / pts.length;
  const rx = Math.max(...pts.map((p) => Math.abs(p.x - cx))) + 2.2 * s;
  const ry = Math.max(...pts.map((p) => Math.abs(p.y - cy))) + 2.2 * s;
  ell(x, cx, cy, rx, ry, WINDOW_GLOW);
  poly(x, pts, WINDOW_WARM);
  const core = pts.map((p) => ({
    x: cx + (p.x - cx) * 0.52,
    y: cy + (p.y - cy) * 0.52,
  }));
  poly(x, core, WINDOW_CORE);
  const top = pts[pts.length - 1] as Point;
  const next = pts[pts.length - 2] as Point;
  line(x, next, top, "rgba(74,50,32,.8)", 0.8 * s);
}

const mix = (a: Point, b: Point, f: number): Point =>
  ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });

// Texture rows across a roof slope: lines from the eave edge
// (eaveA-eaveB) up toward the ridge edge (ridgeA-ridgeB), so
// thatch, tile and slate read as courses, not flat colour. The
// sun catches each course: a pale line just above the shadow line.
export function roofRows(
  x: Ctx, eaveA: Point, eaveB: Point, ridgeA: Point, ridgeB: Point,
  s: number, shadow: string, rows = 3,
): void {
  for (let n = 1; n <= rows; n++) {
    const f = n / (rows + 1);
    line(x, mix(eaveA, ridgeA, f), mix(eaveB, ridgeB, f), shadow, 0.9 * s);
    line(x, mix(eaveA, ridgeA, f + 0.05), mix(eaveB, ridgeB, f + 0.05),
      "rgba(255,240,200,.20)", 0.7 * s);
  }
}

// Era props by a door, in the house painter's q() coordinates:
// 0 woodpile and barrel, 1 crates and a lantern, 2 flower box,
// lantern and barrels. Baked into the house sprite like the rest.
export function doorProps(
  x: Ctx, q: (dx: number, dy: number) => Point, s: number, era: number,
): void {
  const at = (dx: number, dy: number): Point => q(dx, dy);
  if (era <= 0) {
    // Woodpile: stacked log ends against the shaded wall.
    for (const [dx, dy] of [[-19, 2], [-15.5, 3.4], [-17.2, -0.6]] as const) {
      const p = at(dx, dy);
      ell(x, p.x, p.y, 2 * s, 1.5 * s, "#c9a86a");
      ell(x, p.x, p.y, 1.1 * s, 0.8 * s, "#a8844e");
    }
    const b = at(17, 3);
    poly(x, [at(15.2, 4.6), at(18.8, 4.6), at(18.4, -0.6), at(15.6, -0.6)], "#7d5836");
    line(x, at(15.4, 1.8), at(18.6, 1.8), "#4a3220", 0.8 * s);
    ell(x, b.x, b.y - 3.6 * s, 1.7 * s, 0.7 * s, "#96754e");
    return;
  }
  // Lantern on a bracket beside the door, lit in every later era.
  line(x, at(15, -6), at(17.4, -6.8), "#4a3220", 0.9 * s);
  const lamp = at(17.4, -4.6);
  ell(x, lamp.x, lamp.y, 3 * s, 3 * s, WINDOW_GLOW);
  poly(x, [at(16.2, -6.4), at(18.6, -6.4), at(18.2, -2.8), at(16.6, -2.8)], WINDOW_WARM);
  ell(x, lamp.x, lamp.y, 0.8 * s, 1.1 * s, WINDOW_CORE);
  if (era === 1) {
    poly(x, [at(-19, 4), at(-14.6, 5.6), at(-14.6, 1.4), at(-19, -0.2)], "#a9825a");
    line(x, at(-19, 1.8), at(-14.6, 3.4), "rgba(90,64,36,.6)", 0.8 * s);
    poly(x, [at(-18.2, -0.2), at(-15.2, 0.9), at(-15.2, -2.6), at(-18.2, -3.7)], "#8a6a44");
    return;
  }
  // Flower box under the lit window and a pair of barrels.
  poly(x, [at(-19.4, -5.4), at(-13.4, -8.4), at(-13.4, -6.6), at(-19.4, -3.6)], "#6e5136");
  for (const dx of [-18.4, -16.4, -14.4]) {
    const p = at(dx, -6.4 - (dx + 19.4) * 0.5);
    ell(x, p.x, p.y, 1.1 * s, 0.9 * s, dx === -16.4 ? "#e8a7c9" : "#c2543f");
    ell(x, p.x, p.y + 0.9 * s, 1.3 * s, 0.6 * s, "#4a7a42");
  }
  for (const dx of [19.5, 23]) {
    poly(x, [at(dx - 1.7, 5), at(dx + 1.7, 5), at(dx + 1.4, 0), at(dx - 1.4, 0)], "#7d5836");
    line(x, at(dx - 1.6, 2.4), at(dx + 1.6, 2.4), "#4a3220", 0.8 * s);
  }
}
