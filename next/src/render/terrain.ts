// Terrain painter (S1-T6): trees and tile detail, back to front.
// Deterministic in t; the static cache paints t=0 "static", skipping
// the water sparkle repainted per frame over the blit.
import { paintGround } from "./ground-marks.ts";
import type { Grove } from "./grove.ts";
import { BERRY_COUNT, treeSpotCount } from "./grove.ts";
import type { IsoView, Point } from "./iso.ts";
import { TW, diamond, order, pick, toScreen } from "./iso.ts";
import type { Ctx } from "./paint.ts";
import { codeAt, ell, j2, jitter, line, lookOf, poly, polys, shade, sparkleColor, up } from "./paint.ts";
import { sunShadow } from "./sunlight.ts";

// A pine: trunk, three layered skirts, a lit edge. Sway leans the crown.
function pine(x: Ctx, cx: number, by: number, s: number, jt: number, sway: number): void {
  sunShadow(x, cx, by + s, s, 6, 2, 0.24, 9);
  poly(x, [{ x: cx - 0.8 * s, y: by }, { x: cx + 0.8 * s, y: by }, { x: cx + 0.5 * s, y: by - 3.4 * s }, { x: cx - 0.5 * s, y: by - 3.4 * s }], "#5a3d26");
  const h = (13 + jt * 5) * s;
  const lean = sway * s;
  for (let k = 0; k < 3; k++) {
    const w = (6.4 - k * 1.7) * s;
    const y0 = by - (2.6 + k * 3.6) * s;
    const tip = { x: cx + (lean * (k + 1)) / 3, y: y0 - h * 0.42 };
    poly(x, [{ x: cx - w, y: y0 }, { x: cx + w, y: y0 }, tip], shade(k === 2 ? "#2f7040" : "#245233", 0.9 + jt * 0.25));
    poly(x, [{ x: cx, y: y0 }, { x: cx + w, y: y0 }, tip], shade("#357a46", 0.9 + jt * 0.25));
  }
}

// A round-canopy tree: trunk and three overlapping blobs with a highlight.
function leafy(x: Ctx, cx: number, by: number, s: number, jt: number, sway: number): void {
  sunShadow(x, cx, by + s, s, 6, 2, 0.24, 7);
  poly(x, [{ x: cx - 0.9 * s, y: by }, { x: cx + 0.9 * s, y: by }, { x: cx + 0.4 * s, y: by - 5 * s }, { x: cx - 0.4 * s, y: by - 5 * s }], "#6b4a2e");
  const r = (5.4 + jt * 1.6) * s;
  const cy = by - 8.6 * s;
  const dx = sway * s;
  ell(x, cx - r * 0.55 + dx, cy + r * 0.3, r * 0.72, r * 0.62, shade("#2c6038", 0.92 + jt * 0.2));
  ell(x, cx + r * 0.55 + dx, cy + r * 0.3, r * 0.72, r * 0.62, shade("#33703f", 0.92 + jt * 0.2));
  ell(x, cx + dx, cy - r * 0.25, r * 0.85, r * 0.78, shade("#3d7f47", 0.92 + jt * 0.2));
  ell(x, cx - r * 0.3 + dx, cy - r * 0.55, r * 0.38, r * 0.3, "rgba(190,230,160,.35)");
}

// A palm for the shore: curved trunk and drooping fronds that sway.
function palm(x: Ctx, cx: number, by: number, s: number, jt: number, sway: number): void {
  sunShadow(x, cx, by + s, s, 6, 2, 0.22, 11);
  const lean = (2 + jt * 2.4) * s;
  const topX = cx + lean;
  const topY = by - 15 * s;
  poly(x, [{ x: cx - s, y: by }, { x: cx + s, y: by }, { x: topX + 0.6 * s, y: topY }, { x: topX - 0.6 * s, y: topY }], "#8a6d46");
  for (let n = 0; n < 6; n++) {
    const a = (n / 6) * Math.PI * 2 + jt;
    const ex = topX + Math.cos(a) * 8.4 * s;
    const ey = topY + Math.abs(Math.sin(a)) * 3.4 * s + 1.6 * s + sway * s * Math.cos(a);
    poly(x, [{ x: topX, y: topY }, { x: (topX + ex) / 2, y: topY - 3.2 * s }, { x: ex, y: ey }], shade(n % 2 ? "#3d8a4a" : "#2f7040", 0.92 + jt * 0.2));
  }
  ell(x, topX - 1.2 * s, topY + 1.4 * s, 1.3 * s, 1.3 * s, "#6b4a2e");
  ell(x, topX + 1.2 * s, topY + 1.6 * s, 1.2 * s, 1.2 * s, "#7a5636");
}

