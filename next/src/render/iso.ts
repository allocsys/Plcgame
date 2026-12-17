// Isometric math and camera, ported from the old view/iso/iso.js (S1-T6,
// plan.md 12.6): grid <-> screen projection, tile diamonds, draw order,
// picking and the follow/manual camera. Pure functions, no DOM, no canvas.
// Grid coordinates are in tile units: tile (i, j) covers [i, i+1) x [j, j+1),
// i to the right and j down. Floats are fine, so a walking hero can be
// placed between two tiles. World pixels are the unzoomed picture the old
// painter drew; a Camera maps world px to viewport (CSS) px as
// screen = world * zoom + (tx, ty).

export const TW = 32; // tile diamond width in world px
export const TH = 16; // tile diamond height in world px (2:1)

export interface Point {
  x: number;
  y: number;
}

export interface GridPoint {
  i: number;
  j: number;
}

// The world picture geometry for a w x h grid (old Iso.view).
export interface IsoView {
  tw: number;
  th: number;
  ox: number;
  oy: number;
  width: number;
  height: number;
}

export interface ViewOptions {
  tw?: number;
  th?: number;
  pad?: number;
  lift?: number;
  depth?: number;
}

export interface Camera {
  zoom: number;
  tx: number;
  ty: number;
}

// Screen position of a grid point, relative to the grid corner (0,0).
// The i axis runs down-right, the j axis down-left.
export function project(i: number, j: number, tw: number = TW, th: number = TH): Point {
  return { x: ((i - j) * tw) / 2, y: ((i + j) * th) / 2 };
}

// Inverse of project: the grid point (floats) under a screen position
// relative to the grid corner.
export function unproject(x: number, y: number, tw: number = TW, th: number = TH): GridPoint {
  return { i: x / tw + y / th, j: y / th - x / tw };
}

// The four corners of tile (i, j): top, right, bottom, left.
export function diamond(i: number, j: number, tw: number = TW, th: number = TH): Point[] {
  return [project(i, j, tw, th), project(i + 1, j, tw, th), project(i + 1, j + 1, tw, th), project(i, j + 1, tw, th)];
}

// Screen centre of tile (i, j).
export function center(i: number, j: number, tw: number = TW, th: number = TH): Point {
  return project(i + 0.5, j + 0.5, tw, th);
}

// Canvas size and the origin offset for a w x h grid. lift leaves room above
// for tall things (trees, the hero), depth below for tile sides.
export function view(w: number, h: number, o: ViewOptions = {}): IsoView {
  const tw = o.tw || TW;
  const th = o.th || TH;
  const pad = o.pad ?? 8;
  const lift = o.lift ?? 0;
  const depth = o.depth ?? 0;
  return {
    tw,
    th,
    ox: (h * tw) / 2 + pad,
    oy: pad + lift,
    width: Math.ceil(((w + h) * tw) / 2 + 2 * pad),
    height: Math.ceil(((w + h) * th) / 2 + 2 * pad + lift + depth),
  };
}

// Grid point to world pixel for a given view.
export function toScreen(v: IsoView, i: number, j: number): Point {
  const p = project(i, j, v.tw, v.th);
  return { x: p.x + v.ox, y: p.y + v.oy };
}

// World pixel to the tile under it, or null when it is off the w x h grid.
export function pick(v: IsoView, w: number, h: number, px: number, py: number): GridPoint | null {
  const g = unproject(px - v.ox, py - v.oy, v.tw, v.th);
  const i = Math.floor(g.i);
  const j = Math.floor(g.j);
  return i >= 0 && j >= 0 && i < w && j < h ? { i, j } : null;
}

// Back-to-front draw order (painter's algorithm): by i+j, then by i.
export function order(w: number, h: number): [number, number][] {
  const out: [number, number][] = [];
  for (let s = 0; s <= w + h - 2; s++) {
    for (let i = Math.max(0, s - h + 1); i <= Math.min(w - 1, s); i++) out.push([i, s - i]);
  }
  return out;
}

