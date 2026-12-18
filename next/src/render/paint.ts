// Painter primitives, ported from the old view/iso/paint.js (S1-T6):
// terrain colours, shading, deterministic per-tile jitter, batched
// same-colour shapes, and where a tile's top sits. Shared by every render
// module. The old palette is kept exactly (plan.md 11.12).
import type { IsoView, Point } from "./iso.ts";
import { toScreen } from "./iso.ts";

export type Ctx = CanvasRenderingContext2D;

// Top colour, height above the water line (world px) and tree height
// marker per terrain code.
export interface TileLook {
  top: string;
  up: number;
  tree?: number;
}

export const LOOK: Record<string, TileLook> = {
  G: { top: "#4a7a42", up: 4 },
  F: { top: "#3a6340", up: 4, tree: 16 },
  S: { top: "#d9c084", up: 3 },
  R: { top: "#8b8d88", up: 11 },
  W: { top: "#2e6b9e", up: 0 },
  M: { top: "#55603e", up: 2 },
  H: { top: "#7a8a4a", up: 9 },
};
export const UNKNOWN: TileLook = { top: "#000000", up: 0 };

export function lookOf(code: string | undefined): TileLook {
  return (code !== undefined ? LOOK[code] : undefined) ?? UNKNOWN;
}

// Terrain code at a tile, or undefined off the grid.
export function codeAt(rows: string[], i: number, j: number): string | undefined {
  return rows[j]?.[i];
}

// Darken (f < 1) or lighten (f > 1) a #rrggbb colour. Anything else comes
// back unchanged.
const shadeCache = new Map<string, string>();

export function shade(hex: string, f: number): string {
  const key = hex + "|" + f.toFixed(3);
  const hit = shadeCache.get(key);
  if (hit) return hit;
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1] as string, 16);
  const c = (s: number): string =>
    Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f))).toString(16).padStart(2, "0");
  const out = "#" + [16, 8, 0].map(c).join("");
  if (shadeCache.size > 512) shadeCache.clear();
  shadeCache.set(key, out);
  return out;
}

// Small deterministic variation per tile (0..1), so neighbouring tiles
// differ a little without randomness.
export function jitter(i: number, j: number): number {
  const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

export function j2(i: number, j: number, k: number): number {
  return jitter(i * 3 + k * 17, j * 5 + k * 29);
}

export function poly(x: Ctx, pts: Point[], fill: string): void {
  x.beginPath();
  pts.forEach((p, k) => (k ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)));
  x.closePath();
  x.fillStyle = fill;
  x.fill();
}

export function ell(x: Ctx, cx: number, cy: number, rx: number, ry: number, fill: string): void {
  x.beginPath();
  x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  x.fillStyle = fill;
  x.fill();
}

export function line(x: Ctx, a: Point, b: Point, stroke: string, w: number): void {
  x.beginPath();
  x.moveTo(a.x, a.y);
  x.lineTo(b.x, b.y);
  x.strokeStyle = stroke;
  x.lineWidth = w;
  x.stroke();
}

// Batched same-colour shapes: one path, one fill or stroke, the identical
// picture for fewer canvas ops.
export function polys(x: Ctx, list: Point[][], fill: string): void {
  x.beginPath();
  for (const pts of list) {
    pts.forEach((p, k) => (k ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)));
    x.closePath();
  }
  x.fillStyle = fill;
  x.fill();
}

export function ells(x: Ctx, list: [number, number, number, number][], fill: string): void {
  x.beginPath();
  // ellipse() draws a line from the current point to its start, so without
  // a moveTo the batch is one polygon joining every ellipse: big pale wedges
  // that flicker as the shapes move (todo #18).
  for (const [cx, cy, rx, ry] of list) {
    x.moveTo(cx + rx, cy);
    x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  }
  x.fillStyle = fill;
  x.fill();
}

export function lines(x: Ctx, list: [Point, Point][], stroke: string, w: number): void {
  x.beginPath();
  for (const [a, b] of list) {
    x.moveTo(a.x, a.y);
    x.lineTo(b.x, b.y);
  }
  x.strokeStyle = stroke;
  x.lineWidth = w;
  x.stroke();
}

// Height of a tile's top above the water line, in world px.
export function up(rows: string[], i: number, j: number): number {
  return lookOf(codeAt(rows, i, j)).up;
}

// World-px centre of a tile's top face: where things standing on it sit.
export function spot(v: IsoView, rows: string[], i: number, j: number): Point {
  const p = toScreen(v, i + 0.5, j + 0.5);
  return { x: p.x, y: p.y - up(rows, i, j) };
}

// A point offset from p by (dx, dy) sprite units at scale s.
export function pt(p: Point, s: number, dx: number, dy: number): Point {
  return { x: p.x + dx * s, y: p.y + dy * s };
}

// Prebuilt sparkle colours by alpha step, so per-frame sparkle painting
// allocates no strings (S1-T9 allocation check / GC hitches).
const SPARKLE_STEPS = 32;
export const SPARKLE_COLORS: string[] = Array.from({ length: SPARKLE_STEPS + 1 }, (_, k) =>
  `rgba(190,225,250,${(k / SPARKLE_STEPS).toFixed(3)})`,
);
export function sparkleColor(alpha: number): string {
  const k = Math.max(0, Math.min(SPARKLE_STEPS, Math.round(alpha * SPARKLE_STEPS)));
  return SPARKLE_COLORS[k] as string;
}
