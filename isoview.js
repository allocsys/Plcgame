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
    W: { top: "#2b5f8f", up: 0 },
    M: { top: "#4b5339", up: 2 },
    H: { top: "#6d7c42", up: 9 }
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
    const mx = (d[1].x + d[3].x) / 2, my = (d[0].y + d[2].y) / 2, u = v.tw / Iso.TW;
    if (k === "M") { // a puddle and a few reeds
      ell(x, mx - 4 * u, my + u, 6 * u, 2.4 * u, "#2f4a52");
      for (const dx of [3, 6, 9]) poly(x, [{ x: mx + dx * u - u, y: my + u }, { x: mx + dx * u + u, y: my + u }, { x: mx + dx * u, y: my - (4 + jt * 4) * u }], "#8a8f4e");
    }
    if (k === "H") poly(x, [{ x: mx - 9 * u, y: my + u }, { x: mx + 9 * u, y: my + u }, { x: mx + (jt - .5) * 4 * u, y: my - (6 + jt * 3) * u }], shade(look.top, 1.18));
    if (look.tree) {
      const cx = (d[1].x + d[3].x) / 2, by = (d[0].y + d[2].y) / 2 + 3, hw = v.tw * .2, h = look.tree * (.85 + jt * .3);
      poly(x, [{ x: cx - hw, y: by }, { x: cx + hw, y: by }, { x: cx, y: by - h }], shade("#1f4a2a", .9 + jt * .3));
      poly(x, [{ x: cx - hw * .8, y: by - h * .35 }, { x: cx + hw * .8, y: by - h * .35 }, { x: cx, y: by - h * 1.15 }], shade("#2a5e34", .9 + jt * .3));
    }
  }

  // Paint every tile of rows (array of equal-length strings), back to front, using the view v from Iso.view.
  // after(i, j), when given, runs right after each tile, so things standing on it are hidden by tiles drawn later (in front of it).
  function drawTerrain(x, v, rows, after) {
    const h = rows.length, w = h ? rows[0].length : 0;
    for (const [i, j] of Iso.order(w, h)) { drawTile(x, v, rows, i, j); if (after) after(i, j) }
  }

  // ---- Things standing on tiles: shelter, fire, player. p is the middle of the tile top, s scales with the tile size. ----
  const up = (rows, i, j) => (LOOK[rows[j][i]] || UNKNOWN).up;
  function spot(v, rows, i, j) { const p = Iso.toScreen(v, i + .5, j + .5); return { x: p.x, y: p.y - up(rows, i, j) } }
  function ell(x, cx, cy, rx, ry, fill) { x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); x.fillStyle = fill; x.fill() }
  const pt = (p, s, dx, dy) => ({ x: p.x + dx * s, y: p.y + dy * s });

  function drawTent(x, p, s) {
    ell(x, p.x, p.y + 2 * s, 11 * s, 4 * s, "rgba(0,0,0,.3)");
    poly(x, [pt(p, s, -10, 3), pt(p, s, 0, 3), pt(p, s, 0, -14)], "#cdb68a");
    poly(x, [pt(p, s, 0, 3), pt(p, s, 10, 3), pt(p, s, 0, -14)], "#a68c62");
    poly(x, [pt(p, s, -2.5, 3), pt(p, s, 2.5, 3), pt(p, s, 0, -5)], "#3a2e1e");
  }
  // The remains of an earlier castaway: a small cairn with a cross.
  function drawGrave(x, p, s) {
    ell(x, p.x, p.y + 2 * s, 9 * s, 3 * s, "rgba(0,0,0,.3)");
    poly(x, [pt(p, s, -8, 3), pt(p, s, 8, 3), pt(p, s, 5, -1), pt(p, s, -5, -1)], "#8a8f93");
    poly(x, [pt(p, s, -1.2, -1), pt(p, s, 1.2, -1), pt(p, s, 1.2, -13), pt(p, s, -1.2, -13)], "#d9c9a3");
    poly(x, [pt(p, s, -5, -8), pt(p, s, 5, -8), pt(p, s, 5, -10), pt(p, s, -5, -10)], "#d9c9a3");
  }
  function drawFire(x, p, s) {
    ell(x, p.x, p.y + 2 * s, 8 * s, 3 * s, "rgba(0,0,0,.3)");
    poly(x, [pt(p, s, -7, 3), pt(p, s, -6, 0), pt(p, s, 7, 3), pt(p, s, 6, 6)], "#4a3220");
    poly(x, [pt(p, s, -5, 1), pt(p, s, 5, 1), pt(p, s, 0, -13)], "#e8742a");
    poly(x, [pt(p, s, -2.6, 1), pt(p, s, 2.6, 1), pt(p, s, 0, -7)], "#ffd25a");
  }
  function drawPlayer(x, p, s) {
    ell(x, p.x, p.y + 1 * s, 6 * s, 2.6 * s, "rgba(0,0,0,.35)");
    poly(x, [pt(p, s, -3.6, 1), pt(p, s, 3.6, 1), pt(p, s, 2.6, -9), pt(p, s, -2.6, -9)], "#d9573f");
    ell(x, p.x, p.y - 12 * s, 3.2 * s, 3.2 * s, "#f0cfa0");
  }
  // Animals: deer and boar stand on their tile, a fish shoal is two ripples of fins on the water.
  function drawAnimal(x, p, s, kind) {
    if (kind === "fish") { for (const [dx, dy] of [[-4, -1], [4, 2]]) poly(x, [pt(p, s, dx - 3, dy), pt(p, s, dx + 2, dy - 2), pt(p, s, dx + 2, dy + 2)], "#a8dcea"); return }
    const body = kind === "deer" ? "#b98555" : "#4a3b35";
    ell(x, p.x, p.y + s, 6 * s, 2.4 * s, "rgba(0,0,0,.3)");
    ell(x, p.x, p.y - 4 * s, 5.5 * s, 3.4 * s, body);
    ell(x, p.x + 5 * s, p.y - (kind === "deer" ? 8 : 4) * s, 2.4 * s, 2.2 * s, body);
    for (const dx of [-3.5, 2.5]) poly(x, [pt(p, s, dx, -3), pt(p, s, dx + 1.4, -3), pt(p, s, dx + .7, 1.5)], body);
    if (kind === "deer") poly(x, [pt(p, s, 4, -9.5), pt(p, s, 3, -14), pt(p, s, 6, -9.5)], "#e6d3ac");
    else poly(x, [pt(p, s, 6.6, -3.5), pt(p, s, 9, -5), pt(p, s, 7.4, -2.6)], "#eee6d2");
  }
  // Outline of the tile the player stands on.
  function ring(x, v, rows, i, j, color = "#e8b04a") {
    const o = Iso.toScreen(v, 0, 0), u = up(rows, i, j), d = Iso.diamond(i, j, v.tw, v.th);
    x.beginPath(); d.forEach((q, k) => k ? x.lineTo(q.x + o.x, q.y + o.y - u) : x.moveTo(q.x + o.x, q.y + o.y - u)); x.closePath();
    x.strokeStyle = color; x.lineWidth = 2; x.stroke();
  }

  // Terrain plus things. o = { player: {x, y} (may be fractional), shelters: [[i, j]], fires: [{x, y}], dark: 0..1 (or night: bool) }.
  // At night the picture is tinted blue (only where something was painted) and each fire gets a warm glow.
  function drawScene(x, v, rows, o = {}) {
    const at = new Map(), put = (i, j, k) => { const key = i + "," + j; if (!at.has(key)) at.set(key, []); at.get(key).push(k) }, s = v.tw / Iso.TW;
    const inside = (i, j) => Number.isInteger(i) && Number.isInteger(j) && j >= 0 && j < rows.length && i >= 0 && i < rows[0].length;
    (o.animals || []).forEach(a => inside(a.x, a.y) && put(a.x, a.y, a.kind));
    (o.shelters || []).forEach(([i, j]) => inside(i, j) && put(i, j, "tent"));
    (o.remains || []).forEach(([i, j]) => inside(i, j) && put(i, j, "grave"));
    (o.fires || []).forEach(f => inside(f.x, f.y) && put(f.x, f.y, "fire"));
    // The player may stand between tiles while walking: the sprite goes at the exact spot, but is ordered (and ringed) by the nearest tile.
    const pl = o.player, pi = pl && Math.round(pl.x), pj = pl && Math.round(pl.y);
    if (pl && Number.isFinite(pl.x) && Number.isFinite(pl.y) && inside(pi, pj)) put(pi, pj, "player");
    drawTerrain(x, v, rows, (i, j) => {
      if (o.cursor && o.cursor.i === i && o.cursor.j === j) ring(x, v, rows, i, j, "#ffffff");
      const ks = at.get(i + "," + j); if (!ks) return;
      const p = spot(v, rows, i, j);
      for (const k of ks) {
        if (k == "tent") drawTent(x, p, s); else if (k == "grave") drawGrave(x, p, s); else if (k == "fire") drawFire(x, p, s); else if (k != "player") drawAnimal(x, p, s, k);
        else { ring(x, v, rows, i, j); const q = Iso.toScreen(v, pl.x + .5, pl.y + .5); drawPlayer(x, { x: q.x, y: q.y - up(rows, i, j) }, s) }
      }
    });
    const dark = o.dark ?? (o.night ? 1 : 0); // 0 full day .. 1 night, so dusk and dawn fade
    if (dark > 0) {
      x.save(); x.globalCompositeOperation = "source-atop"; x.fillStyle = "rgba(5,10,40," + +(.38 * dark).toFixed(3) + ")"; x.fillRect(0, 0, v.width, v.height); x.restore();
      for (const f of o.fires || []) if (inside(f.x, f.y)) { const p = spot(v, rows, f.x, f.y); ell(x, p.x, p.y, 28 * s, 14 * s, "rgba(255,170,60," + +(.2 * dark).toFixed(3) + ")"); ell(x, p.x, p.y, 14 * s, 7 * s, "rgba(255,190,80," + +(.22 * dark).toFixed(3) + ")") }
    }
  }

  const api = { LOOK, shade, drawTerrain, drawScene };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.IsoView = api;
})();