// Point at position t along a trail: t = 0 is the first point, t = n-1 the
// last, in between is a straight blend. Out-of-range t is clamped.
export function along(pts: [number, number][], t: number): Point | null {
  const n = pts.length;
  if (!n) return null;
  const first = pts[0] as [number, number];
  if (n === 1) return { x: first[0], y: first[1] };
  const u = Math.max(0, Math.min(n - 1, Number.isFinite(t) ? t : 0));
  const k = Math.min(Math.floor(u), n - 2);
  const f = u - k;
  const a = pts[k] as [number, number];
  const b = pts[k + 1] as [number, number];
  return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f };
}

// ---- Camera: show a world picture (ww x wh px) through a viewport ----

export interface ZoomOptions {
  max?: number;
  target?: number;
}

// How far to zoom: as close as the viewport width allows (about `target`
// world px across), never so far out that the map leaves empty margins
// (fit), never closer than `max` unless the whole map still needs it.
export function zoomFor(vw: number, vh: number, ww: number, wh: number, o: ZoomOptions = {}): number {
  const fit = Math.min(vw / ww, vh / wh);
  const max = o.max ?? 2.2;
  const target = o.target ?? 420;
  return Math.max(fit, Math.min(max, vw / target));
}

// The frame for one viewport: screen = world * zoom + (tx, ty). The focus
// (world px) is centred; the camera stops at the map edges so no empty
// space shows beyond them, and a map smaller than the viewport is centred.
export function frame(ww: number, wh: number, vw: number, vh: number, zoom: number, focus?: Point): Camera {
  const axis = (W: number, V: number, f: number): number => {
    const size = W * zoom;
    return size <= V ? (V - size) / 2 : Math.min(0, Math.max(V - size, V / 2 - f * zoom));
  };
  const fx = focus && Number.isFinite(focus.x) ? focus.x : ww / 2;
  const fy = focus && Number.isFinite(focus.y) ? focus.y : wh / 2;
  return { zoom, tx: axis(ww, vw, fx), ty: axis(wh, vh, fy) };
}

// Viewport pixel back to world pixel (for picking a tile under a tap).
export function toWorld(cam: Camera, sx: number, sy: number): Point {
  return { x: (sx - cam.tx) / cam.zoom, y: (sy - cam.ty) / cam.zoom };
}

// ---- Manual camera: pinch, wheel and drag on top of the follow frame ----
// Zoom limits are relative to the follow zoom: half as close to three times
// as close, but never further out than fit (the whole island just filling
// the viewport), so zooming out never opens empty margins on a big screen.
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3;

export function clampZoom(zoom: number, follow: number, fit: number): number {
  const f = Number.isFinite(follow) && follow > 0 ? follow : 1;
  const lo = Math.max(f * ZOOM_MIN, Number.isFinite(fit) && fit > 0 ? Math.min(fit, f) : 0);
  const hi = f * ZOOM_MAX;
  return Number.isFinite(zoom) ? Math.max(lo, Math.min(hi, zoom)) : f;
}

// Keep the camera centre inside the island (plus a margin of world px), so
// a pan can never lose it. The edges may still show the sea beyond the
// island picture; the centre is what is held.
export function clampCam(cam: Camera, ww: number, wh: number, vw: number, vh: number, margin = 48): Camera {
  const zoom = Number.isFinite(cam?.zoom) && cam.zoom > 0 ? cam.zoom : 1;
  const m = Number.isFinite(margin) ? Math.max(0, margin) : 48;
  const axis = (t: number, W: number, V: number): number => {
    const c = (V / 2 - t) / zoom;
    const held = Math.max(-m, Math.min(W + m, c));
    return V / 2 - held * zoom;
  };
  return {
    zoom,
    tx: axis(Number.isFinite(cam?.tx) ? cam.tx : 0, ww, vw),
    ty: axis(Number.isFinite(cam?.ty) ? cam.ty : 0, wh, vh),
  };
}

// Drag the picture by (dx, dy) viewport px: the island follows the finger,
// then the centre is held.
export function panBy(cam: Camera, dx: number, dy: number, ww: number, wh: number, vw: number, vh: number): Camera {
  return clampCam({ zoom: cam.zoom, tx: cam.tx + dx, ty: cam.ty + dy }, ww, wh, vw, vh);
}