// Berry bush (berries: how many of five are still on, WORLD-3).
function bush(x: Ctx, cx: number, by: number, s: number, jt: number, berries = BERRY_COUNT): void {
  sunShadow(x, cx, by + 0.6 * s, s, 5, 1.8, 0.2, 2);
  ell(x, cx - 2.4 * s, by - 2 * s, 3.2 * s, 2.6 * s, shade("#2c6038", 0.92 + jt * 0.2));
  ell(x, cx + 2.4 * s, by - 2 * s, 3.2 * s, 2.6 * s, shade("#33703f", 0.92 + jt * 0.2));
  ell(x, cx, by - 3.6 * s, 3.6 * s, 3 * s, shade("#3d7f47", 0.92 + jt * 0.2));
  for (let n = 0; n < Math.min(5, berries); n++) {
    ell(x, cx + (j2(n, jt * 91, 3) - 0.5) * 7 * s, by - (1.6 + j2(n, jt * 57, 8) * 3.6) * s, 0.62 * s, 0.62 * s, "#c94a5a");
  }
}

function mushrooms(x: Ctx, cx: number, by: number, s: number, jt: number): void {
  for (let n = 0; n < 3; n++) {
    const mx = cx + (n - 1) * 2.6 * s;
    const h = (2 + j2(n, jt * 71, 5) * 1.6) * s;
    poly(x, [{ x: mx - 0.55 * s, y: by }, { x: mx + 0.55 * s, y: by }, { x: mx + 0.4 * s, y: by - h }, { x: mx - 0.4 * s, y: by - h }], "#e8dcc4");
    ell(x, mx, by - h, 1.7 * s, s, n ? "#b98555" : "#c2543f");
    ell(x, mx - 0.6 * s, by - h - 0.3 * s, 0.4 * s, 0.3 * s, "rgba(255,245,225,.8)");
  }
}

function log(x: Ctx, cx: number, by: number, s: number, jt: number): void {
  sunShadow(x, cx, by + 0.8 * s, s, 8, 2.2, 0.22, 1);
  poly(x, [{ x: cx - 7.4 * s, y: by - 0.6 * s }, { x: cx + 6.4 * s, y: by - 2.4 * s }, { x: cx + 6.4 * s, y: by + 0.8 * s }, { x: cx - 7.4 * s, y: by + 2.4 * s }], "#6b4a2e");
  poly(x, [{ x: cx - 7.4 * s, y: by - 0.6 * s }, { x: cx + 6.4 * s, y: by - 2.4 * s }, { x: cx + 6.4 * s, y: by - 1.2 * s }, { x: cx - 7.4 * s, y: by + 0.6 * s }], "#7d5836");
  ell(x, cx + 6.4 * s, by - 0.8 * s, 1.5 * s, 1.7 * s, "#c9a86a");
  ell(x, cx + 6.4 * s, by - 0.8 * s, 0.8 * s, 0.95 * s, "#a8844e");
  if (jt > 0.5) ell(x, cx - 2 * s, by - 1.8 * s, 2.6 * s, 0.9 * s, "rgba(90,140,80,.65)"); // moss
}

// Moving sparkle on a water tile, repainted per frame over the blit.
export function drawSparkle(x: Ctx, v: IsoView, rows: string[], i: number, j: number, t: number): void {
  drawSparkles(x, v, rows, [[i, j]], t);
}

