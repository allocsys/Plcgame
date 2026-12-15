// Isometric terrain painter: draws the island's tiles (codes G, F, S, R, W) onto a 2D canvas context, back to front.
// Needs Iso (iso.js) for the projection. No DOM access, only the context it is given, so tests can pass a recording stub.
// Loaded by index.html (global `IsoView`) and by the tests (CommonJS). Deterministic: the same rows always paint the same picture.
(function () {
  "use strict";
  const Iso = typeof require == "function" && typeof module !== "undefined" && module.exports ? require("./iso.js") : globalThis.Iso;

  // Top colour, height above the water line (px) and tree height per terrain code.
  const LOOK = {
    G: { top: "#3f6b3a", up: 4 },
    F: { top: "#34593a", up: 4, tree: 15 },
    S: { top: "#c9b57a", up: 3 },
    R: { top: "#80837f", up: 11 },
    W: { top: "#2b5f8f", up: 0 }
  };
  const UNKNOWN = { top: "#000000", up: 0 };

  // Darken (f < 1) or lighten (f > 1) a #rrggbb colour. Anything else comes back unchanged.
  function shade(hex, f) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return hex;
    const n = parseInt(m[1], 16), c = s => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
    return "#" + [16, 8, 0].map(s => c(s).toString(16).padStart(2, "0")).join("");
  }

  // Small deterministic variation per tile (0..1), so neighbouring tiles differ a little without any randomness.
  const jitter = (i, j) => { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n) };

  function poly(x, pts, fill) {
    x.beginPath(); pts.forEach((p, k) => k ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); x.closePath();
    x.fillStyle = fill; x.fill();
  }

  // One tile: side faces (land only), then the top diamond, then a tree on forest.
  function drawTile(x, v, rows, i, j) {
    const k = rows[j][i], look = LOOK[k] || UNKNOWN, v0 = Iso.toScreen(v, 0, 0);
    const d = Iso.diamond(i, j, v.tw, v.th).map(p => ({ x: p.x + v0.x, y: p.y + v0.y - look.up }));
    const jt = jitter(i, j), top = shade(look.top, .94 + jt * .12);
    if (look.up > 0) {
      // Left face (between the left and bottom corners) and right face (bottom and right), dropped by the tile's height.
      poly(x, [d[3], d[2], { x: d[2].x, y: d[2].y + look.up }, { x: d[3].x, y: d[3].y + look.up }], shade(look.top, .62));
      poly(x, [d[2], d[1], { x: d[1].x, y: d[1].y + look.up }, { x: d[2].x, y: d[2].y + look.up }], shade(look.top, .78));
    }
    poly(x, d, top);
    if (look.tree) {
      const cx = (d[1].x + d[3].x) / 2, by = (d[0].y + d[2].y) / 2 + 3, hw = v.tw * .2, h = look.tree * (.85 + jt * .3);
      poly(x, [{ x: cx - hw, y: by }, { x: cx + hw, y: by }, { x: cx, y: by - h }], shade("#1f4a2a", .9 + jt * .3));
      poly(x, [{ x: cx - hw * .8, y: by - h * .35 }, { x: cx + hw * .8, y: by - h * .35 }, { x: cx, y: by - h * 1.15 }], shade("#2a5e34", .9 + jt * .3));
    }
  }

  // Paint every tile of rows (array of equal-length strings), back to front, using the view v from Iso.view.
  function drawTerrain(x, v, rows) {
    const h = rows.length, w = h ? rows[0].length : 0;
    for (const [i, j] of Iso.order(w, h)) drawTile(x, v, rows, i, j);
  }

  const api = { LOOK, shade, drawTerrain };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.IsoView = api;
})();