// Zoom by a factor toward a viewport point: the world point under it stays
// under it (until a clamp bites).
export function zoomAt(
  cam: Camera, sx: number, sy: number, factor: number,
  follow: number, fit: number, ww: number, wh: number, vw: number, vh: number,
): Camera {
  const zoom = clampZoom(cam.zoom * (Number.isFinite(factor) && factor > 0 ? factor : 1), follow, fit);
  const w = toWorld(cam, sx, sy);
  return clampCam({ zoom, tx: sx - w.x * zoom, ty: sy - w.y * zoom }, ww, wh, vw, vh);
}

export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function mid(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

// A pinch from the gesture's start: spread zooms by the distance ratio, and
// the world point that started under the fingers' midpoint ends under where
// the midpoint is now, so pinch and two-finger pan are one move.
export function pinchCam(
  start: Camera, a0: Point, b0: Point, a1: Point, b1: Point,
  follow: number, fit: number, ww: number, wh: number, vw: number, vh: number,
): Camera {
  const d0 = dist(a0, b0);
  const ratio = d0 > 0 ? dist(a1, b1) / d0 : 1;
  const m0 = mid(a0, b0);
  const m1 = mid(a1, b1);
  const zoom = clampZoom(start.zoom * ratio, follow, fit);
  const w = toWorld(start, m0.x, m0.y);
  return clampCam({ zoom, tx: m1.x - w.x * zoom, ty: m1.y - w.y * zoom }, ww, wh, vw, vh);
}

// Wheel notch to zoom factor. deltaMode 1 is lines, 2 is pages; a trackpad
// pinch arrives as ctrl+wheel with much smaller deltas, so it gets a
// stronger factor per unit.
export function wheelFactor(deltaY: number, deltaMode = 0, ctrl = false): number {
  if (!Number.isFinite(deltaY) || !deltaY) return 1;
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(-px * (ctrl ? 0.01 : 0.0015));
}

// A tap, not a pan: the pointer barely moved and did not linger.
// Distances in CSS px, time in ms.
export const TAP_PX = 8;
export const TAP_MS = 500;

export function isTap(dx: number, dy: number, ms: number): boolean {
  return Math.hypot(dx, dy) < TAP_PX && Number.isFinite(ms) && ms >= 0 && ms <= TAP_MS;
}

// Keyboard cursor: the tile one arrow press away from `t`, kept on the map;
// null for other keys.
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export function arrowStep(t: GridPoint, key: string, w: number, h: number): GridPoint | null {
  const delta = ARROWS[key];
  if (!delta) return null;
  const hold = (n: number, max: number): number => Math.max(0, Math.min(max - 1, n));
  return { i: hold(t.i + delta[0], w), j: hold(t.j + delta[1], h) };
}

// ---- Tap mapping and backing resolution (S1-T6) ----

// Viewport (CSS) px to a continuous world point in tile units: the inverse
// of tileToScreen, so a tap walks to the exact spot that was drawn there.
export function screenToTile(cam: Camera, v: IsoView, sx: number, sy: number): Point {
  const w = toWorld(cam, sx, sy);
  const g = unproject(w.x - v.ox, w.y - v.oy, v.tw, v.th);
  return { x: g.i, y: g.j };
}

// Continuous tile units to viewport (CSS) px under a camera.
export function tileToScreen(cam: Camera, v: IsoView, x: number, y: number): Point {
  const p = toScreen(v, x, y);
  return { x: p.x * cam.zoom + cam.tx, y: p.y * cam.zoom + cam.ty };
}

// Backing resolution cap (plan.md 6.6, 12.6): past 2x the island gains
// nothing and every frame costs quadratically more.
export const MAX_PIXEL_RATIO = 2;

export function capPixelRatio(dpr: number): number {
  return Number.isFinite(dpr) && dpr > 0 ? Math.min(MAX_PIXEL_RATIO, dpr) : 1;
}