// All visible water sparkles in one path/fill (S3-T5 perf: a fill
// per glint was dozens of tiny raster ops a frame). One alpha for
// the batch; phase still moves each glint.
export function drawSparkles(
  x: Ctx, v: IsoView, rows: string[], tiles: [number, number][], t: number,
): void {
  const u = v.tw / TW;
  x.beginPath();
  let hasAny = false;
  for (const [i, j] of tiles) {
    const p = toScreen(v, i + 0.5, j + 0.5);
    const my = p.y - up(rows, i, j);
    for (let n = 0; n < 1; n++) {
      const ph = (t * 0.35 + j2(i, j, n)) % 1;
      const sx = p.x + (j2(i, j, n + 2) - 0.5) * 18 * u + ph * 6 * u;
      const sy = my + (j2(i, j, n + 6) - 0.5) * 7 * u;
      x.moveTo(sx + (2.6 - ph * 1.4) * u, sy);
      x.ellipse(sx, sy, (2.6 - ph * 1.4) * u, 0.8 * u, 0, 0, Math.PI * 2);
      hasAny = true;
    }
  }
  if (!hasAny) return;
  x.fillStyle = sparkleColor(0.3);
  x.fill();
}

const FLOWERS = ["#f2d06b", "#e8e4f2", "#e8a7c9", "#f29a6b"];

// Where the trees of a forest tile stand, in tile sprite units from the
// tile centre: x, y and scale. The felling animation uses the same spots.
export const TREE_SPOTS: readonly [number, number, number][] = [
  [-6, 1.5, 1], [5.5, 0.5, 0.85], [0, 3.4, 0.7],
];

// Centre of a tile's top face and the sprite unit there (what drawTile
// calls mx, my and u).
export function tileCentre(
  v: IsoView, rows: string[], i: number, j: number,
): { mx: number; my: number; u: number } {
  const d = diamond(i, j, v.tw, v.th);
  const v0 = toScreen(v, 0, 0);
  const lift = lookOf(codeAt(rows, i, j)).up;
  const d0 = d[0] as Point;
  const d1 = d[1] as Point;
  const d2 = d[2] as Point;
  const d3 = d[3] as Point;
  return { mx: (d1.x + d3.x) / 2 + v0.x, my: (d0.y + d2.y) / 2 + v0.y - lift, u: v.tw / TW };
}

// What is left of a felled tree.
function stump(x: Ctx, cx: number, by: number, s: number): void {
  sunShadow(x, cx, by + 0.6 * s, s, 4, 1.5, 0.18, 1);
  poly(x, [{ x: cx - 1.5 * s, y: by }, { x: cx + 1.5 * s, y: by }, { x: cx + 1.2 * s, y: by - 1.8 * s }, { x: cx - 1.2 * s, y: by - 1.8 * s }], "#5a3d26");
  ell(x, cx, by - 1.8 * s, 1.2 * s, 0.55 * s, "#c9a86a");
}

