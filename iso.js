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

  const api = { TW, TH, project, unproject, diamond, center, view, toScreen, pick, order, along };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.Iso = api;
})();
