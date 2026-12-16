// Isometric math for the island view: grid <-> screen projection, tile diamonds, draw order, canvas sizing and picking.
// Pure functions, no DOM and no canvas. Loaded by index.html (global `Iso`) and by the tests (CommonJS).
// Grid coordinates are in tile units: tile (i, j) covers [i, i+1) x [j, j+1), i to the right and j down (like Survival maps).
// Floats are fine, so a walking player can be placed between two tiles.
(function () {
  "use strict";
  const TW = 32, TH = 16; // tile diamond width and height in px (2:1)

  // Screen position of a grid point, relative to the grid corner (0,0). The i axis runs down-right, the j axis down-left.
  const project = (i, j, tw = TW, th = TH) => ({ x: (i - j) * tw / 2, y: (i + j) * th / 2 });

  // Inverse of project: the grid point (floats) under a screen position relative to the grid corner.
  const unproject = (x, y, tw = TW, th = TH) => ({ i: x / tw + y / th, j: y / th - x / tw });

  // The four corners of tile (i, j): top, right, bottom, left.
  const diamond = (i, j, tw = TW, th = TH) => [project(i, j, tw, th), project(i + 1, j, tw, th), project(i + 1, j + 1, tw, th), project(i, j + 1, tw, th)];

  // Screen centre of tile (i, j), or of any grid point offset by half a tile.
  const center = (i, j, tw = TW, th = TH) => project(i + .5, j + .5, tw, th);

  // Canvas size and the origin offset for a w x h grid. lift leaves room above for tall things (trees, the player), depth below for tile sides.
  function view(w, h, o = {}) {
    const tw = o.tw || TW, th = o.th || TH, pad = o.pad ?? 8, lift = o.lift ?? 0, depth = o.depth ?? 0;
    return { tw, th, ox: h * tw / 2 + pad, oy: pad + lift, width: Math.ceil((w + h) * tw / 2 + 2 * pad), height: Math.ceil((w + h) * th / 2 + 2 * pad + lift + depth) };
  }

  // Grid point to canvas pixel for a given view.
  const toScreen = (v, i, j) => { const p = project(i, j, v.tw, v.th); return { x: p.x + v.ox, y: p.y + v.oy } };

  // Canvas pixel to the tile under it ({ i, j }), or null when it is off the w x h grid.
  function pick(v, w, h, px, py) {
    const g = unproject(px - v.ox, py - v.oy, v.tw, v.th), i = Math.floor(g.i), j = Math.floor(g.j);
    return i >= 0 && j >= 0 && i < w && j < h ? { i, j } : null;
  }

  // Back-to-front draw order (painter's algorithm): by i+j, then by i. Returns [[i, j], ...].
  function order(w, h) {
    const out = [];
    for (let s = 0; s <= w + h - 2; s++) for (let i = Math.max(0, s - h + 1); i <= Math.min(w - 1, s); i++) out.push([i, s - i]);
    return out;
  }

  // Point at position t along a trail [[x, y], ...]: t = 0 is the first point, t = n-1 the last, in between is a straight blend.
  // Out-of-range t is clamped. Returns null for an empty trail.
  function along(pts, t) {
    const n = pts.length;
    if (!n) return null;
    if (n == 1) return { x: pts[0][0], y: pts[0][1] };
    const u = Math.max(0, Math.min(n - 1, Number.isFinite(t) ? t : 0)), k = Math.min(Math.floor(u), n - 2), f = u - k;
    return { x: pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f, y: pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f };
  }

  // ---- Camera: show a world picture (ww x wh px, as sized by view) through a smaller viewport (vw x vh px) around a focus point. ----
  // How far to zoom: as close as the viewport width allows (about `target` world px across), never so far out that the map
  // leaves empty margins (fit), never closer than `max` unless the whole map still needs it (fit wins).
  function zoomFor(vw, vh, ww, wh, o = {}) {
    const fit = Math.min(vw / ww, vh / wh), max = o.max ?? 2.2, target = o.target ?? 420;
    return Math.max(fit, Math.min(max, vw / target));
  }
  // The frame for one viewport: screen = world * zoom + (tx, ty). The focus (world px) is centred; the camera stops at the map
  // edges so no empty space shows beyond them, and a map smaller than the viewport is simply centred.
  function frame(ww, wh, vw, vh, zoom, focus) {
    const axis = (W, V, f) => { const size = W * zoom; return size <= V ? (V - size) / 2 : Math.min(0, Math.max(V - size, V / 2 - f * zoom)) };
    const fx = focus && Number.isFinite(focus.x) ? focus.x : ww / 2, fy = focus && Number.isFinite(focus.y) ? focus.y : wh / 2;
    return { zoom, tx: axis(ww, vw, fx), ty: axis(wh, vh, fy) };
  }
  // Viewport pixel back to world pixel (for picking a tile under a tap).
  const toWorld = (fr, sx, sy) => ({ x: (sx - fr.tx) / fr.zoom, y: (sy - fr.ty) / fr.zoom });

  // ---- Manual camera: pinch, wheel and drag on top of the follow frame. All pure, all in viewport px. ----
  // Zoom limits are relative to the follow zoom: half as close to three times as close, but never further out
  // than fit (the whole island just filling the viewport), so zooming out never opens empty margins on a big screen.
  const ZOOM_MIN = .5, ZOOM_MAX = 3;
  function clampZoom(zoom, follow, fit) {
    const f = Number.isFinite(follow) && follow > 0 ? follow : 1;
    const lo = Math.max(f * ZOOM_MIN, Number.isFinite(fit) && fit > 0 ? Math.min(fit, f) : 0), hi = f * ZOOM_MAX;
    return Number.isFinite(zoom) ? Math.max(lo, Math.min(hi, zoom)) : f;
  }
  // Keep the camera centre inside the island (plus a margin of world px), so a pan can never lose it.
  // The edges may still show the sea beyond the island picture; the centre is what is held.
  function clampCam(cam, ww, wh, vw, vh, margin = 48) {
    const zoom = Number.isFinite(cam && cam.zoom) && cam.zoom > 0 ? cam.zoom : 1, m = Number.isFinite(margin) ? Math.max(0, margin) : 48;
    const axis = (t, W, V) => { const c = (V / 2 - t) / zoom, held = Math.max(-m, Math.min(W + m, c)); return V / 2 - held * zoom };
    return { zoom, tx: axis(Number.isFinite(cam && cam.tx) ? cam.tx : 0, ww, vw), ty: axis(Number.isFinite(cam && cam.ty) ? cam.ty : 0, wh, vh) };
  }
  // Drag the picture by (dx, dy) viewport px: the island follows the finger, then the centre is held.
  const panBy = (cam, dx, dy, ww, wh, vw, vh) => clampCam({ zoom: cam.zoom, tx: cam.tx + dx, ty: cam.ty + dy }, ww, wh, vw, vh);
  // Zoom by a factor toward a viewport point: the world point under it stays under it (until a clamp bites).
  function zoomAt(cam, sx, sy, factor, follow, fit, ww, wh, vw, vh) {
    const zoom = clampZoom(cam.zoom * (Number.isFinite(factor) && factor > 0 ? factor : 1), follow, fit), w = toWorld(cam, sx, sy);
    return clampCam({ zoom, tx: sx - w.x * zoom, ty: sy - w.y * zoom }, ww, wh, vw, vh);
  }
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  // A pinch from the gesture's start: spread zooms by the distance ratio, and the world point that started
  // under the fingers' midpoint ends under where the midpoint is now, so pinch and two-finger pan are one move.
  function pinchCam(start, a0, b0, a1, b1, follow, fit, ww, wh, vw, vh) {
    const d0 = dist(a0, b0), ratio = d0 > 0 ? dist(a1, b1) / d0 : 1, m0 = mid(a0, b0), m1 = mid(a1, b1);
    const zoom = clampZoom(start.zoom * ratio, follow, fit), w = toWorld(start, m0.x, m0.y);
    return clampCam({ zoom, tx: m1.x - w.x * zoom, ty: m1.y - w.y * zoom }, ww, wh, vw, vh);
  }
  // Wheel notch to zoom factor. deltaMode 1 is lines, 2 is pages; a trackpad pinch arrives as ctrl+wheel
  // with much smaller deltas, so it gets a stronger factor per unit.
  function wheelFactor(deltaY, deltaMode = 0, ctrl = false) {
    if (!Number.isFinite(deltaY) || !deltaY) return 1;
    const px = deltaMode == 1 ? deltaY * 16 : deltaMode == 2 ? deltaY * 400 : deltaY;
    return Math.exp(-px * (ctrl ? .01 : .0015));
  }
  // A tap, not a pan: the pointer barely moved and did not linger. Distances in CSS px, time in ms.
  const TAP_PX = 8, TAP_MS = 500;
  const isTap = (dx, dy, ms) => Math.hypot(dx, dy) < TAP_PX && Number.isFinite(ms) && ms >= 0 && ms <= TAP_MS;

  // Keyboard cursor: the tile one arrow press away from `t`, kept on the map; null for any other key.
  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  function step(t, key, w, h) {
    if (!Object.hasOwn(ARROWS, key)) return null;
    const [a, b] = ARROWS[key], hold = (n, max) => Math.max(0, Math.min(max - 1, n));
    return { i: hold(t.i + a, w), j: hold(t.j + b, h) };
  }

  const api = { step, TW, TH, project, unproject, diamond, center, view, toScreen, pick, order, along, zoomFor, frame, toWorld, ZOOM_MIN, ZOOM_MAX, clampZoom, clampCam, panBy, zoomAt, dist, mid, pinchCam, wheelFactor, TAP_PX, TAP_MS, isTap };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Iso = api;
})();