// One tree of a forest tile (spot n), mixed kinds so a forest is not a row
// of identical triangles. mx, my, u: the tile centre and sprite unit.
export function drawTreeSpot(
  x: Ctx, i: number, j: number, n: number, mx: number, my: number, u: number, t: number,
): void {
  const sway = Math.sin(t * 1.1 + i * 1.7 + j) * 0.8;
  const [dx, dy, sc] = TREE_SPOTS[n] as [number, number, number];
  const cx = mx + dx * u;
  const by = my + dy * u;
  const s = u * sc * (0.9 + j2(i, j, n + 13) * 0.25);
  const kind = j2(i, j, n + 21);
  const seed = j2(i, j, n + 31);
  if (kind > 0.93) { // a dead tree, all bare branches
    poly(x, [{ x: cx - 0.8 * s, y: by }, { x: cx + 0.8 * s, y: by }, { x: cx + 0.3 * s, y: by - 11 * s }, { x: cx - 0.3 * s, y: by - 11 * s }], "#7a7268");
    for (const [bx, byy] of [[-4.4, -8.6], [4.2, -9.8], [-3, -11.6], [2.8, -12.4]] as [number, number][]) {
      line(x, { x: cx, y: by + byy * s + 2.4 * s }, { x: cx + bx * s, y: by + byy * s }, "#7a7268", s);
    }
  } else if (kind > 0.84) { // one tree turning autumn colours
    sunShadow(x, cx, by + s, s, 6, 2, 0.24, 7);
    poly(x, [{ x: cx - 0.9 * s, y: by }, { x: cx + 0.9 * s, y: by }, { x: cx + 0.4 * s, y: by - 5 * s }, { x: cx - 0.4 * s, y: by - 5 * s }], "#6b4a2e");
    const r = 5.6 * s;
    const cy = by - 8.6 * s;
    ell(x, cx - r * 0.5, cy + r * 0.3, r * 0.72, r * 0.62, shade("#b86a34", 0.92 + seed * 0.2));
    ell(x, cx + r * 0.5, cy + r * 0.3, r * 0.72, r * 0.62, shade("#c97e3a", 0.92 + seed * 0.2));
    ell(x, cx, cy - r * 0.25, r * 0.85, r * 0.78, shade("#d99446", 0.92 + seed * 0.2));
  } else if (kind > 0.62) leafy(x, cx, by, s, seed, sway);
  else pine(x, cx, by, s, seed, sway);
}

// One tile: side faces (land only), then the top diamond, then its detail.
// t is seconds, for shimmer and sway. mode "static" paints the cacheable
// picture (t=0, no sparkle).
export function drawTile(
  x: Ctx, v: IsoView, rows: string[], i: number, j: number, t: number, mode?: "static",
  grove?: Grove,
): void {
  const k = codeAt(rows, i, j);
  const look = lookOf(k);
  const v0 = toScreen(v, 0, 0);
  const d = diamond(i, j, v.tw, v.th).map((p) => ({ x: p.x + v0.x, y: p.y + v0.y - look.up }));
  const d0 = d[0] as { x: number; y: number };
  const d1 = d[1] as { x: number; y: number };
  const d2 = d[2] as { x: number; y: number };
  const d3 = d[3] as { x: number; y: number };
  const jt = jitter(i, j);
  const top = shade(look.top, 0.96 + jt * 0.09);
  if (look.up > 0) {
    poly(x, [d3, d2, { x: d2.x, y: d2.y + look.up }, { x: d3.x, y: d3.y + look.up }], shade(look.top, 0.58));
    poly(x, [d2, d1, { x: d1.x, y: d1.y + look.up }, { x: d2.x, y: d2.y + look.up }], shade(look.top, 0.74));
  }
  poly(x, d, top);
  const mx = (d1.x + d3.x) / 2;
  const my = (d0.y + d2.y) / 2;
  const u = v.tw / TW;
  if (paintGround(x, rows, i, j, d, u)) return; // tilled, worn or cobbled: no wild detail
  // One sun (sunlight.ts): NW half warm-lit, SE half cool shade,
  // pale rim on the lit edges. Baked into the static cache.
  poly(x, [d0, d1, { x: mx, y: my }, d3], "rgba(255,240,190,.10)");
  poly(x, [d1, d2, d3, { x: mx, y: my }], "rgba(20,36,52,.10)");
  if (k !== "W") line(x, d3, d0, "rgba(255,246,210,.20)", 1 * u);
  if (k === "G") { // sunlit and shaded meadow patches, dry grass, clover
    ell(x, mx - 4 * u + (jt - 0.5) * 8 * u, my - 1.6 * u, 10 * u, 3.8 * u, "rgba(165,205,105,.16)");
    ell(x, mx + 5 * u, my + 2.2 * u, 9 * u, 3.4 * u, "rgba(26,62,34,.15)");
    if (jt > 0.72) ell(x, mx + (j2(i, j, 41) - 0.5) * 14 * u, my + (j2(i, j, 43) - 0.5) * 5 * u, 5.5 * u, 2 * u, "rgba(205,185,105,.20)");
    if (jt > 0.9) bush(x, mx - 5 * u, my + 2.4 * u, u * 0.9, jt, grove?.(i, j));
    else if (jt < 0.07) {
      for (let n = 0; n < 3; n++) {
        ell(x, mx + (n - 1) * 4.4 * u, my + (j2(i, j, n + 43) - 0.5) * 4 * u, (1.6 + j2(i, j, n + 47)) * u, 1.1 * u, "#8a8f93");
      }
    }
  }
  if (k === "G" || k === "F") { // grass: five blades a tile, one batched
    // fill per tone (static-baked; the direct-paint fallback stays cheap),
    // darker at the shaded south-east, sunlit tips to the north-west.
    const blades: { x: number; y: number }[][] = [];
    const tips: { x: number; y: number }[][] = [];
    for (let n = 0; n < 4; n++) {
      const gx = mx + (j2(i, j, n) - 0.5) * 21 * u;
      const gy = my + (j2(i, j, n + 7) - 0.5) * 7.5 * u;
      const sway = Math.sin(t * 1.6 + i + j + n) * 0.7 * u;
      const h = (3 + j2(i, j, n + 3) * 2.6) * u;
      blades.push([{ x: gx - 1.1 * u, y: gy }, { x: gx + 1.1 * u, y: gy }, { x: gx + sway, y: gy - h }]);
      tips.push([{ x: gx - 0.45 * u + sway * 0.6, y: gy - h * 0.62 },
        { x: gx + 0.45 * u + sway * 0.6, y: gy - h * 0.62 }, { x: gx + sway, y: gy - h }]);
    }
    polys(x, blades, shade("#4e8544", 0.9 + jt * 0.25));
    polys(x, tips, "rgba(190,225,140,.55)");
    if (k === "G" && jt > 0.35 && jt < 0.5) { // a clover patch
      for (let n = 0; n < 3; n++) {
        ell(x, mx - 6 * u + n * 2.4 * u, my + 2.6 * u - (n % 2) * 1.2 * u, 1.1 * u, 0.8 * u, "#6fae5a");
      }
    }
    if (k === "G" && jt > 0.82) {
      const fx = mx + (jt - 0.9) * 90 * u;
      const fy = my + (j2(i, j, 11) - 0.5) * 6 * u;
      ell(x, fx, fy, 1.5 * u, 1.2 * u, FLOWERS[Math.floor(jt * 40) % 4] as string);
      ell(x, fx, fy, 0.6 * u, 0.5 * u, "#c98a2e");
    }
  }
  if (k === "S") { // wet band where the sand meets water, speckles, a shell, the odd palm
    const nearWater = ([[0, -1], [1, 0], [0, 1], [-1, 0]] as [number, number][])
      .some(([a, b]) => codeAt(rows, i + a, j + b) === "W");
    if (nearWater) poly(x, [d3, d2, d1, { x: mx, y: my }], "rgba(160,125,75,.35)");
    for (let n = 0; n < 4; n++) {
      ell(x, mx + (j2(i, j, n) - 0.5) * 22 * u, my + (j2(i, j, n + 4) - 0.5) * 8 * u, 1.3 * u, 0.7 * u, shade("#c9ab6a", 0.9 + j2(i, j, n + 8) * 0.3));
    }
    if (jt > 0.86) ell(x, mx + 5 * u, my + u, 2 * u, 1.4 * u, "#f0e2cc");
    if (nearWater && jt > 0.62) palm(x, mx - 4 * u, my + 2 * u, u * 0.92, jt, Math.sin(t * 1.2 + i + j) * 0.9);
  }
  if (k === "W") { // depth by distance from land, moving sparkle, foam where the water meets land
    const shore = ([[0, -1], [1, 0], [0, 1], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]] as [number, number][])
      .some(([a, b]) => {
        const c = codeAt(rows, i + a, j + b);
        return c !== undefined && c !== "W";
      });
    if (shore) { // pale shallows where the water meets land
      const inset = d.map((pt) => ({ x: mx + (pt.x - mx) * 0.78, y: my + (pt.y - my) * 0.78 }));
      poly(x, d, "rgba(120,190,215,.20)");
      poly(x, inset, "rgba(30,90,140,.18)");
    } else { // deep water, darkest at the south-east
      poly(x, d, "rgba(8,34,72,.34)");
      ell(x, mx + 4 * u, my + 1.6 * u, 10 * u, 3.6 * u, "rgba(6,26,58,.28)");
    }
    // Baked sun-glints; moving sparkle still repaints per frame.
    for (let n = 0; n < 1; n++) {
      const gx = mx + (j2(i, j, n + 51) - 0.62) * 16 * u;
      const gy = my + (j2(i, j, n + 57) - 0.5) * 6 * u;
      ell(x, gx, gy, (2.6 - n * 0.8) * u, 0.7 * u, "rgba(255,240,190,.30)");
    }
    if (mode !== "static") drawSparkle(x, v, rows, i, j, t);
    const land = (a: number, b: number): boolean => {
      const c = codeAt(rows, a, b);
      return c !== undefined && c !== "W";
    };
    const foam = "rgba(235,248,255,.55)";
    const lace = "rgba(235,248,255,.28)";
    const edge = (a: { x: number; y: number }, b: { x: number; y: number }): void => {
      line(x, a, b, foam, 1.6 * u);
      const ia = { x: mx + (a.x - mx) * 0.82, y: my + (a.y - my) * 0.82 };
      const ib = { x: mx + (b.x - mx) * 0.82, y: my + (b.y - my) * 0.82 };
      line(x, ia, ib, lace, 1 * u); // second lace of foam inside the first
    };
    if (land(i, j - 1)) edge(d3, d0);
    if (land(i + 1, j)) edge(d0, d1);
    if (land(i, j + 1)) edge(d1, d2);
    if (land(i - 1, j)) edge(d2, d3);
  }
  if (k === "R") { // faceted crag, sun-cast shadow to the south-east
    sunShadow(x, mx, my + 2.4 * u, u, 11, 3.4, 0.26, 7);
    const px = mx + (jt - 0.5) * 4 * u;
    const py = my - (5 + jt * 3) * u;
    poly(x, [{ x: mx - 11 * u, y: my + 2 * u }, { x: px, y: py }, { x: mx, y: my + 2 * u }], shade("#76786f", 0.92 + jt * 0.16));
    poly(x, [{ x: mx, y: my + 2 * u }, { x: px, y: py }, { x: mx + 11 * u, y: my + 2 * u }], shade("#9a9c94", 0.92 + jt * 0.16));
    poly(x, [{ x: px - 3.4 * u, y: py + 2.6 * u }, { x: px, y: py }, { x: px + 3.4 * u, y: py + 2.6 * u }], "#c9cbc2");
    line(x, { x: px - 2 * u, y: py + 3 * u }, { x: mx - 5 * u, y: my + 1.6 * u }, "rgba(40,42,38,.45)", 0.8 * u);
  }
  if (k === "M") { // a puddle with a lily pad, and reeds
    ell(x, mx - 4 * u, my + u, 7 * u, 2.8 * u, "#33565e");
    ell(x, mx - 5 * u, my + 0.6 * u, 2.6 * u, 1.2 * u, "#4a7a4a");
    if (jt > 0.7) ell(x, mx - 5 * u, my + 0.2 * u, u, 0.8 * u, "#e8b7c9");
    for (const dx of [3, 6, 9]) {
      const sway = Math.sin(t * 1.4 + dx + i) * 0.8 * u;
      poly(x, [{ x: mx + dx * u - u, y: my + u }, { x: mx + dx * u + u, y: my + u }, { x: mx + dx * u + sway, y: my - (4.5 + jt * 4) * u }], "#8a8f4e");
    }
  }
  if (k === "H") { // a rounded hill with a lit slope and a contour line
    sunShadow(x, mx, my + 2.4 * u, u, 12, 3.6, 0.2, 6);
    const px = mx + (jt - 0.5) * 4 * u;
    const py = my - (6.5 + jt * 3) * u;
    poly(x, [{ x: mx - 12 * u, y: my + 2 * u }, { x: px, y: py }, { x: mx + u, y: my + 2 * u }], shade("#6d7c42", 0.95 + jt * 0.1));
    poly(x, [{ x: mx + u, y: my + 2 * u }, { x: px, y: py }, { x: mx + 12 * u, y: my + 2 * u }], shade("#8a9c54", 0.95 + jt * 0.1));
    line(x, { x: mx - 7 * u, y: my - 0.6 * u }, { x: mx + 7 * u, y: my - 0.6 * u }, "rgba(60,74,36,.4)", 0.9 * u);
  }
  if (look.tree) { // two or three trees, mixed kinds, so a forest is not a row of identical triangles
    const spots = treeSpotCount(jt);
    const left = grove?.(i, j) ?? spots;
    for (let n = 0; n < spots; n++) {
      if (n < left) drawTreeSpot(x, i, j, n, mx, my, u, t);
      else {
        const [dx, dy, sc] = TREE_SPOTS[n] as [number, number, number];
        stump(x, mx + dx * u, my + dy * u, u * sc);
      }
    }
    if (jt > 0.88) mushrooms(x, mx + 7 * u, my + 3.4 * u, u, jt);
    else if (jt < 0.08) log(x, mx, my + 3 * u, u, jt);
    else if (jt > 0.45 && jt < 0.55) bush(x, mx + 8 * u, my + 3 * u, u * 0.8, jt);
  }
}

export interface ViewportRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Paint every tile of rows, back to front. after(i, j), when given, runs
// right after each tile, so things standing on it are hidden by tiles drawn
// later (in front of it). vp, when given, culls tiles that cannot reach
// the visible rect, tall trees included in the margin.
export function drawTerrain(
  x: Ctx, v: IsoView, rows: string[],
  after?: (i: number, j: number) => void, t = 0, vp?: ViewportRect,
): void {
  const h = rows.length;
  const w = h ? (rows[0] as string).length : 0;
  for (const [i, j] of order(w, h)) {
    if (vp) {
      const cx = v.ox + ((i - j) * v.tw) / 2;
      const cy = v.oy + ((i + j + 1) * v.th) / 2;
      if (cx + v.tw < vp.x || cx - v.tw > vp.x + vp.width || cy + v.th * 1.5 < vp.y || cy - v.th * 2.5 > vp.y + vp.height) continue;
    }
    drawTile(x, v, rows, i, j, t);
    if (after) after(i, j);
  }
}

// Sparkle on the open sea beyond the island picture, in world space so
// it pans with the camera. A coarse jittered grid over the viewport;
// the island bands paint over the middle of it. The scene is opaque
// (sea baked in), so sparkle paints over it; glints stay off land.
export function drawSeaSparkle(
  x: Ctx, v: IsoView, rows: string[], vp: ViewportRect, t: number,
): void {
  const spacing = 64;
  const i0 = Math.floor(vp.x / spacing);
  const i1 = Math.ceil((vp.x + vp.width) / spacing);
  const j0 = Math.floor(vp.y / spacing);
  const j1 = Math.ceil((vp.y + vp.height) / spacing);
  x.beginPath();
  let hasAny = false;
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const ph = (t * 0.3 + jitter(i, j)) % 1;
      const sx = i * spacing + jitter(i * 3, j) * 26 + ph * 8;
      const sy = j * spacing + jitter(i, j * 3) * 26;
      const tile = pick(v, rows[0]?.length ?? 0, rows.length, sx, sy);
      if (tile && codeAt(rows, tile.i, tile.j) !== "W") continue;
      x.moveTo(sx + 3.2 - ph * 1.6, sy);
      x.ellipse(sx, sy, 3.2 - ph * 1.6, 1, 0, 0, Math.PI * 2);
      hasAny = true;
    }
  }
  if (!hasAny) return;
  x.fillStyle = sparkleColor(0.2);
  x.fill();
}
