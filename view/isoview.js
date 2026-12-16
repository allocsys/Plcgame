// Isometric terrain painter: draws the island's tiles (codes G, F, S, R, W, M, H) onto a 2D canvas context, back to front.
// Needs Iso (iso.js) for the projection. No DOM access except making offscreen canvases for the static-layer cache
// (feature-detected, and injectable via o.makeCanvas), so tests can pass a recording stub.
// Loaded by index.html (global `IsoView`) and by the tests (CommonJS). Deterministic for a given time:
// drawScene takes o.time in seconds (default 0) for sway, shimmer, flicker and ambient life; the same rows and time always paint the same picture.
//
// Performance: repainting every tile each ambient frame is tens of thousands of canvas ops, so drawScene can cache
// the static picture (terrain, tile detail, shelters, buildings, racks, traps, graves, found places, fire bases) in offscreen layers, one per
// diagonal band (i+j), and blit them back in painter order with only the dynamic bits repainted between bands:
// water sparkle, reflection ripples, footprints, animals, the player and dog (and their reflections), flames and
// smoke, pennants, drying strips, the cursor, ambient life, the season tint, the weather and the night tint.
// Reflections of still things (shore trees, palms, huts, lookouts, the raft, a wreck) are baked into the water
// tile's static band like the tile itself — the cache key already covers rows and where structures stand, so they
// can never go stale — and only a capped set of ripple streaks near the player/view centre repaints per frame.
// Bands (not one flat layer) keep the occlusion exact: a tree in front of the player still covers him. Sway is the
// one animation frozen into the static layers, at its t=0 pose (the same picture reduced motion shows); it leans
// crowns and tufts by under a world pixel, while sparkle, fire, animals and ambient life keep moving.
// Pass o.cache (a plain object kept between frames), o.viewport ({x, y, width, height} in world px, for culling)
// and o.scale (device px per world px, so layers are rendered at backing resolution) to use it. Without a cache,
// or where offscreen canvases are unavailable, everything paints directly exactly as before (culled to o.viewport
// when given). Animals repaint every frame and are the bulk of a warm frame, so they batch same-colour shapes
// into one path and, inside a viewport at follow zoom, paint a level-of-detail variant when far from the player
// and the screen centre (animalFar); near animals and zoomed-in views (o.zoom, CSS px per world px) stay full.
(function () {
  "use strict";
  const Iso = typeof require == "function" && typeof module !== "undefined" && module.exports ? require("./iso.js") : globalThis.Iso;

  // Top colour, height above the water line (px) and tree height per terrain code.
  const LOOK = {
    G: { top: "#4a7a42", up: 4 },
    F: { top: "#3a6340", up: 4, tree: 16 },
    S: { top: "#d9c084", up: 3 },
    R: { top: "#8b8d88", up: 11 },
    W: { top: "#2e6b9e", up: 0 },
    M: { top: "#55603e", up: 2 },
    H: { top: "#7a8a4a", up: 9 }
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
  const j2 = (i, j, k) => jitter(i * 3 + k * 17, j * 5 + k * 29);

  function poly(x, pts, fill) {
    x.beginPath(); pts.forEach((p, k) => k ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); x.closePath();
    x.fillStyle = fill; x.fill();
  }
  function ell(x, cx, cy, rx, ry, fill) { x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); x.fillStyle = fill; x.fill() }
  function line(x, a, b, stroke, w) { x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.strokeStyle = stroke; x.lineWidth = w; x.stroke() }
  // Batched same-colour shapes: one path, one fill/stroke, the identical picture for fewer canvas ops
  // (the animals repaint every frame, so their legs, spots and claws go through these).
  function polys(x, list, fill) {
    x.beginPath();
    for (const pts of list) { pts.forEach((p, k) => k ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); x.closePath() }
    x.fillStyle = fill; x.fill();
  }
  function ells(x, list, fill) {
    x.beginPath();
    for (const [cx, cy, rx, ry] of list) x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    x.fillStyle = fill; x.fill();
  }
  function lines(x, list, stroke, w) {
    x.beginPath();
    for (const [a, b] of list) { x.moveTo(a.x, a.y); x.lineTo(b.x, b.y) }
    x.strokeStyle = stroke; x.lineWidth = w; x.stroke();
  }

  // A pine: trunk, three layered skirts, a lit edge. Sway leans the crown.
  function pine(x, cx, by, s, jt, sway) {
    ell(x, cx, by + s, 6 * s, 2 * s, "rgba(0,0,0,.22)");
    poly(x, [{ x: cx - .8 * s, y: by }, { x: cx + .8 * s, y: by }, { x: cx + .5 * s, y: by - 3.4 * s }, { x: cx - .5 * s, y: by - 3.4 * s }], "#5a3d26");
    const h = (13 + jt * 5) * s, lean = sway * s;
    for (let k = 0; k < 3; k++) {
      const w = (6.4 - k * 1.7) * s, y0 = by - (2.6 + k * 3.6) * s, tip = { x: cx + lean * (k + 1) / 3, y: y0 - h * .42 };
      poly(x, [{ x: cx - w, y: y0 }, { x: cx + w, y: y0 }, tip], shade(k == 2 ? "#2f7040" : "#245233", .9 + jt * .25));
      poly(x, [{ x: cx, y: y0 }, { x: cx + w, y: y0 }, tip], shade("#357a46", .9 + jt * .25));
    }
  }
  // A round-canopy tree: trunk and three overlapping blobs with a highlight.
  function leafy(x, cx, by, s, jt, sway) {
    ell(x, cx, by + s, 6 * s, 2 * s, "rgba(0,0,0,.22)");
    poly(x, [{ x: cx - .9 * s, y: by }, { x: cx + .9 * s, y: by }, { x: cx + .4 * s, y: by - 5 * s }, { x: cx - .4 * s, y: by - 5 * s }], "#6b4a2e");
    const r = (5.4 + jt * 1.6) * s, cy = by - 8.6 * s, dx = sway * s;
    ell(x, cx - r * .55 + dx, cy + r * .3, r * .72, r * .62, shade("#2c6038", .92 + jt * .2));
    ell(x, cx + r * .55 + dx, cy + r * .3, r * .72, r * .62, shade("#33703f", .92 + jt * .2));
    ell(x, cx + dx, cy - r * .25, r * .85, r * .78, shade("#3d7f47", .92 + jt * .2));
    ell(x, cx - r * .3 + dx, cy - r * .55, r * .38, r * .3, "rgba(190,230,160,.35)");
  }

  // A palm for the shore: curved trunk and drooping fronds that sway.
  function palm(x, cx, by, s, jt, sway) {
    ell(x, cx, by + s, 6 * s, 2 * s, "rgba(0,0,0,.22)");
    const lean = (2 + jt * 2.4) * s, topX = cx + lean, topY = by - 15 * s;
    poly(x, [{ x: cx - 1 * s, y: by }, { x: cx + 1 * s, y: by }, { x: topX + .6 * s, y: topY }, { x: topX - .6 * s, y: topY }], "#8a6d46");
    for (let n = 0; n < 6; n++) {
      const a = n / 6 * Math.PI * 2 + jt, ex = topX + Math.cos(a) * 8.4 * s, ey = topY + Math.abs(Math.sin(a)) * 3.4 * s + 1.6 * s + sway * s * Math.cos(a);
      poly(x, [{ x: topX, y: topY }, { x: (topX + ex) / 2, y: topY - 3.2 * s }, { x: ex, y: ey }], shade(n % 2 ? "#3d8a4a" : "#2f7040", .92 + jt * .2));
    }
    ell(x, topX - 1.2 * s, topY + 1.4 * s, 1.3 * s, 1.3 * s, "#6b4a2e");
    ell(x, topX + 1.2 * s, topY + 1.6 * s, 1.2 * s, 1.2 * s, "#7a5636");
  }
  // A berry bush, a mushroom cluster, a fallen log: the small stuff that makes a tile its own place.
  function bush(x, cx, by, s, jt) {
    ell(x, cx, by + .6 * s, 5 * s, 1.8 * s, "rgba(0,0,0,.2)");
    ell(x, cx - 2.4 * s, by - 2 * s, 3.2 * s, 2.6 * s, shade("#2c6038", .92 + jt * .2));
    ell(x, cx + 2.4 * s, by - 2 * s, 3.2 * s, 2.6 * s, shade("#33703f", .92 + jt * .2));
    ell(x, cx, by - 3.6 * s, 3.6 * s, 3 * s, shade("#3d7f47", .92 + jt * .2));
    for (let n = 0; n < 5; n++) ell(x, cx + (j2(n, jt * 91, 3) - .5) * 7 * s, by - (1.6 + j2(n, jt * 57, 8) * 3.6) * s, .62 * s, .62 * s, "#c94a5a");
  }
  function mushrooms(x, cx, by, s, jt) {
    for (let n = 0; n < 3; n++) {
      const mx = cx + (n - 1) * 2.6 * s, h = (2 + j2(n, jt * 71, 5) * 1.6) * s;
      poly(x, [{ x: mx - .55 * s, y: by }, { x: mx + .55 * s, y: by }, { x: mx + .4 * s, y: by - h }, { x: mx - .4 * s, y: by - h }], "#e8dcc4");
      ell(x, mx, by - h, 1.7 * s, 1 * s, n ? "#b98555" : "#c2543f");
      ell(x, mx - .6 * s, by - h - .3 * s, .4 * s, .3 * s, "rgba(255,245,225,.8)");
    }
  }
  function log(x, cx, by, s, jt) {
    ell(x, cx, by + .8 * s, 8 * s, 2.2 * s, "rgba(0,0,0,.22)");
    poly(x, [{ x: cx - 7.4 * s, y: by - .6 * s }, { x: cx + 6.4 * s, y: by - 2.4 * s }, { x: cx + 6.4 * s, y: by + .8 * s }, { x: cx - 7.4 * s, y: by + 2.4 * s }], "#6b4a2e");
    poly(x, [{ x: cx - 7.4 * s, y: by - .6 * s }, { x: cx + 6.4 * s, y: by - 2.4 * s }, { x: cx + 6.4 * s, y: by - 1.2 * s }, { x: cx - 7.4 * s, y: by + .6 * s }], "#7d5836");
    ell(x, cx + 6.4 * s, by - .8 * s, 1.5 * s, 1.7 * s, "#c9a86a");
    ell(x, cx + 6.4 * s, by - .8 * s, .8 * s, .95 * s, "#a8844e");
    if (jt > .5) ell(x, cx - 2 * s, by - 1.8 * s, 2.6 * s, .9 * s, "rgba(90,140,80,.65)"); // moss
  }

  // Moving sparkle on a water tile: the one tile detail repainted every frame in the cached path, so it lives apart.
  function drawSparkle(x, v, rows, i, j, t) {
    const p = Iso.toScreen(v, i + .5, j + .5), mx = p.x, my = p.y - up(rows, i, j), u = v.tw / Iso.TW;
    for (let n = 0; n < 2; n++) {
      const ph = (t * .35 + j2(i, j, n)) % 1, sx = mx + (j2(i, j, n + 2) - .5) * 18 * u + ph * 6 * u, sy = my + (j2(i, j, n + 6) - .5) * 7 * u;
      ell(x, sx, sy, (2.6 - ph * 1.4) * u, .8 * u, "rgba(190,225,250," + (.5 * (1 - ph)).toFixed(3) + ")");
    }
  }

  // One tile: side faces (land only), then the top diamond, then its detail. t is seconds, for shimmer and sway.
  // mode "static" paints the cacheable picture (t=0, no sparkle: that is repainted per frame over the blit).
  function drawTile(x, v, rows, i, j, t, mode) {
    const k = rows[j][i], look = LOOK[k] || UNKNOWN, v0 = Iso.toScreen(v, 0, 0);
    const d = Iso.diamond(i, j, v.tw, v.th).map(p => ({ x: p.x + v0.x, y: p.y + v0.y - look.up }));
    const jt = jitter(i, j), top = shade(look.top, .96 + jt * .09);
    if (look.up > 0) {
      poly(x, [d[3], d[2], { x: d[2].x, y: d[2].y + look.up }, { x: d[3].x, y: d[3].y + look.up }], shade(look.top, .58));
      poly(x, [d[2], d[1], { x: d[1].x, y: d[1].y + look.up }, { x: d[2].x, y: d[2].y + look.up }], shade(look.top, .74));
    }
    poly(x, d, top);
    const mx = (d[1].x + d[3].x) / 2, my = (d[0].y + d[2].y) / 2, u = v.tw / Iso.TW;
    // A soft light from the top-left corner, so the island reads as one lit surface, not a checkerboard.
    poly(x, [d[0], d[1], { x: mx, y: my }, d[3]], "rgba(255,246,200,.05)");
    if (k === "G") { // two-tone meadow patches, a bush or stones now and then
      ell(x, mx + (jt - .5) * 12 * u, my + (j2(i, j, 41) - .5) * 6 * u, 11 * u, 4.4 * u, jt > .5 ? "rgba(140,190,100,.13)" : "rgba(30,70,35,.14)");
      if (jt > .9) bush(x, mx - 5 * u, my + 2.4 * u, u * .9, jt);
      else if (jt < .07) for (let n = 0; n < 3; n++) ell(x, mx + (n - 1) * 4.4 * u, my + (j2(i, j, n + 43) - .5) * 4 * u, (1.6 + j2(i, j, n + 47)) * u, 1.1 * u, "#8a8f93");
    }
    if (k === "G" || k === "F") { // grass tufts, and the odd flower on open grass
      for (let n = 0; n < 3; n++) {
        const gx = mx + (j2(i, j, n) - .5) * 20 * u, gy = my + (j2(i, j, n + 7) - .5) * 7 * u, sway = Math.sin(t * 1.6 + i + j + n) * .7 * u;
        poly(x, [{ x: gx - 1.1 * u, y: gy }, { x: gx + 1.1 * u, y: gy }, { x: gx + sway, y: gy - (3 + j2(i, j, n + 3) * 2.4) * u }], shade("#5d9450", .85 + j2(i, j, n + 5) * .4));
      }
      if (k === "G" && jt > .82) { const fx = mx + (jt - .9) * 90 * u, fy = my + (j2(i, j, 11) - .5) * 6 * u; ell(x, fx, fy, 1.5 * u, 1.2 * u, ["#f2d06b", "#e8e4f2", "#e8a7c9", "#f29a6b"][Math.floor(jt * 40) % 4]); ell(x, fx, fy, .6 * u, .5 * u, "#c98a2e") }
    }
    if (k === "S") { // wet band where the sand meets water, speckles, a shell, the odd palm
      const nearWater = [[0, -1], [1, 0], [0, 1], [-1, 0]].some(([a, b]) => rows[j + b] && rows[j + b][i + a] === "W");
      if (nearWater) poly(x, [d[3], d[2], d[1], { x: mx, y: my }], "rgba(160,125,75,.35)");
      for (let n = 0; n < 4; n++) ell(x, mx + (j2(i, j, n) - .5) * 22 * u, my + (j2(i, j, n + 4) - .5) * 8 * u, 1.3 * u, .7 * u, shade("#c9ab6a", .9 + j2(i, j, n + 8) * .3));
      if (jt > .86) ell(x, mx + 5 * u, my + u, 2 * u, 1.4 * u, "#f0e2cc");
      if (nearWater && jt > .62) palm(x, mx - 4 * u, my + 2 * u, u * .92, jt, Math.sin(t * 1.2 + i + j) * .9);
    }
    if (k === "W") { // depth by distance from land, moving sparkle, foam where the water meets land
      const shore = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(([a, b]) => rows[j + b] && rows[j + b][i + a] && rows[j + b][i + a] !== "W");
      if (!shore) poly(x, d, "rgba(8,34,72,.34)"); // deep water
      poly(x, [d[3], d[2], d[1], { x: mx, y: my }], "rgba(10,40,80,.16)");
      if (mode !== "static") drawSparkle(x, v, rows, i, j, t);
      const land = (a, b) => rows[b] && rows[b][a] && rows[b][a] !== "W";
      const foam = "rgba(235,248,255,.55)";
      if (land(i, j - 1)) line(x, d[3], d[0], foam, 1.6 * u);
      if (land(i + 1, j)) line(x, d[0], d[1], foam, 1.6 * u);
      if (land(i, j + 1)) line(x, d[1], d[2], foam, 1.6 * u);
      if (land(i - 1, j)) line(x, d[2], d[3], foam, 1.6 * u);
    }
    if (k === "R") { // faceted crag with a lit top and cracks
      const px = mx + (jt - .5) * 4 * u, py = my - (5 + jt * 3) * u;
      poly(x, [{ x: mx - 11 * u, y: my + 2 * u }, { x: px, y: py }, { x: mx, y: my + 2 * u }], shade("#76786f", .92 + jt * .16));
      poly(x, [{ x: mx, y: my + 2 * u }, { x: px, y: py }, { x: mx + 11 * u, y: my + 2 * u }], shade("#9a9c94", .92 + jt * .16));
      poly(x, [{ x: px - 3.4 * u, y: py + 2.6 * u }, { x: px, y: py }, { x: px + 3.4 * u, y: py + 2.6 * u }], "#c9cbc2");
      line(x, { x: px - 2 * u, y: py + 3 * u }, { x: mx - 5 * u, y: my + 1.6 * u }, "rgba(40,42,38,.45)", .8 * u);
    }
    if (k === "M") { // a puddle with a lily pad, and reeds
      ell(x, mx - 4 * u, my + u, 7 * u, 2.8 * u, "#33565e");
      ell(x, mx - 5 * u, my + .6 * u, 2.6 * u, 1.2 * u, "#4a7a4a");
      if (jt > .7) ell(x, mx - 5 * u, my + .2 * u, 1 * u, .8 * u, "#e8b7c9");
      for (const dx of [3, 6, 9]) { const sway = Math.sin(t * 1.4 + dx + i) * .8 * u; poly(x, [{ x: mx + dx * u - u, y: my + u }, { x: mx + dx * u + u, y: my + u }, { x: mx + dx * u + sway, y: my - (4.5 + jt * 4) * u }], "#8a8f4e") }
    }
    if (k === "H") { // a rounded hill with a lit slope and a contour line
      const px = mx + (jt - .5) * 4 * u, py = my - (6.5 + jt * 3) * u;
      poly(x, [{ x: mx - 12 * u, y: my + 2 * u }, { x: px, y: py }, { x: mx + 1 * u, y: my + 2 * u }], shade("#6d7c42", .95 + jt * .1));
      poly(x, [{ x: mx + 1 * u, y: my + 2 * u }, { x: px, y: py }, { x: mx + 12 * u, y: my + 2 * u }], shade("#8a9c54", .95 + jt * .1));
      line(x, { x: mx - 7 * u, y: my - .6 * u }, { x: mx + 7 * u, y: my - .6 * u }, "rgba(60,74,36,.4)", .9 * u);
    }
    if (look.tree) { // two or three trees, mixed kinds, so a forest is not a row of identical triangles
      const sway = Math.sin(t * 1.1 + i * 1.7 + j) * .8;
      const spots = [[-6, 1.5, 1], [5.5, .5, .85], [0, 3.4, .7]];
      spots.forEach(([dx, dy, sc], n) => {
        if (n == 2 && jt < .45) return;
        const cx = mx + dx * u, by = my + dy * u, s = u * sc * (.9 + j2(i, j, n + 13) * .25);
        const kind = j2(i, j, n + 21), seed = j2(i, j, n + 31);
        if (kind > .93) { // a dead tree, all bare branches
          poly(x, [{ x: cx - .8 * s, y: by }, { x: cx + .8 * s, y: by }, { x: cx + .3 * s, y: by - 11 * s }, { x: cx - .3 * s, y: by - 11 * s }], "#7a7268");
          for (const [dx, dy] of [[-4.4, -8.6], [4.2, -9.8], [-3, -11.6], [2.8, -12.4]]) line(x, { x: cx, y: by + dy * s + 2.4 * s }, { x: cx + dx * s, y: by + dy * s }, "#7a7268", 1 * s);
        } else if (kind > .84) { // one tree turning autumn colours
          ell(x, cx, by + s, 6 * s, 2 * s, "rgba(0,0,0,.22)");
          poly(x, [{ x: cx - .9 * s, y: by }, { x: cx + .9 * s, y: by }, { x: cx + .4 * s, y: by - 5 * s }, { x: cx - .4 * s, y: by - 5 * s }], "#6b4a2e");
          const r = 5.6 * s, cy = by - 8.6 * s;
          ell(x, cx - r * .5, cy + r * .3, r * .72, r * .62, shade("#b86a34", .92 + seed * .2));
          ell(x, cx + r * .5, cy + r * .3, r * .72, r * .62, shade("#c97e3a", .92 + seed * .2));
          ell(x, cx, cy - r * .25, r * .85, r * .78, shade("#d99446", .92 + seed * .2));
        } else if (kind > .62) leafy(x, cx, by, s, seed, sway); else pine(x, cx, by, s, seed, sway);
      });
      if (jt > .88) mushrooms(x, mx + 7 * u, my + 3.4 * u, u, jt);
      else if (jt < .08) log(x, mx, my + 3 * u, u, jt);
      else if (jt > .45 && jt < .55) bush(x, mx + 8 * u, my + 3 * u, u * .8, jt);
    }
  }

  // Paint every tile of rows (array of equal-length strings), back to front, using the view v from Iso.view.
  // after(i, j), when given, runs right after each tile, so things standing on it are hidden by tiles drawn later (in front of it).
  // vp, when given, culls tiles (and their after) that cannot reach the visible rect, tall trees and sprites included in the margin.
  function drawTerrain(x, v, rows, after, t = 0, vp) {
    const h = rows.length, w = h ? rows[0].length : 0;
    for (const [i, j] of Iso.order(w, h)) {
      if (vp) {
        const cx = v.ox + (i - j) * v.tw / 2, cy = v.oy + (i + j + 1) * v.th / 2;
        if (cx + v.tw < vp.x || cx - v.tw > vp.x + vp.width || cy + v.th * 1.5 < vp.y || cy - v.th * 2.5 > vp.y + vp.height) continue;
      }
      drawTile(x, v, rows, i, j, t); if (after) after(i, j)
    }
  }

  // ---- Things standing on tiles: shelter, fire, player. p is the middle of the tile top, s scales with the tile size. ----
  const up = (rows, i, j) => (LOOK[rows[j][i]] || UNKNOWN).up;
  function spot(v, rows, i, j) { const p = Iso.toScreen(v, i + .5, j + .5); return { x: p.x, y: p.y - up(rows, i, j) } }
  const pt = (p, s, dx, dy) => ({ x: p.x + dx * s, y: p.y + dy * s });

  // part: "base" is the static tent, "pennant" the fluttering flag repainted per frame; no part paints both.
  function drawTent(x, p, s, t, part) {
    if (part !== "pennant") {
      ell(x, p.x, p.y + 2 * s, 11 * s, 4 * s, "rgba(0,0,0,.3)");
      poly(x, [pt(p, s, -10, 3), pt(p, s, 0, 3), pt(p, s, 0, -14)], "#cdb68a");
      poly(x, [pt(p, s, 0, 3), pt(p, s, 10, 3), pt(p, s, 0, -14)], "#a68c62");
      line(x, pt(p, s, -10, 3), pt(p, s, 0, -14), "rgba(90,70,40,.5)", .8 * s);
      line(x, pt(p, s, -5, 3), pt(p, s, 0, -14), "rgba(90,70,40,.35)", .7 * s);
      line(x, pt(p, s, 5, 3), pt(p, s, 0, -14), "rgba(90,70,40,.35)", .7 * s);
      poly(x, [pt(p, s, -2.5, 3), pt(p, s, 2.5, 3), pt(p, s, 0, -5)], "#3a2e1e");
    }
    if (part === "base") return;
    // A little pennant that flutters, so camp reads as home from across the island.
    const fl = Math.sin(t * 5) * 1.2;
    line(x, pt(p, s, 0, -14), pt(p, s, 0, -19), "#6b4a2e", 1 * s);
    poly(x, [pt(p, s, 0, -19), pt(p, s, 5.4, -17.6 + fl * .4), pt(p, s, 0, -16.2)], "#e8b04a");
  }
  // The remains of an earlier castaway: a small cairn with a cross, mossy with age.
  function drawGrave(x, p, s) {
    ell(x, p.x, p.y + 2 * s, 9 * s, 3 * s, "rgba(0,0,0,.3)");
    poly(x, [pt(p, s, -8, 3), pt(p, s, 8, 3), pt(p, s, 5, -1), pt(p, s, -5, -1)], "#8a8f93");
    ell(x, p.x - 3.4 * s, p.y + .6 * s, 2.6 * s, 1.6 * s, "#9aa0a4");
    ell(x, p.x + 3.2 * s, p.y + .8 * s, 2.2 * s, 1.4 * s, "#7d838a");
    ell(x, p.x - 4.6 * s, p.y + 1.6 * s, 1.8 * s, .9 * s, "rgba(90,130,80,.7)");
    poly(x, [pt(p, s, -1.2, -1), pt(p, s, 1.2, -1), pt(p, s, 1.2, -13), pt(p, s, -1.2, -13)], "#d9c9a3");
    poly(x, [pt(p, s, -5, -8), pt(p, s, 5, -8), pt(p, s, 5, -10), pt(p, s, -5, -10)], "#d9c9a3");
    line(x, pt(p, s, -3.6, -9), pt(p, s, 3.6, -9), "rgba(90,70,40,.75)", .7 * s); // the carved inscription
    line(x, pt(p, s, -1, -11.6), pt(p, s, 1, -11.6), "rgba(90,70,40,.6)", .6 * s);
  }
  // The signal mirror's glint: a pulsing four-point star at the castaway's hand (dynamic only).
  function drawGlint(x, p, s, t) {
    const r = (5 + Math.sin(t * 6) * 1.6) * s, a = .55 + .35 * Math.sin(t * 6);
    line(x, { x: p.x - r, y: p.y }, { x: p.x + r, y: p.y }, "rgba(255,244,190," + a.toFixed(2) + ")", 1.1 * s);
    line(x, { x: p.x, y: p.y - r }, { x: p.x, y: p.y + r }, "rgba(255,244,190," + a.toFixed(2) + ")", 1.1 * s);
    ell(x, p.x, p.y, 2 * s, 2 * s, "rgba(255,250,220,.9)");
  }
  // A drying rack: two posts and a crossbar, with strips hanging when food is on it (pale while drying, dark once ready).
  // part: "base" is the static frame, "strips" the swaying food repainted per frame; no part paints both.
  function drawRack(x, p, s, t, drying, part) {
    if (part !== "strips") {
      ell(x, p.x, p.y + 2 * s, 9 * s, 3 * s, "rgba(0,0,0,.3)");
      for (const dx of [-7, 7]) poly(x, [pt(p, s, dx - .8, 2.6), pt(p, s, dx + .8, 2.6), pt(p, s, dx + .5, -11), pt(p, s, dx - .5, -11)], "#6b4a2e");
      line(x, pt(p, s, -8.6, -10.4), pt(p, s, 8.6, -10.4), "#7d5836", 1.4 * s);
      line(x, pt(p, s, -7, -4), pt(p, s, 7, -4), "rgba(107,74,46,.55)", .8 * s);
    }
    if (part === "base") return;
    for (const d of drying || []) for (let n = 0; n < 3; n++) {
      const dx = -4.6 + n * 4.6, sway = Math.sin(t * 1.8 + dx) * .5;
      poly(x, [pt(p, s, dx - 1.3, -10.2), pt(p, s, dx + 1.3, -10.2), pt(p, s, dx + .9 + sway, -4.6), pt(p, s, dx - .9 + sway, -4.6)], d.ready ? "#8a5a34" : "#c98a6a");
    }
  }
  // A set trap, small and still, so it is painted into the static layers like a rack frame: a snare is a cord loop under a bent
  // stick, a fish trap a woven basket cone at the water's edge.
  function drawTrap(x, p, s, kind) {
    ell(x, p.x, p.y + 2 * s, 8 * s, 2.6 * s, "rgba(0,0,0,.3)");
    if (kind === "fishtrap") {
      poly(x, [pt(p, s, -7, 2.6), pt(p, s, 7, 2.6), pt(p, s, 4.6, -6), pt(p, s, -4.6, -6)], "#a9825a");
      for (const dx of [-4, -1.4, 1.4, 4]) line(x, pt(p, s, dx, -6), pt(p, s, dx * 1.5, 2.6), "rgba(90,64,36,.65)", .8 * s);
      line(x, pt(p, s, -5.8, -2), pt(p, s, 5.8, -2), "rgba(90,64,36,.55)", .8 * s);
      ell(x, p.x, p.y - 6 * s, 4.6 * s, 1.6 * s, "#5d4028");
    } else {
      ell(x, p.x, p.y + 1.6 * s, 6.4 * s, 2.4 * s, "rgba(217,201,163,.9)");
      ell(x, p.x, p.y + 1.6 * s, 4.4 * s, 1.5 * s, "rgba(0,0,0,.18)");
      line(x, pt(p, s, 6, 2.4), pt(p, s, 8.6, -9), "#6b4a2e", 1.2 * s);
      line(x, pt(p, s, 8.6, -9), pt(p, s, 1, -1), "rgba(217,201,163,.95)", .8 * s);
      poly(x, [pt(p, s, -2, .6), pt(p, s, 1.6, .6), pt(p, s, -.2, -2.6)], "#7d9b4a");
    }
  }
  // Buildings (expansion E), still like a rack frame so they paint into the static layers. A hut keeps
  // the shelter's pennant (part "pennant" is the fluttering flag repainted per frame, as drawTent).
  function drawHut(x, p, s, t, part) {
    if (part !== "pennant") {
      ell(x, p.x, p.y + 2.4 * s, 12 * s, 4.2 * s, "rgba(0,0,0,.32)");
      poly(x, [pt(p, s, -9.5, 3), pt(p, s, 0, 3), pt(p, s, 0, -8), pt(p, s, -9.5, -5)], "#a9825a");
      poly(x, [pt(p, s, 0, 3), pt(p, s, 9.5, 3), pt(p, s, 9.5, -5), pt(p, s, 0, -8)], "#8a6a44");
      for (const dx of [-7, -4, 4, 7]) line(x, pt(p, s, dx, 3), pt(p, s, dx, -5.6), "rgba(90,64,36,.45)", .7 * s);
      poly(x, [pt(p, s, -11.5, -4.6), pt(p, s, 0, -16.5), pt(p, s, 0, -7.6)], "#c9a86a");
      poly(x, [pt(p, s, 0, -16.5), pt(p, s, 11.5, -4.6), pt(p, s, 0, -7.6)], "#a8844e");
      for (const dx of [-7.5, -4, 4, 7.5]) line(x, pt(p, s, dx, -6.4), pt(p, s, dx * .35, -14.6), "rgba(120,90,45,.5)", .7 * s);
      poly(x, [pt(p, s, -2.6, 3), pt(p, s, 2.6, 3), pt(p, s, 2.2, -4.6), pt(p, s, -2.2, -4.6)], "#6e5136");
      line(x, pt(p, s, 0, 3), pt(p, s, 0, -4.6), "rgba(40,28,16,.6)", .8 * s);
      ell(x, p.x + 6.4 * s, p.y - 1.6 * s, 1.7 * s, 1.3 * s, "#3a2e1e");
    }
    if (part === "base") return;
    const fl = Math.sin(t * 5) * 1.2;
    line(x, pt(p, s, 0, -16.5), pt(p, s, 0, -21), "#6b4a2e", 1 * s);
    poly(x, [pt(p, s, 0, -21), pt(p, s, 5.4, -19.6 + fl * .4), pt(p, s, 0, -18.2)], "#c2543f");
  }
  function drawStore(x, p, s) {
    ell(x, p.x, p.y + 2.2 * s, 10 * s, 3.6 * s, "rgba(0,0,0,.3)");
    ell(x, p.x, p.y + 1.2 * s, 8.6 * s, 3.4 * s, "#6e5136");
    ell(x, p.x, p.y + .4 * s, 7.4 * s, 2.9 * s, "#83643f");
    poly(x, [pt(p, s, -6.4, .8), pt(p, s, 0, -2.6), pt(p, s, 6.4, .8), pt(p, s, 0, 3.4)], "#a9825a");
    line(x, pt(p, s, -6.4, .8), pt(p, s, 6.4, .8), "rgba(90,64,36,.55)", .8 * s);
    line(x, pt(p, s, -3.2, -1), pt(p, s, -3.2, 2.2), "rgba(90,64,36,.45)", .7 * s);
    line(x, pt(p, s, 3.2, -1), pt(p, s, 3.2, 2.2), "rgba(90,64,36,.45)", .7 * s);
    ell(x, p.x, p.y + .4 * s, 1.5 * s, .8 * s, "#5d4028");
    for (const [dx, dy] of [[-8.4, 1.8], [-5, 3.2], [5, 3.2], [8.4, 1.8], [0, -2.8]]) ell(x, p.x + dx * s, p.y + dy * s, 1.6 * s, 1 * s, "#8a8f93");
  }
  function drawFirepit(x, p, s, lv = 1) {
    ell(x, p.x, p.y + 2.4 * s, 10.5 * s, 3.8 * s, "rgba(0,0,0,.32)");
    ell(x, p.x, p.y + 1 * s, 8.8 * s, 3.4 * s, "#5d5f5a");
    ell(x, p.x, p.y + .6 * s, 6.6 * s, 2.5 * s, "#3a3630");
    ell(x, p.x - 1.4 * s, p.y + .4 * s, 3.6 * s, 1.4 * s, "#6b6560");
    for (let n = 0; n < 9; n++) {
      const a = n / 9 * Math.PI * 2, sx = Math.cos(a) * 8.2, sy = 1 + Math.sin(a) * 3;
      ell(x, p.x + sx * s, p.y + sy * s, 2.3 * s, 1.7 * s, n % 2 ? "#8a8f93" : "#76786f");
      ell(x, p.x + sx * .92 * s, p.y + (sy - 1.7) * s, 1.9 * s, 1.4 * s, n % 2 ? "#9aa0a4" : "#83867f");
    }
    if (lv >= 2) { // clay hearth: a baked dome over the back half
      x.fillStyle = lv >= 3 ? "#7d7a72" : "#a4714f"; x.beginPath();
      x.ellipse(p.x, p.y - 1 * s, 8.6 * s, 6.4 * s, 0, Math.PI, 0); x.fill();
      x.fillStyle = lv >= 3 ? "#8f8c83" : "#b9835c"; x.beginPath();
      x.ellipse(p.x - 2 * s, p.y - 2.6 * s, 5.4 * s, 3.8 * s, -.4, Math.PI, 0); x.fill();
      ell(x, p.x, p.y + .8 * s, 5.6 * s, 2.2 * s, "#2e2a24"); // the mouth
    }
    if (lv >= 3) { // stone fireplace: chimney stack with a cap
      x.fillStyle = "#6f6c64"; x.fillRect(p.x + 3.4 * s, p.y - 17 * s, 4.6 * s, 11 * s);
      x.fillStyle = "#83807a"; x.fillRect(p.x + 3.4 * s, p.y - 17 * s, 1.8 * s, 11 * s);
      x.fillStyle = "#5d5a52"; x.fillRect(p.x + 2.8 * s, p.y - 18.4 * s, 5.8 * s, 1.6 * s);
      ell(x, p.x + 5.7 * s, p.y - 17.6 * s, 1.7 * s, .7 * s, "#3a3630");
    }
  }
  function drawLookout(x, p, s) {
    ell(x, p.x, p.y + 2.6 * s, 10 * s, 3.6 * s, "rgba(0,0,0,.3)");
    for (const [dx, top] of [[-7.5, -4.6], [7.5, -4.6], [-4.6, -3.2], [4.6, -3.2]])
      line(x, pt(p, s, dx, 3), pt(p, s, top, -21), "#6b4a2e", 1.5 * s);
    line(x, pt(p, s, -6.4, -7), pt(p, s, 6.4, -13), "rgba(107,74,46,.75)", 1 * s);
    line(x, pt(p, s, 6.4, -7), pt(p, s, -6.4, -13), "rgba(107,74,46,.75)", 1 * s);
    line(x, pt(p, s, -5.6, -15.5), pt(p, s, 5.6, -15.5), "rgba(107,74,46,.6)", .9 * s);
    poly(x, [pt(p, s, -8.6, -20.4), pt(p, s, 0, -23.4), pt(p, s, 8.6, -20.4), pt(p, s, 0, -17.6)], "#a9825a");
    poly(x, [pt(p, s, -8.6, -20.4), pt(p, s, 8.6, -20.4), pt(p, s, 8.6, -18.8), pt(p, s, -8.6, -18.8)], "#83643f");
    for (const dx of [-8, -4, 0, 4, 8]) line(x, pt(p, s, dx, -20.2 + Math.abs(dx) * .18), pt(p, s, dx, -24.4 + Math.abs(dx) * .18), "#7d5836", .9 * s);
    line(x, pt(p, s, -8.4, -24.2), pt(p, s, 0, -26.2), "#7d5836", 1 * s);
    line(x, pt(p, s, 0, -26.2), pt(p, s, 8.4, -24.2), "#7d5836", 1 * s);
    line(x, pt(p, s, 2.2, 3), pt(p, s, 1.4, -18.6), "#7d5836", 1.1 * s);
    line(x, pt(p, s, 5.4, 3), pt(p, s, 4.4, -18.6), "#7d5836", 1.1 * s);
    for (let n = 0; n < 5; n++) line(x, pt(p, s, 2.1 - n * .16, -1 - n * 4), pt(p, s, 5.3 - n * .2, -1 - n * 4), "rgba(125,88,54,.85)", .9 * s);
    line(x, pt(p, s, -6, -22.4), pt(p, s, -6, -28.6), "#6b4a2e", 1 * s);
    poly(x, [pt(p, s, -6, -28.6), pt(p, s, -1.2, -27.4), pt(p, s, -6, -26.2)], "#e8b04a");
  }
  function drawGarden(x, p, s, planted, ripe) {
    ell(x, p.x, p.y + 2.4 * s, 11.5 * s, 4 * s, "rgba(0,0,0,.28)");
    poly(x, [pt(p, s, -10.5, 1.6), pt(p, s, 0, -3.6), pt(p, s, 10.5, 1.6), pt(p, s, 0, 6.4)], "#4a3520");
    poly(x, [pt(p, s, -9, 1.2), pt(p, s, 0, -2.6), pt(p, s, 9, 1.2), pt(p, s, 0, 5.4)], "#5d4326");
    for (const dy of [-1.2, .8, 2.8]) line(x, pt(p, s, -7.6 + Math.abs(dy) * .8, dy + 1.4), pt(p, s, 7.6 - Math.abs(dy) * .8, dy + 1.4), "rgba(40,26,14,.55)", 1 * s);
    for (const [dx, dy] of [[-10, .4], [-5, -2], [0, -3.2], [5, -2], [10, .4], [-5, 4.6], [5, 4.6]])
      line(x, pt(p, s, dx, dy + 2.6), pt(p, s, dx, dy - 2.2), "#7d5836", 1.1 * s);
    line(x, pt(p, s, -10, -1.2), pt(p, s, 0, -4.6), "rgba(125,88,54,.8)", .8 * s);
    line(x, pt(p, s, 0, -4.6), pt(p, s, 10, -1.2), "rgba(125,88,54,.8)", .8 * s);
    if (planted) for (const [dx, dy] of [[-6, .6], [-2, -.8], [2.4, -.4], [6.4, 1], [-3.6, 2.6], [1.2, 3], [5.4, 3.4]]) {
      ell(x, p.x + dx * s, p.y + (dy - 1.6) * s, 2.3 * s, 1.8 * s, ripe ? "#33703f" : "#4a8a4a");
      ell(x, p.x + (dx - .7) * s, p.y + (dy - 2.4) * s, 1.4 * s, 1.1 * s, ripe ? "#3d7f47" : "#5d9b52");
      if (ripe) for (const [bx, by] of [[-1.2, -1.8], [.8, -2.6], [0, -1]]) ell(x, p.x + (dx + bx) * s, p.y + (dy + by) * s, .62 * s, .62 * s, "#c94a5a");
    }
  }
  function drawBench(x, p, s) {
    ell(x, p.x, p.y + 2.4 * s, 11 * s, 3.8 * s, "rgba(0,0,0,.3)");
    for (const dx of [-7.5, 7.5]) line(x, pt(p, s, dx, 2.6), pt(p, s, dx * .82, -5.4), "#6b4a2e", 1.6 * s);
    for (const dx of [-4.6, 4.6]) line(x, pt(p, s, dx, 3.4), pt(p, s, dx * .9, -4.2), "#7d5836", 1.4 * s);
    line(x, pt(p, s, -7, -.6), pt(p, s, 7, -.6), "rgba(107,74,46,.7)", 1 * s); // stretcher
    poly(x, [pt(p, s, -10.5, -5.2), pt(p, s, 0, -8.6), pt(p, s, 10.5, -5.2), pt(p, s, 0, -1.8)], "#c9a86a"); // the flat top
    poly(x, [pt(p, s, -10.5, -5.2), pt(p, s, 10.5, -5.2), pt(p, s, 10.5, -3.4), pt(p, s, -10.5, -3.4)], "#a9825a");
    for (const dx of [-6, -2, 2, 6]) line(x, pt(p, s, dx, -6.9 + Math.abs(dx) * .16), pt(p, s, dx, -3.6 + Math.abs(dx) * .16), "rgba(120,90,45,.5)", .7 * s); // plank seams
    ell(x, p.x - 4.4 * s, p.y - 6.2 * s, 2 * s, 1.2 * s, "#8a8f93"); // a stone waiting to be worked
    line(x, pt(p, s, 2.6, -5.6), pt(p, s, 6.4, -7.4), "#6b4a2e", 1.1 * s); // a tool laid down
    poly(x, [pt(p, s, 5.6, -8.6), pt(p, s, 8.2, -8.6), pt(p, s, 8.2, -6.8), pt(p, s, 5.6, -6.8)], "#76786f");
    ell(x, p.x + 8.6 * s, p.y + 2.8 * s, 2.4 * s, 1.1 * s, "#c9a86a"); // offcuts underneath
    ell(x, p.x - 8.8 * s, p.y + 3 * s, 1.8 * s, .9 * s, "#a9825a");
  }
  // A raft on the shore, still as a rack frame so it paints into the static layers: lashed logs, a mast and
  // a leaf sail, torn when the hull is battered.
  function drawRaft(x, p, s, hull = 100) {
    ell(x, p.x, p.y + 2.2 * s, 11 * s, 3 * s, "rgba(0,0,0,.3)");
    for (let n = -2; n <= 2; n++) {
      const dx = n * 3.6, dy = Math.abs(n) * .7;
      poly(x, [pt(p, s, dx - 1.6, 1.6 + dy), pt(p, s, dx + 1.6, 1.6 + dy), pt(p, s, dx + 1.2, -3.4 + dy), pt(p, s, dx - 1.2, -3.4 + dy)], n % 2 ? "#8a6238" : "#75522e");
      ell(x, p.x + dx * s, p.y + (1.8 + dy) * s, 1.5 * s, .8 * s, "#c9a86a");
    }
    line(x, pt(p, s, -8.6, -.6), pt(p, s, 8.6, -.6), "#5a4630", 1.1 * s); // lashings
    line(x, pt(p, s, -8.6, -2.6), pt(p, s, 8.6, -2.6), "#5a4630", 1.1 * s);
    line(x, pt(p, s, 0, -2), pt(p, s, 0, -17), "#6b4a2e", 1.6 * s); // mast
    if (hull >= 60) poly(x, [pt(p, s, .8, -16.4), pt(p, s, 8.6, -4.4), pt(p, s, .8, -4.4)], "#e8dcc0");
    else poly(x, [pt(p, s, .8, -16.4), pt(p, s, 5.4, -9), pt(p, s, 2.6, -10.4), pt(p, s, 6.8, -4.4), pt(p, s, .8, -4.4)], "#d9c9a8"); // torn sail
    poly(x, [pt(p, s, -.8, -15), pt(p, s, -6.4, -6), pt(p, s, -.8, -6)], "#d9c9a8");
    line(x, pt(p, s, 0, -17), pt(p, s, 8.6, -3), "rgba(90,70,48,.8)", .8 * s);
    line(x, pt(p, s, 0, -17), pt(p, s, -8.6, -3), "rgba(90,70,48,.8)", .8 * s);
  }
  // A found place, still as a rack frame, so it paints into the static layers: the wreck's ribs and
  // broken mast on the shore (sparser once searched), a cave mouth in the rock, a spring pool ringed
  // with stones. Only found sites reach the painter (hud.js scene), so the map gives nothing away.
  function drawSite(x, p, s, kind, looted) {
    ell(x, p.x, p.y + 2.4 * s, 11 * s, 3.6 * s, "rgba(0,0,0,.3)");
    if (kind === "wreck") {
      poly(x, [pt(p, s, -11, 3), pt(p, s, 9, 3), pt(p, s, 6.4, -2.6), pt(p, s, -7.4, -3.4)], "#6e5136"); // hull, half-buried
      poly(x, [pt(p, s, -11, 3), pt(p, s, 9, 3), pt(p, s, 7.6, .4), pt(p, s, -9.2, -.4)], "#83643f");
      for (const dx of looted ? [-6, 1, 7] : [-8, -4, 0, 4, 7.6]) // ribs sticking up
        line(x, pt(p, s, dx, -2.6), pt(p, s, dx + 1.6, -10.5 + Math.abs(dx) * .45), "#5d4028", 1.3 * s);
      line(x, pt(p, s, -2, -3), pt(p, s, 2.6, -17), "#6b4a2e", 1.5 * s); // broken mast, leaning
      line(x, pt(p, s, 2.6, -17), pt(p, s, 7.4, -12.4), "rgba(217,201,163,.8)", .7 * s); // a scrap of sail
      poly(x, [pt(p, s, 2.6, -17), pt(p, s, 7.4, -12.4), pt(p, s, 3.4, -12.8)], "rgba(217,201,163,.55)");
      if (!looted) ell(x, p.x + 4.6 * s, p.y - 1.2 * s, 2.2 * s, 1.6 * s, "#a9825a"); // a crate still in her
    } else if (kind === "cave") {
      poly(x, [pt(p, s, -10, 3), pt(p, s, 10, 3), pt(p, s, 7, -9), pt(p, s, 2, -14), pt(p, s, -5, -13), pt(p, s, -9, -6)], "#7d7f7a"); // the rock face
      poly(x, [pt(p, s, 0, 3), pt(p, s, 10, 3), pt(p, s, 7, -9), pt(p, s, 2, -14), pt(p, s, 0, -12)], "#8a8f93");
      poly(x, [pt(p, s, -4.6, 3), pt(p, s, 4.6, 3), pt(p, s, 3.4, -5.4), pt(p, s, 0, -9.6), pt(p, s, -3.4, -5.4)], "#241c14"); // the mouth
      poly(x, [pt(p, s, -3, 3), pt(p, s, 3, 3), pt(p, s, 2, -4), pt(p, s, 0, -7.4), pt(p, s, -2, -4)], "#120d08");
      for (const dx of [-7.6, 6.8, 8.8]) ell(x, p.x + dx * s, p.y + 2.2 * s, 1.7 * s, 1.1 * s, "#9aa0a4"); // fallen stones
      ell(x, p.x - 6 * s, p.y - 8.6 * s, 2.4 * s, 1.1 * s, "rgba(90,130,80,.7)"); // moss
    } else { // spring
      ell(x, p.x, p.y + 1.6 * s, 9.6 * s, 3.8 * s, "#5d7a52"); // damp green ring
      ell(x, p.x, p.y + 1.2 * s, 7.8 * s, 3 * s, "#3d7ea6"); // the pool
      ell(x, p.x - 1.6 * s, p.y + .6 * s, 4.6 * s, 1.7 * s, "#5fa8c9");
      ell(x, p.x - 2.6 * s, p.y + .2 * s, 2 * s, .8 * s, "rgba(220,245,255,.85)"); // light on the water
      for (const [dx, dy] of [[-8.6, 1], [-5.4, -1.6], [0, -2.6], [5.6, -1.4], [8.6, 1.2], [4, 3.4], [-4.4, 3.6]])
        ell(x, p.x + dx * s, p.y + dy * s, 1.6 * s, 1 * s, "#8a8f93"); // stones round the edge
      line(x, pt(p, s, 0, -2.2), pt(p, s, .8, -5.4), "rgba(190,225,250,.8)", .9 * s); // where it bubbles up
    }
  }
  // ---- Water reflections (brainstorm 6). A still thing on the shore reflects in the water tile in front of it
  // (screen-down neighbours), as a flipped, tapering silhouette smudge with streaks under it. Still reflections
  // bake into the water tile's static band (zero warm-frame ops; rows and structure positions are already in the
  // cache key, so a new hut or a moved raft rebuilds them). Only ripple streaks over the nearest few, and the
  // player/dog reflections, repaint per frame. kindsAt(i, j) lists the still things on a tile (cache statics or
  // the direct path's tile map); the strongest source wins so a shore reads as one reflected treeline, not muddle.
  const REFLECT = { // colour (alpha appended), length and half-width in sprite units
    tree: ["rgba(22,64,38,", 14, 7], palm: ["rgba(28,88,52,", 13, 5.5], hut: ["rgba(146,110,66,", 12, 8],
    tent: ["rgba(160,128,80,", 10, 7], lookout: ["rgba(108,78,48,", 16, 5], raft: ["rgba(170,140,92,", 11, 8],
    wreck: ["rgba(104,78,50,", 10, 8], grave: ["rgba(150,140,118,", 8, 4.5], rock: ["rgba(118,124,120,", 9, 7],
    hill: ["rgba(88,104,58,", 10, 8]
  };
  function reflectionSource(rows, kindsAt, i, j) {
    let best = null;
    for (const [si, sj] of [[i, j - 1], [i - 1, j], [i - 1, j - 1]]) { // the land behind the water, screen-up
      if (sj < 0 || si < 0 || sj >= rows.length || si >= rows[0].length) continue;
      const k = rows[sj][si]; if (k === "W") continue;
      const kinds = kindsAt ? kindsAt(si, sj) || [] : [];
      let kind = null, score = 0;
      for (const c of kinds) {
        const name = c.startsWith("site:wreck") ? "wreck" : c.startsWith("raft") ? "raft" : c;
        if (["hut", "tent", "lookout", "raft", "wreck", "grave"].includes(name) && score < 5) { kind = name; score = 5 }
      }
      if (!kind && k === "F") { kind = "tree"; score = 4 }
      else if (!kind && k === "S" && jitter(si, sj) > .62) { kind = "palm"; score = 3 } // the same palm drawTile plants
      else if (!kind && (k === "R" || k === "H")) { kind = k === "R" ? "rock" : "hill"; score = 2 }
      if (kind && (!best || score > best.score)) best = { kind, si, sj, score };
    }
    return best;
  }
  function drawReflection(x, v, rows, i, j, src, s) {
    const [col, len, hw] = REFLECT[src.kind], p = spot(v, rows, i, j), q = spot(v, rows, src.si, src.sj);
    const bx = (p.x + q.x) / 2 + (jitter(i * 3, j * 7) - .5) * 2 * s, by = (p.y + q.y) / 2 + 1.6 * s;
    poly(x, [{ x: bx - hw * s, y: by }, { x: bx + hw * s, y: by }, { x: bx + hw * .34 * s, y: by + len * s }, { x: bx - hw * .34 * s, y: by + len * s }], col + ".24)");
    ell(x, bx + (jitter(i, j * 3) - .5) * 3 * s, by + len * .45 * s, hw * .82 * s, 1.5 * s, col + ".14)");
    ell(x, bx + (jitter(i * 5, j) - .5) * 4 * s, by + len * .82 * s, hw * .55 * s, 1.2 * s, col + ".08)");
  }
  // Ripple streaks over a reflected tile, wobbling with t (frozen at t=0 under reduced motion, like sparkle).
  // The caller caps how many tiles ripple and how near they must be; one batched stroke for the whole set.
  function drawRipples(x, v, rows, tiles, s, t) {
    const segs = [];
    for (const [i, j] of tiles) {
      const p = spot(v, rows, i, j), wob = Math.sin(t * 2.1 + i * 1.7 + j * 2.3) * 1.6 * s;
      segs.push([{ x: p.x - 6 * s + wob, y: p.y - 1 * s }, { x: p.x + 2 * s + wob, y: p.y - 1 * s }]);
      segs.push([{ x: p.x - 2 * s - wob, y: p.y + 3.4 * s }, { x: p.x + 6 * s - wob, y: p.y + 3.4 * s }]);
    }
    if (segs.length) lines(x, segs, "rgba(220,242,255,.34)", 1.1 * s);
  }
  // The player or dog reflected in the water in front of them: a flipped smudge that wobbles with t.
  // Returns the water tile used, or null when no water is in front (behind-water never reflects).
  function figureWater(rows, i, j) {
    for (const [wi, wj] of [[i + 1, j + 1], [i + 1, j], [i, j + 1]])
      if (wj >= 0 && wi >= 0 && wj < rows.length && wi < rows[0].length && rows[wj][wi] === "W") return [wi, wj];
    return null;
  }
  function drawFigureReflection(x, v, rows, fig, water, s, t, dog) {
    const p = Iso.toScreen(v, fig.x + .5, fig.y + .5), q = spot(v, rows, water[0], water[1]);
    const bx = (p.x + q.x) / 2 + Math.sin(t * 2.3 + fig.x) * 1.1 * s, by = (p.y + q.y) / 2 + 2.4 * s;
    const len = (dog ? 7 : 11) * s, hw = (dog ? 5.5 : 3.6) * s;
    poly(x, [{ x: bx - hw, y: by }, { x: bx + hw, y: by }, { x: bx + hw * .4, y: by + len }, { x: bx - hw * .4, y: by + len }],
      dog ? "rgba(122,82,46,.22)" : "rgba(188,78,58,.22)");
    if (!dog) ell(x, bx, by + len + 1.2 * s, 2.4 * s, 1.7 * s, "rgba(240,207,160,.18)"); // his head, furthest down
  }

  // ---- Footprints (brainstorm 6): the recent trail, scene-only (the view remembers where he walked; nothing is
  // saved). o.prints is oldest-first [{ x, y, age (seconds), dog }], capped here at the last 18 however many are
  // passed. Prints hold in sand and mud, faint on grass and forest, none on rock or water; winter snow holds
  // them stronger, rain washes them out. Grouped by diagonal band so front tiles occlude them exactly, and
  // batched by alpha bucket within a band, so a full trail costs a few dozen ops at most.
  const PRINT_ALPHA = [.14, .24, .36, .52];
  function printGroups(v, rows, o, s, vp) {
    const list = (Array.isArray(o.prints) ? o.prints : []).filter(q => q && Number.isInteger(q.x) && Number.isInteger(q.y)
      && q.y >= 0 && q.y < rows.length && q.x >= 0 && q.x < rows[0].length).slice(-18);
    const groups = new Map(), ground = { S: 1, M: 1, G: .55, F: .5, H: .45 };
    const sky = { drizzle: .65, rain: .4, storm: .25, thunder: .25, fog: .85 }[o.weather] ?? 1;
    const season = o.season === "winter" ? 1.35 : o.season === "autumn" ? .9 : 1;
    list.forEach((q, idx) => {
      const g = ground[rows[q.y][q.x]]; if (!g) return;
      const age = Number.isFinite(q.age) && q.age > 0 ? q.age : 0;
      const a = .58 * g * season * sky * Math.max(0, 1 - age / 90) * (.35 + .65 * (idx + 1) / list.length);
      if (a < .04) return;
      const p = spot(v, rows, q.x, q.y);
      if (vp && (p.x + 8 < vp.x || p.x - 8 > vp.x + vp.width || p.y + 8 < vp.y || p.y - 8 > vp.y + vp.height)) return;
      const prev = list[idx - 1], next = list[idx + 1]; // step sideways off the line of travel, alternating feet
      let dx = (next ? next.x : q.x) - (prev ? prev.x : q.x), dy = (next ? next.y : q.y) - (prev ? prev.y : q.y);
      const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
      const side = (idx % 2 ? 1 : -1) * (q.dog ? 1.4 : 2.3) * s;
      const cx = p.x + (dx - dy) * side * .7, cy = p.y + (dx + dy) * side * .35 + 1.2 * s;
      const bucket = a < .19 ? 0 : a < .30 ? 1 : a < .44 ? 2 : 3, band = q.x + q.y;
      if (!groups.has(band)) groups.set(band, [[], [], [], []]);
      groups.get(band)[bucket].push([cx, cy, (q.dog ? 1.5 : 2.4) * s, (q.dog ? .8 : 1.2) * s]);
    });
    return groups;
  }
  function drawPrintGroup(x, group) {
    if (!group) return;
    group.forEach((list, b) => { if (list.length) ells(x, list, "rgba(58,42,26," + PRINT_ALPHA[b] + ")") });
  }

  // Wind by weather code, for smoke drift (and how hard flames lean): calm air lets a column rise straight,
  // storm air tears it sideways. Pure in the code, so the picture stays deterministic in t.
  const WIND = { calm: 0, clear: .18, fog: .1, heat: .15, overcast: .25, cold: .3, drizzle: .35, rain: .55, storm: 1, thunder: 1 };
  // part: "base" is the static stones and logs, "flames" the fire itself repainted per frame; no part paints both.
  // opts: { signal } a signal fire (bigger pile, taller flames, a tall smoke column a ship could see, painted in
  // full however far away it is — that is its job), { wind } 0..1 drift, { far } level of detail for a campfire
  // well away from the player and screen centre (fewer puffs and embers, same silhouette).
  function drawFire(x, p, s, t, part, opts = {}) {
    const signal = !!opts.signal, wind = Number.isFinite(opts.wind) ? opts.wind : .18;
    if (part !== "flames") {
      ell(x, p.x, p.y + 2 * s, (signal ? 11 : 8.5) * s, (signal ? 4 : 3.2) * s, "rgba(0,0,0,.3)");
      const stones = signal ? 7 : 5;
      for (let n = 0; n < stones; n++) { const a = n / stones * Math.PI * 2, r = signal ? 8.4 : 6.4; ell(x, p.x + Math.cos(a) * r * s, p.y + 1.6 * s + Math.sin(a) * 2.2 * s, 1.7 * s, 1.2 * s, "#7d7f7a") }
      poly(x, [pt(p, s, -6, 3.4), pt(p, s, -5, .4), pt(p, s, 6, 3.4), pt(p, s, 5, 6.2)], "#4a3220");
      poly(x, [pt(p, s, -5.4, 5.6), pt(p, s, 5.4, .2), pt(p, s, 6.2, 2.4), pt(p, s, -4.6, 7.4)], "#5d4028");
      if (signal) { // a proper pyre: crossed logs stacked high, green boughs on top for smoke
        poly(x, [pt(p, s, -6.4, .6), pt(p, s, 6.4, .6), pt(p, s, 3.4, -6.4), pt(p, s, -3.4, -6.4)], "#5d4028");
        poly(x, [pt(p, s, -4.6, -3.4), pt(p, s, 4.6, -3.4), pt(p, s, 2, -9), pt(p, s, -2, -9)], "#4a3220");
        ell(x, p.x, p.y - 8.6 * s, 4.6 * s, 2 * s, "#3d6b3a");
      }
    }
    if (part === "base") return;
    // Layered flames that lean and breathe (downwind), embers rising, and a smoke column: puffs born at the
    // flames, swelling and fading as they climb, drifting further the higher (and windier) they get. Embers and
    // puffs batch by alpha bucket, so the whole column costs a handful of fills however tall it is.
    const fl = Math.sin(t * 9 + p.x) * .14 + Math.sin(t * 23 + p.y) * .07, h = (signal ? 19 : 13) * (1 + fl), w = signal ? 6.8 : 5;
    const lean = wind * 5;
    poly(x, [pt(p, s, -w, 1), pt(p, s, w, 1), pt(p, s, fl * 9 + lean, -h)], "#e8742a");
    poly(x, [pt(p, s, -w * .68, 1), pt(p, s, w * .68, 1), pt(p, s, fl * 7 + lean * .8, -h * .72)], "#f59a3c");
    poly(x, [pt(p, s, -w * .36, 1), pt(p, s, w * .36, 1), pt(p, s, fl * 5 + lean * .6, -h * .46)], "#ffd25a");
    const seed = (p.x % 7) * .13 + (p.y % 5) * .07;
    const embers = [[], []], nE = opts.far && !signal ? 2 : 4;
    for (let n = 0; n < nE; n++) {
      const ph = (t * .55 + n / nE + seed) % 1, r = Math.max(.3, (1 - ph * .6)) * s;
      embers[ph < .5 ? 0 : 1].push([p.x + (Math.sin(ph * 9 + n * 2) * 2.4 + wind * ph * 9) * s, p.y - (6 + ph * (signal ? 24 : 15)) * s, r, r]);
    }
    if (embers[0].length) ells(x, embers[0], "rgba(255,180,80,.72)");
    if (embers[1].length) ells(x, embers[1], "rgba(255,180,80,.30)");
    const puffs = [[], [], []], nP = signal ? 9 : opts.far ? 4 : 6, rise = signal ? 62 : 32;
    for (let n = 0; n < nP; n++) {
      const ph = (t * (signal ? .11 : .15) + n / nP + seed) % 1;
      const px = p.x + (Math.sin(ph * 5 + n * 1.7) * 2 + wind * ph * ph * (signal ? 34 : 24)) * s;
      const py = p.y - (h * .8 + ph * rise) * s, r = ((signal ? 2.6 : 2) + ph * (signal ? 8.5 : 5.5)) * s;
      puffs[ph < .34 ? 0 : ph < .67 ? 1 : 2].push([px, py, r, r * .78]);
    }
    const smokeA = signal ? [.38, .27, .16] : [.30, .21, .12];
    puffs.forEach((list, b) => { if (list.length) ells(x, list, "rgba(216,222,218," + smokeA[b] + ")") });
  }
  // The castaway, animated by what he is doing. pose is an act name (chop, fish, sleep, ...), "walk", or null for idle.
  // Every pose is a few numbers over time: a crouch, a lean, where each hand is, and an optional tool or effect.
  function poseOf(pose, t) {
    const P = Math.PI, sin = Math.sin;
    let bob = sin(t * 2) * .45, lean = 0, crouch = 0, swing = 0;
    let handL = [-4.7, -4.9], handR = [4.7, -4.9], tool = null, lying = false, sitting = false, kneel = false;
    const cyc = (speed, ph = 0) => (t * speed + ph) % 1; // 0..1 loop
    // Sibling acts that share a family (bending to work, hammering) still differ: a per-act phase, pace and
    // depth from the act name, so no two acts paint the same picture. Deterministic, like everything here.
    const hash = typeof pose === "string" ? [...pose].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 7) : 0;
    const ph = (hash % 7) / 7;
    switch (pose) {
      case "walk": bob = Math.abs(sin(t * 9)) * 1.5; swing = sin(t * 9) * 2.6;
        handL = [-4.7, -4.9 - swing * .55]; handR = [4.7, -4.9 + swing * .55]; break;
      case "chop": { const k = cyc(.9), up = k < .55 ? k / .55 : 1 - (k - .55) / .45; // raise slow, strike fast
        lean = up * 2.2; crouch = up * 1.2; handL = [1.5 + up * 2, -11 + up * 4.5]; handR = [3 + up * 2, -9.6 + up * 4.5]; tool = "axe"; break }
      case "fish": { const cast = Math.max(0, sin(t * .85)) ** 6; // mostly still, now and then a cast flicks the rod
        crouch = .8; lean = .8 + cast * 1.6; handL = [3.4, -6.4 + sin(t * 1.8) * .5 - cast * 3]; handR = [5, -5.6 + sin(t * 1.8) * .5 - cast * 4.4]; tool = "rod"; break }
      case "hunt": { const k = cyc(.7), th = k < .6 ? 0 : sin((k - .6) / .4 * P); // crouch, then thrust
        crouch = 2.4; lean = 1.4 + th * 2; handL = [2 + th * 3.4, -6.8]; handR = [4.6 + th * 3.4, -6]; tool = "spear"; break }
      case "bow": { const draw = (sin(t * .9) + 1) / 2; // bow arm out, string hand drawn to the cheek, aim swaying
        crouch = .7; lean = .6 + sin(t * 1.3) * .35; handL = [7.6, -9.6 + sin(t * 1.3) * .5]; handR = [2.6 - draw * 1.6, -10.8 + sin(t * 1.3) * .5]; tool = "bow"; break }
      case "forage": case "bed": case "dry": case "collect": case "check": case "fill": case "gather": case "search": case "stash": case "retrieve": { const bend = (sin(t * (2 + (hash % 3) * .35) + ph * 6.3) + 1) / 2, deep = .82 + (hash % 4) * .14;
        crouch = bend * 2.6 * deep; lean = bend * 2.4 * deep; handL = [-3.4, -4.6 + bend * 2.6]; handR = [3.8 + (hash % 3) * .5, -4.4 + bend * 3];
        tool = pose == "fill" ? "cup" : pose == "dry" || pose == "collect" ? "strip" : pose == "check" || pose == "search" ? "snare"
          : pose == "stash" || pose == "retrieve" ? "bundle" : pose == "bed" ? "leaves" : pose == "forage" ? "berries" : null; break }
      case "plant": kneel = true; lean = 1.5; { const pat = (sin(t * 2.6) + 1) / 2; // kneeling, pressing seed into the soil
        handL = [2.2, -2.6 + pat * 1.1]; handR = [4.4, -2.6 + (1 - pat) * 1.1]; tool = "seed"; break }
      case "harvest": { const k = cyc(.8), reach = k < .5 ? sin(k * P) : sin((k - .5) * P); // pluck, then drop it in the pile
        crouch = 1 + reach; lean = 1 + reach * 1.4; handL = [-3.2, -4.2]; handR = [3 + reach * 4.4, -6.4 + reach * 2.6]; tool = "berries"; break }
      case "dig": { const k = cyc(1.1), push = k < .5 ? k * 2 : 2 - k * 2;
        crouch = 1.6 + push; lean = 1.2 + push * 1.6; handL = [1.2 + push * 2.4, -7.4 + push * 3.4]; handR = [3.6 + push * 2.4, -5.8 + push * 3.4]; tool = "shovel"; break }
      case "fire": case "stoke": case "boil": crouch = 2.7 + (hash % 3) * .35; lean = 1.35 + (hash % 4) * .22;
        handL = [2.6 + sin(t * 7 + ph * 9) * 1.1, -3.6]; handR = [4.4 - sin(t * 7 + ph * 9) * 1.1, -3.2]; tool = pose == "boil" ? "pot" : "sparks"; break;
      case "light": crouch = 2.6; lean = 1.9; // striking a light for the torch, held low between his knees
        handL = [2.4 + sin(t * 9) * .8, -3.2]; handR = [4.8 - sin(t * 9) * .8, -4.6]; tool = "torchlight"; break;
      case "cook": crouch = 3; lean = 1.8; // crouched over the pot, stirring in a slow circle
        handL = [2.2, -3.4]; handR = [4.6 + sin(t * 3.2) * 1.3, -3.8 + Math.cos(t * 3.2) * .7]; tool = "pot"; break;
      case "salt": crouch = 2.7; lean = 2; // scraping salt from the boiling pot's rim
        handL = [2.4, -3.2]; handR = [4.8 + sin(t * 4.4) * 1.5, -2.9 + Math.cos(t * 4.4) * .45]; tool = "saltpot"; break;
      case "cure": { const rub = sin(t * 5.2); // rubbing salt into a strip, both hands working
        crouch = 1.1; lean = 1.3; handL = [2.6 + rub * 1.2, -5.6]; handR = [5.2 - rub * 1.2, -5.2]; tool = "cure"; break }
      case "shelter": case "make": case "spear": case "rack": case "set": case "repair": case "hut": case "storage": case "firepit": case "hearth": case "lookout": case "garden": case "bench": { const k = cyc(1.25 + (hash % 5) * .09, ph), hit = k < .5 ? k * 2 : 2 - k * 2;
        crouch = .95 + (hash % 4) * .22; lean = .65 + (hash % 3) * .18 + hit; handL = [-3.8 + (hash % 3) * .4, -5.4]; handR = [4.2, -9.4 + hit * 4.6];
        tool = pose == "make" || pose == "repair" ? "needle" : pose == "spear" ? "carve" : pose == "set" ? "snare" : "hammer"; break }
      case "raft": { const pull = (sin(t * 1.7) + 1) / 2; // hauling a lashing tight, hand over hand
        crouch = 1.8 + pull * .8; lean = 1.6 + pull * 1.2; handL = [3.4 + pull * 2.6, -5.4 + pull * 1.6]; handR = [5.8 - pull * 1.4, -4.6 + pull * 1.2]; tool = "rope"; break }
      case "launch": { const shove = (sin(t * 1.5) + 1) / 2; // shoulder to the raft, legs braced, heaving her off the sand
        crouch = 1.4; lean = 3 + shove * 1.3; swing = 2.4; bob = shove * .5;
        handL = [6.4, -8.6 + shove * .8]; handR = [7.4, -7.4 + shove * .8]; tool = "push"; break }
      case "climb": { const step = sin(t * 3.4); // up the ladder, hands and feet alternating
        bob = Math.abs(sin(t * 3.4)) * 1.1; swing = step * 1.8; lean = .7;
        handL = [-2.6, -13.6 + step * 2.2]; handR = [2.6, -13.6 - step * 2.2]; break }
      case "eat": case "drink": { const lift = (sin(t * (2.6 + ph)) + 1) / 2;
        handL = [-4.7, -4.9]; handR = [4.7 - lift * 3.4, -4.9 - lift * 6.4]; tool = pose == "eat" ? "food" : "cup"; break }
      case "sleep": lying = true; break;
      case "treat": sitting = true; handL = [-2.4, -3.4 + sin(t * 3) * .8]; handR = [1.8, -3.8 - sin(t * 3) * .8]; break;
      case "signal": handL = [-4.4, -15.4 + sin(t * 6) * 1.8]; handR = [4.4, -15.4 - sin(t * 6) * 1.8]; bob = Math.abs(sin(t * 6)) * 1.1; break;
      case "flash": lean = sin(t * 1.1) * .4; bob = sin(t * 1.6) * .3; // mirror high, shading his eyes, tilting for the glint
        handL = [-2.2, -12.6]; handR = [5.6 + sin(t * 2.2) * 1.1, -14.6 + Math.cos(t * 2.2) * .8]; tool = "mirror"; break;
      case "respects": kneel = true; lean = 1.1 + sin(t * .8) * .18; // kneeling at the grave, head bowed, hands clasped
        handL = [1.6, -4.4 + sin(t * .8) * .3]; handR = [3.2, -4.4 + sin(t * .8) * .3]; break;
      case "feed": crouch = 2.9; lean = 1.7; // down at the dog's level, offering a portion from an open hand
        handL = [-3.6, -3.6]; handR = [6.2 + sin(t * 1.9) * .6, -3.4 + Math.cos(t * 1.9) * .4]; tool = "food"; break;
      case "call": bob = Math.abs(sin(t * 3.2)) * .7; lean = sin(t * 3.2) * .5; // cupping a hand to his mouth, beckoning
        handL = [-1.8, -12.2]; handR = [5.4, -11.6 + sin(t * 6.4) * 1.7]; break;
      case "stay": lean = sin(t * 1.4) * .45; // palm out to the dog: stay. Head shaking slowly
        handL = [-4.7, -4.9]; handR = [6.6, -10.4 + sin(t * 1.4) * .5]; break;
      case "wear": case "strip": { const tug = (sin(t * (3.4 + ph)) + 1) / 2;
        handL = [-3.6, -13.4 + tug * 5]; handR = [3.6, -13.4 + tug * 5]; crouch = tug * .8; break }
      case "wait": sitting = true; lean = sin(t * 1.1) * .7; handL = [-3.6, -3.2]; handR = [3.6, -3.2]; break;
      default: { // idle: breath, the odd glance about, a blink
        const glance = sin(t * .45) > .86 ? 1 : sin(t * .45) < -.86 ? -1 : 0;
        lean = glance * .55; break }
    }
    return { bob, lean, crouch, swing, handL, handR, tool, lying, sitting, kneel };
  }
  // Blend two poses so changing work flows instead of snapping (lying down switches halfway).
  function drawPlayer(x, p, s, t, pose, from, blend = 1, worn = {}, days = 0, torch = false) {
    const sin = Math.sin;
    let { bob, lean, crouch, swing, handL, handR, tool, lying, sitting, kneel } = poseOf(pose, t);
    if (from !== undefined && from !== pose && blend < 1) {
      const a = poseOf(from, t), k = blend, lerp = (u, v) => u + (v - u) * k;
      bob = lerp(a.bob, bob); lean = lerp(a.lean, lean); crouch = lerp(a.crouch, crouch); swing = lerp(a.swing, swing);
      handL = [lerp(a.handL[0], handL[0]), lerp(a.handL[1], handL[1])];
      handR = [lerp(a.handR[0], handR[0]), lerp(a.handR[1], handR[1])];
      if (k < .5) { tool = a.tool; lying = a.lying; sitting = a.sitting; kneel = a.kneel }
    }
    const cyc = (speed, ph = 0) => (t * speed + ph) % 1;
    ell(x, p.x, p.y + 1.4 * s, lying ? 10 * s : 6 * s, 2.6 * s, "rgba(0,0,0,.35)");
    if (lying) { // asleep on his side, breathing slowly, Zzz drifting up
      const br = sin(t * 1.5) * .5;
      poly(x, [pt(p, s, -8.6, .4), pt(p, s, 3.4, .4), pt(p, s, 3.4, -3.4 - br), pt(p, s, -8.6, -3.2 - br)], "#5a4a3a");
      poly(x, [pt(p, s, 1.2, .2), pt(p, s, 6.4, .2), pt(p, s, 6.4, -4.4 - br), pt(p, s, 1.2, -4.2 - br)], "#d9573f");
      ell(x, p.x + 8.4 * s, p.y - (2.6 + br * .4) * s, 3.1 * s, 3 * s, "#f0cfa0");
      poly(x, [pt(p, s, 5.6, -4.4 - br), pt(p, s, 11, -4.4 - br), pt(p, s, 9.8, -6.6 - br), pt(p, s, 6.8, -6.6 - br)], "#4a3220");
      for (let n = 0; n < 3; n++) {
        const ph = cyc(.32, n / 3), zx = 10.6 + ph * 3.4, zy = -7.6 - ph * 7, zs = .7 + ph * 1.1;
        const a = "rgba(220,232,255," + (.85 * (1 - ph)).toFixed(3) + ")";
        line(x, pt(p, s, zx - zs, zy - zs), pt(p, s, zx + zs, zy - zs), a, 1 * s);
        line(x, pt(p, s, zx + zs, zy - zs), pt(p, s, zx - zs, zy + zs), a, 1 * s);
        line(x, pt(p, s, zx - zs, zy + zs), pt(p, s, zx + zs, zy + zs), a, 1 * s);
      }
      return;
    }
    if (torch && !tool) handR = [5.6, -9.2 + sin(t * 2.2) * .4]; // a lit torch is held high, clear of the work
    const hipY = sitting ? -2.2 : kneel ? -3.1 - bob * .4 : -4.6 - bob + crouch;
    for (const side of [-1, 1]) { // legs and feet (crossed when sitting, one knee down when kneeling)
      if (kneel) {
        if (side < 0) poly(x, [pt(p, s, -1.8, hipY), pt(p, s, .4, hipY), pt(p, s, -1.2, 1.1), pt(p, s, -4.6, 1.1)], "#5a4a3a"); // shin flat on the ground
        else { poly(x, [pt(p, s, .6, hipY), pt(p, s, 2.8, hipY), pt(p, s, 4.4, -1.6), pt(p, s, 2.6, -1.2)], "#5a4a3a"); // thigh up
          poly(x, [pt(p, s, 2.6, -1.8), pt(p, s, 4.4, -1.6), pt(p, s, 4.8, .9), pt(p, s, 3.2, .9)], "#4c3e30"); ell(x, p.x + 5.4 * s, p.y + 1.1 * s, 1.5 * s, .8 * s, "#3a2e22") }
      } else if (sitting) {
        poly(x, [pt(p, s, side * 1.4, hipY), pt(p, s, side * 4.6, -.4), pt(p, s, side * 3.2, .8), pt(p, s, side * .6, -1.2)], "#5a4a3a");
      } else {
        const lx = side * 1.7 + (side < 0 ? swing : -swing);
        poly(x, [pt(p, s, lx - 1.15, hipY), pt(p, s, lx + 1.15, hipY), pt(p, s, lx + 1, .6), pt(p, s, lx - 1, .6)], "#5a4a3a");
        ell(x, p.x + (lx + .7) * s, p.y + .9 * s, 1.5 * s, .8 * s, "#3a2e22");
      }
    }
    const shY = hipY - 5.6, headY = shY - 3.2; // shoulder and head heights, leaning with the work
    const arm = (side, hand) => poly(x, [
      pt(p, s, lean + side * 2.7, shY + .3), pt(p, s, lean + side * 4.1, shY + 1),
      pt(p, s, hand[0] + .75, hand[1]), pt(p, s, hand[0] - .75, hand[1])], "#f0cfa0");
    arm(-1, handL); arm(1, handR);
    const OUTFIT = { shirt: "#d9573f", suit: "#3c4450", scrubs: "#4a9a8a", jacket: "#7a5a34", oilskin: "#c9a83c", leafcloak: "#4a7a3c", hidecoat: "#8a6238" };
    const shirt = OUTFIT[worn.body] || "#d9573f";
    poly(x, [pt(p, s, -3.6, hipY + .8), pt(p, s, 3.6, hipY + .8), pt(p, s, lean + 2.9, shY), pt(p, s, lean - 2.9, shY)], shirt);
    poly(x, [pt(p, s, 0, hipY + .8), pt(p, s, 3.6, hipY + .8), pt(p, s, lean + 2.9, shY), pt(p, s, lean, shY)], shade(shirt, .86));
    poly(x, [pt(p, s, -3.6, hipY + .8), pt(p, s, 3.6, hipY + .8), pt(p, s, 3.5, hipY - .1), pt(p, s, -3.5, hipY - .1)], "#4a3826"); // belt
    ell(x, p.x + lean * s, p.y + headY * s, 3.3 * s, 3.4 * s, "#f0cfa0");
    poly(x, [pt(p, s, lean - 3.3, headY - .8), pt(p, s, lean + 3.3, headY - .8), pt(p, s, lean + 2.2, headY - 3.5), pt(p, s, lean - 2.2, headY - 3.5)], "#4a3220");
    if (days > 2) { const bl = Math.min(2.6, .5 + days * .16); // a beard grows the longer he is out there
      poly(x, [pt(p, s, lean - 2.5, headY + 1.1), pt(p, s, lean + 2.5, headY + 1.1), pt(p, s, lean + 1.4, headY + 1.1 + bl), pt(p, s, lean - 1.4, headY + 1.1 + bl)], "#4a3220") }
    if (worn.head == "hidecap") { ell(x, p.x + lean * s, p.y + (headY - 2.2) * s, 3.9 * s, 2.1 * s, "#8a6238"); ell(x, p.x + lean * s, p.y + (headY - 3.1) * s, 2.7 * s, 1.6 * s, "#75522e") }
    const blink = (t % 3.7) < .12;
    for (const side of [-1, 1]) ell(x, p.x + (lean + side * 1.15) * s, p.y + (headY + .2) * s, .42 * s, (blink ? .1 : .55) * s, "#33261a");
    // Tools and effects, held in the right hand unless noted.
    const [hx, hy] = handR;
    if (tool == "axe") {
      const a = Math.atan2(hy - handL[1], hx - handL[0]);
      const ex = hx + Math.cos(a) * 6.4, ey = hy + Math.sin(a) * 6.4;
      line(x, pt(p, s, handL[0], handL[1]), pt(p, s, ex, ey), "#6b4a2e", 1.5 * s);
      poly(x, [pt(p, s, ex, ey), pt(p, s, ex + 2.6, ey - 1.6), pt(p, s, ex + 2.2, ey + 1.8)], "#9aa0a4");
      if ((t * .9) % 1 > .55 && (t * .9) % 1 < .72) for (let n = 0; n < 4; n++) // chips fly on the strike
        ell(x, p.x + (ex + 2 + n * 1.3) * s, p.y + (ey + 2.6 - n * .9) * s, .7 * s, .55 * s, "#c9a86a");
    } else if (tool == "rod") {
      const tip = [hx + 9.5, hy - 6.4 + sin(t * 1.8) * .8];
      line(x, pt(p, s, hx - 2.4, hy + 1.6), pt(p, s, tip[0], tip[1]), "#6b4a2e", 1.2 * s);
      const dip = sin(t * 2.6) > .82 ? 1.4 : 0;
      line(x, pt(p, s, tip[0], tip[1]), pt(p, s, tip[0] + 1.6, 1.8 + dip), "rgba(230,240,250,.8)", .7 * s);
      ell(x, p.x + (tip[0] + 1.6) * s, p.y + (1.6 + dip) * s, 1.1 * s, .8 * s, "#d9573f");
    } else if (tool == "spear") {
      line(x, pt(p, s, handL[0] - 4.4, hy + 1.2), pt(p, s, hx + 7.6, hy - 1.4), "#6b4a2e", 1.3 * s);
      poly(x, [pt(p, s, hx + 7.6, hy - 2.2), pt(p, s, hx + 10.6, hy - 1.2), pt(p, s, hx + 7.6, hy - .2)], "#c9cbc2");
    } else if (tool == "hammer") {
      line(x, pt(p, s, hx, hy), pt(p, s, hx + 2.8, hy - 3.4), "#6b4a2e", 1.3 * s);
      poly(x, [pt(p, s, hx + 1.2, hy - 4.6), pt(p, s, hx + 4.6, hy - 4.6), pt(p, s, hx + 4.6, hy - 2.6), pt(p, s, hx + 1.2, hy - 2.6)], "#8a8f93");
    } else if (tool == "shovel") {
      line(x, pt(p, s, handL[0], handL[1]), pt(p, s, hx + 3.4, hy + 4.6), "#6b4a2e", 1.3 * s);
      poly(x, [pt(p, s, hx + 2.2, hy + 4.2), pt(p, s, hx + 5.4, hy + 4.2), pt(p, s, hx + 4.6, hy + 7.6), pt(p, s, hx + 3, hy + 7.6)], "#8a8f93");
      if ((t * 1.1) % 1 > .45 && (t * 1.1) % 1 < .62) for (let n = 0; n < 3; n++) // clay flies on the lift
        ell(x, p.x + (hx + 5 + n * 1.4) * s, p.y + (hy + 4 - n * 1.1) * s, .7 * s, .55 * s, "#a97a52");
    } else if (tool == "needle") {
      line(x, pt(p, s, hx, hy), pt(p, s, hx + 2.2, hy - 1.4), "#d9dee2", .8 * s);
      line(x, pt(p, s, hx + 2.2, hy - 1.4), pt(p, s, handL[0], handL[1]), "rgba(240,230,210,.75)", .6 * s);
    } else if (tool == "sparks") {
      for (let n = 0; n < 3; n++) {
        const ph = cyc(1.6, n / 3);
        ell(x, p.x + (4.6 + sin(ph * 7 + n) * 1.6) * s, p.y + (-2.6 - ph * 4.6) * s, .65 * s, .65 * s, "rgba(255,190,90," + (.9 * (1 - ph)).toFixed(3) + ")");
      }
    } else if (tool == "pot") { // the cooking pot before him, steam curling up as he stirs
      poly(x, [pt(p, s, 1.6, -1.2), pt(p, s, 7.4, -1.2), pt(p, s, 6.6, 1.2), pt(p, s, 2.4, 1.2)], "#4a4a52");
      ell(x, p.x + 4.5 * s, p.y - 1.2 * s, 2.9 * s, .9 * s, "#7a5a34");
      line(x, pt(p, s, hx, hy), pt(p, s, 4.5, -1.6), "#6b4a2e", 1.1 * s);
      for (let n = 0; n < 3; n++) {
        const ph = cyc(.5, n / 3);
        ell(x, p.x + (3.6 + n * .9 + sin(ph * 7 + n) * .8) * s, p.y + (-2.6 - ph * 5.5) * s, (.7 + ph * 1.1) * s, (.55 + ph * .8) * s, "rgba(225,232,235," + (.5 * (1 - ph)).toFixed(3) + ")");
      }
    } else if (tool == "food") ell(x, p.x + hx * s, p.y + hy * s, 1.7 * s, 1.3 * s, "#c98a4a");
    else if (tool == "cup") poly(x, [pt(p, s, hx - 1.3, hy - 1.4), pt(p, s, hx + 1.3, hy - 1.4), pt(p, s, hx + .9, hy + 1), pt(p, s, hx - .9, hy + 1)], "#7a9ab0");
    else if (tool == "bow") { // the bow bent at full draw, arrow nocked toward the right
      const top = [handL[0] + 1.6, handL[1] - 7.6], bot = [handL[0] + 1.6, handL[1] + 7.6];
      line(x, pt(p, s, top[0], top[1]), pt(p, s, handL[0] + 3.4, handL[1]), "#6b4a2e", 1.3 * s);
      line(x, pt(p, s, handL[0] + 3.4, handL[1]), pt(p, s, bot[0], bot[1]), "#6b4a2e", 1.3 * s);
      line(x, pt(p, s, top[0], top[1]), pt(p, s, hx, hy), "rgba(240,230,210,.85)", .7 * s);
      line(x, pt(p, s, bot[0], bot[1]), pt(p, s, hx, hy), "rgba(240,230,210,.85)", .7 * s);
      line(x, pt(p, s, hx, hy), pt(p, s, handL[0] + 9.6, hy + .4), "#8a6d46", .9 * s);
      poly(x, [pt(p, s, handL[0] + 9.6, hy - .4), pt(p, s, handL[0] + 12, hy + .4), pt(p, s, handL[0] + 9.6, hy + 1.2)], "#c9cbc2");
    } else if (tool == "mirror") { // the polished shell disc, catching the light as he tilts it
      ell(x, p.x + hx * s, p.y + hy * s, 2.5 * s, 2.5 * s, "#e8e2cc");
      ell(x, p.x + (hx - .7) * s, p.y + (hy - .7) * s, 1.3 * s, 1.3 * s, "rgba(255,252,230,.95)");
      const gl = .5 + .5 * sin(t * 4.4);
      line(x, pt(p, s, hx - 4.4 * gl, hy), pt(p, s, hx + 4.4 * gl, hy), "rgba(255,244,190,.8)", .9 * s);
    } else if (tool == "saltpot") { // the pot boiled dry, white salt crusted in it
      poly(x, [pt(p, s, 1.6, -1.2), pt(p, s, 7.4, -1.2), pt(p, s, 6.6, 1.2), pt(p, s, 2.4, 1.2)], "#4a4a52");
      ell(x, p.x + 4.5 * s, p.y - 1.3 * s, 2.8 * s, .95 * s, "#f2eee2");
      line(x, pt(p, s, hx, hy), pt(p, s, 4.5, -1.7), "#6b4a2e", 1.1 * s);
    } else if (tool == "cure") { // a strip over a frame, salt specks falling as he rubs
      line(x, pt(p, s, 1.8, 1.2), pt(p, s, 1.8, -7.4), "#6b4a2e", 1.1 * s);
      line(x, pt(p, s, 1.8, -7.4), pt(p, s, 8.2, -7.4), "#7d5836", 1.1 * s);
      poly(x, [pt(p, s, 3.4, -7.2), pt(p, s, 6.6, -7.2), pt(p, s, 6.2, -2.4), pt(p, s, 3.8, -2.4)], "#c98a6a");
      for (let n = 0; n < 3; n++) { const ph = cyc(1.8, n / 3);
        ell(x, p.x + (4 + n * 1.1) * s, p.y + (-4.6 + ph * 3.4) * s, .5 * s, .5 * s, "rgba(242,238,226," + (.9 * (1 - ph)).toFixed(3) + ")") }
    } else if (tool == "torchlight") { // the unlit torch angled down, sparks catching at its head
      line(x, pt(p, s, hx - 3.4, hy - 3.6), pt(p, s, hx + 1.6, hy + 2.2), "#6b4a2e", 1.5 * s);
      ell(x, p.x + (hx - 3.8) * s, p.y + (hy - 4.2) * s, 1.7 * s, 2.1 * s, "#7a5a34");
      for (let n = 0; n < 3; n++) { const ph = cyc(2.2, n / 3);
        ell(x, p.x + (hx - 3.8 + sin(ph * 8 + n) * 1.3) * s, p.y + (hy - 5.4 - ph * 3.6) * s, .6 * s, .6 * s, "rgba(255,190,90," + (.9 * (1 - ph)).toFixed(3) + ")") }
    } else if (tool == "rope") { // the lashing looped round the raft logs, hauled tight
      line(x, pt(p, s, .6, -1.4), pt(p, s, 9.2, -1.4), "#c9b083", 1.2 * s);
      line(x, pt(p, s, .6, .8), pt(p, s, 9.2, .8), "#b39a6a", 1.2 * s);
      line(x, pt(p, s, hx, hy), pt(p, s, 8.6, -.4), "#c9b083", 1 * s);
      ell(x, p.x + 8.8 * s, p.y - .4 * s, 1.3 * s, 1 * s, "#a8844e");
    } else if (tool == "push") { // wash sloshing at his braced feet as the raft shifts
      for (let n = 0; n < 3; n++) { const ph = cyc(1.1, n / 3);
        ell(x, p.x + (4.6 + ph * 5.4) * s, p.y + (1.6 + n * .9) * s, (1.6 + ph * 2.2) * s, .8 * s, "rgba(190,225,250," + (.55 * (1 - ph)).toFixed(3) + ")") }
    } else if (tool == "berries") ells(x, [[0, 0], [1.4, .7], [.6, -1.1]].map(([dx, dy]) => [p.x + (hx + dx) * s, p.y + (hy + dy) * s, .85 * s, .85 * s]), "#c94a5a");
    else if (tool == "seed") { ell(x, p.x + 3.4 * s, p.y + .6 * s, 3.4 * s, 1.3 * s, "#4a3520");
      poly(x, [pt(p, s, 3.4, .2), pt(p, s, 2.2, -2.2), pt(p, s, 3.6, -1.4)], "#5d9b52");
      poly(x, [pt(p, s, 3.6, .2), pt(p, s, 5, -2.4), pt(p, s, 3.8, -1.4)], "#4a8a4a"); }
    else if (tool == "carve") { line(x, pt(p, s, handL[0], handL[1]), pt(p, s, handL[0] + 5.6, handL[1] + 1.8), "#a9825a", 1.4 * s);
      line(x, pt(p, s, hx, hy), pt(p, s, hx + 2.4, hy + 1.2), "#d9dee2", 1 * s); }
    else if (tool == "snare") { ell(x, p.x + 5.2 * s, p.y + 1.2 * s, 4.4 * s, 1.7 * s, "rgba(217,201,163,.9)");
      ell(x, p.x + 5.2 * s, p.y + 1.2 * s, 3 * s, 1.05 * s, "rgba(0,0,0,.18)"); }
    else if (tool == "strip") { line(x, pt(p, s, 1.8, 1.2), pt(p, s, 1.8, -8.2), "#6b4a2e", 1.1 * s);
      line(x, pt(p, s, 1.8, -8.2), pt(p, s, 8.6, -8.2), "#7d5836", 1.1 * s);
      poly(x, [pt(p, s, 4, -8), pt(p, s, 6.8, -8), pt(p, s, 6.4, -3.4), pt(p, s, 4.4, -3.4)], "#c98a6a"); }
    else if (tool == "bundle") { ell(x, p.x + 5 * s, p.y + .6 * s, 3.6 * s, 2.2 * s, "#a9825a");
      line(x, pt(p, s, 2.2, -.6), pt(p, s, 7.8, 1.6), "rgba(90,64,36,.7)", .9 * s); }
    else if (tool == "leaves") ells(x, [[2.6, .8, 3.6, 1.6], [5.6, .2, 3.2, 1.5], [4.2, -.8, 3, 1.4]].map(([dx, dy, rx, ry]) => [p.x + dx * s, p.y + dy * s, rx * s, ry * s]), "#4a7a3c");
    if (torch) { // the carried flame, in the right hand, flickering with t alone
      const fl = sin(t * 11) * .5 + sin(t * 23) * .3;
      line(x, pt(p, s, hx - .8, hy + 2.6), pt(p, s, hx + .6, hy - 3.4), "#6b4a2e", 1.5 * s);
      ell(x, p.x + (hx + .8 + fl * .4) * s, p.y + (hy - 5.2) * s, 2 * s, 3 * s, "rgba(255,150,50,.9)");
      ell(x, p.x + (hx + .8 + fl * .3) * s, p.y + (hy - 4.6) * s, 1.1 * s, 1.9 * s, "rgba(255,210,110,.95)");
      for (let n = 0; n < 3; n++) { const ph = cyc(1.9, n / 3);
        ell(x, p.x + (hx + 1 + sin(ph * 9 + n) * 1.4) * s, p.y + (hy - 7 - ph * 4) * s, .55 * s, .55 * s, "rgba(255,190,90," + (.85 * (1 - ph)).toFixed(3) + ")") }
    }
  }
  // Animals: deer, boar and goats stand on their tile (grazing, ears and tails), crabs scuttle sideways, a snake
  // slithers in place, a turtle plods, a bird hops and flaps by its nest, a fish shoal is fins and ripples.
  // far is the level-of-detail variant for an animal well away from the player and the middle of the screen at
  // follow zoom (see animalFar): the same silhouette, colours, shadow and main motion, but the sub-two-pixel
  // detail goes — spots, eyes, highlights, ear twitches, extra legs and coils, eggs, the young one's detail.
  // Near animals, and every animal when zoomed in, keep the full painting.
  function drawAnimal(x, p, s, kind, t, far) {
    if (kind === "fish") {
      const leap = (t * .23 + (p.x % 5) * .17) % 1; // now and then one jumps clear of the water
      if (!far && leap < .16) {
        const k = leap / .16, jx = p.x + (k - .5) * 13 * s, jy = p.y - Math.sin(k * Math.PI) * 7 * s;
        ell(x, jx, jy, 3.4 * s, 1.7 * s, "#a8dcea");
        poly(x, [pt({ x: jx, y: jy }, s, -3.2, 0), pt({ x: jx, y: jy }, s, -5.6, -2), pt({ x: jx, y: jy }, s, -5.6, 2)], "#7ab8d4");
        ell(x, jx + 1.8 * s, jy - .4 * s, .45 * s, .45 * s, "#1d3442");
      }
      for (const [dx, dy] of far ? [[0, 0]] : [[-4, -1], [4, 2]]) {
        const ph = (t * .5 + (dx + 4) * .09) % 1;
        x.beginPath(); x.ellipse(p.x + dx * s, p.y + dy * s, (3 + ph * 5) * s, (1.2 + ph * 2) * s, 0, 0, Math.PI * 2);
        x.strokeStyle = "rgba(200,235,250," + (.55 * (1 - ph)).toFixed(3) + ")"; x.lineWidth = 1 * s; x.stroke();
        poly(x, [pt(p, s, dx - 3, dy), pt(p, s, dx + 2, dy - 2.4), pt(p, s, dx + 2, dy + 2)], "#a8dcea");
      }
      return;
    }
    if (kind === "crab") {
      const scuttle = Math.sin(t * 2.2 + p.x) * 2.4, snap = Math.sin(t * 6 + p.x) > .6 ? 1 : 0; // sideways, claws snapping
      ell(x, p.x + scuttle * s, p.y + 1.4 * s, 5 * s, 1.8 * s, "rgba(0,0,0,.28)");
      const legs = [];
      for (const side of [-1, 1]) for (let n = 0; n < (far ? 2 : 3); n++)
        legs.push([pt(p, s, scuttle + side * 3.4, -.6 + n * .9), pt(p, s, scuttle + side * (6 + n * .7), 1.8 + n * .5)]);
      lines(x, legs, "#a83e2a", 1.1 * s);
      if (!far) lines(x, [-1, 1].map(side => [pt(p, s, scuttle + side * 1.2, -3.2), pt(p, s, scuttle + side * 1.8, -5.4)]), "#a83e2a", .9 * s); // eye stalks
      ells(x, [-1, 1].map(side => [p.x + (scuttle + side * 5.6) * s, p.y - (3.4 + snap) * s, 2 * s, 1.6 * s]), "#c2543f"); // claws
      if (!far) {
        polys(x, [-1, 1].map(side => [pt(p, s, scuttle + side * 5.6, -4.6 - snap), pt(p, s, scuttle + side * 7.4, -5.8 - snap * 1.6), pt(p, s, scuttle + side * 6.4, -3.6 - snap)]), "#d96a4a");
        ells(x, [-1, 1].map(side => [p.x + (scuttle + side * 1.8) * s, p.y - 5.7 * s, .55 * s, .55 * s]), "#241a12");
      }
      ell(x, p.x + scuttle * s, p.y - 1.6 * s, 4.2 * s, 2.6 * s, "#c2543f");
      if (!far) ell(x, p.x + (scuttle - 1.2) * s, p.y - 2.6 * s, 2.2 * s, 1.2 * s, "#d96a4a");
      return;
    }
    if (kind === "snake") {
      const sway = Math.sin(t * 2.6 + p.x); // coils breathing, head swaying, tongue flicking
      ell(x, p.x, p.y + 1.6 * s, 6.4 * s, 2.2 * s, "rgba(0,0,0,.3)");
      for (let n = 0; n < (far ? 3 : 5); n++) {
        const cx = far ? -4.4 + n * 3.6 : -5 + n * 2.4, cy = -1 - Math.sin(n * 1.1 + t * 2.6 + p.x) * .9 - (!far && n === 4 ? 2.2 : 0);
        ell(x, p.x + cx * s, p.y + cy * s, 2.5 * s, 1.7 * s, n % 2 ? "#5a6e35" : "#6e8440");
        if (!far) ell(x, p.x + (cx - .6) * s, p.y + (cy - .7) * s, 1.1 * s, .6 * s, "rgba(220,225,170,.5)");
      }
      const hx = 6.4 + sway * .8, hy = -5.4 + Math.sin(t * 1.8 + p.x) * .7;
      ell(x, p.x + hx * s, p.y + hy * s, 2.1 * s, 1.5 * s, "#6e8440");
      if (!far) {
        ell(x, p.x + (hx + .7) * s, p.y + (hy - .4) * s, .4 * s, .45 * s, "#1d2412");
        if (Math.sin(t * 3.4 + p.x) > .55) { line(x, pt(p, s, hx + 1.8, hy + .4), pt(p, s, hx + 4, hy + .7), "#c94a5a", .8 * s); line(x, pt(p, s, hx + 4, hy + .7), pt(p, s, hx + 4.9, hy), "#c94a5a", .7 * s); line(x, pt(p, s, hx + 4, hy + .7), pt(p, s, hx + 4.9, hy + 1.4), "#c94a5a", .7 * s) }
      }
      return;
    }
    if (kind === "turtle") {
      const plod = Math.sin(t * .9 + p.x) * .5, bob = Math.sin(t * 1.7 + p.x) * .6; // slow legs, head bobbing
      ell(x, p.x, p.y + 1.6 * s, 6.6 * s, 2.4 * s, "rgba(0,0,0,.3)");
      ells(x, [[-4.6, .8], [3.8, .8], [-3.4, 2], [4.8, 2]].map(([dx, dy]) => [p.x + (dx + plod * (dx < 0 ? 1 : -1)) * s, p.y + dy * s, 1.7 * s, 1.1 * s]), "#7a8a5a");
      ell(x, p.x + 6.6 * s, p.y + (-2.6 + bob) * s, 1.9 * s, 1.5 * s, "#8a9a68"); // head
      if (!far) ell(x, p.x + 7.3 * s, p.y + (-3 + bob) * s, .38 * s, .42 * s, "#241a12");
      ell(x, p.x, p.y - 2.8 * s, 6.2 * s, 3.9 * s, "#5d7040"); // shell
      ell(x, p.x - .8 * s, p.y - 4 * s, 4.2 * s, 2.4 * s, "#6e8448");
      if (!far) {
        ells(x, [[-3, -3.4], [0, -4.6], [2.8, -3.2], [-1.4, -1.8], [1.6, -1.6]].map(([dx, dy]) => [p.x + dx * s, p.y + dy * s, 1.3 * s, .95 * s]), "rgba(52,66,34,.65)");
        poly(x, [pt(p, s, -6, -2.4), pt(p, s, -7.6, -1.2), pt(p, s, -5.6, -.6)], "#7a8a5a"); // tail
      }
      return;
    }
    if (kind === "bird") {
      const hop = Math.abs(Math.sin(t * 3 + p.x)) * 1.5, peck = Math.max(0, Math.sin(t * 1.4 + p.x)) * 1.6, flap = Math.sin(t * 9 + p.x) * 1.6;
      ell(x, p.x - 5.4 * s, p.y + 2.2 * s, 3.6 * s, 1.5 * s, "#8a6d46"); // the nest
      if (!far) {
        ell(x, p.x - 5.4 * s, p.y + 1.6 * s, 2.8 * s, 1.1 * s, "#a8844e");
        ells(x, [-6.4, -4.6].map(dx => [p.x + dx * s, p.y + 1.2 * s, .95 * s, 1.15 * s]), "#e8e2d0"); // eggs
      }
      ell(x, p.x + 1.6 * s, p.y + 1.6 * s, 3.4 * s, 1.4 * s, "rgba(0,0,0,.28)");
      lines(x, [[pt(p, s, 1, -1.6 - hop), pt(p, s, .6, 1.4)], [pt(p, s, 2.6, -1.6 - hop), pt(p, s, 3, 1.4)]], "#6b4a2e", .9 * s);
      poly(x, [pt(p, s, -2.4, -5.4 - hop), pt(p, s, -6.2, -7.6 - hop + flap * .4), pt(p, s, -2.8, -3.6 - hop)], "#4a6e8a"); // tail
      ell(x, p.x + 1.4 * s, p.y - (4.6 + hop) * s, 3.9 * s, 2.9 * s, "#5d84a3");
      if (!far) ell(x, p.x + 2.2 * s, p.y - (3.8 + hop) * s, 2.4 * s, 1.8 * s, "#d9e2e8"); // breast
      poly(x, [pt(p, s, -.6, -6.4 - hop), pt(p, s, -3.4, -8.6 - hop - flap), pt(p, s, 1.6, -4.6 - hop)], "#4a6e8a"); // wing
      const hx = 5 + peck * .8, hy = -7.4 - hop + peck;
      ell(x, p.x + hx * s, p.y + hy * s, 2 * s, 1.8 * s, "#5d84a3");
      poly(x, [pt(p, s, hx + 1.6, hy - .4), pt(p, s, hx + 4, hy + .5), pt(p, s, hx + 1.6, hy + .9)], "#e8a13a"); // beak
      if (!far) ell(x, p.x + (hx + .6) * s, p.y + (hy - .5) * s, .42 * s, .45 * s, "#1d2a36");
      return;
    }
    const goat = kind === "goat", deer = kind === "deer", body = deer ? "#b98555" : goat ? "#b8b0a2" : "#4a3b35", dark = deer ? "#9a6c42" : goat ? "#8f8676" : "#382b26";
    const graze = deer || goat ? Math.max(0, Math.sin(t * .7 + p.x)) * 2.2 : Math.sin(t * 1.3 + p.x) * .5;
    ell(x, p.x, p.y + 1.2 * s, 6.4 * s, 2.6 * s, "rgba(0,0,0,.3)");
    // Four legs near, a front and a back leg far (the pairs merge at follow zoom anyway).
    polys(x, (far ? [-3.4, 3.2] : [-4, -2.4, 2.6, 4.2]).map(dx => [pt(p, s, dx, -3.4), pt(p, s, dx + (far ? 1.9 : 1.3), -3.4), pt(p, s, dx + (far ? 1.5 : .9), 1.6), pt(p, s, dx - .2, 1.6)]), dark);
    ell(x, p.x, p.y - 4.8 * s, 6 * s, 3.7 * s, body);
    if (!far) {
      ell(x, p.x - 1.4 * s, p.y - 6 * s, 3.6 * s, 2 * s, shade(body, 1.12));
      if (deer) ells(x, [[-2.6, -5.6], [.4, -4.4], [-.8, -6.8]].map(([dx, dy]) => [p.x + dx * s, p.y + dy * s, .8 * s, .6 * s]), "rgba(240,225,195,.75)");
    }
    const hx = 6.2, hy = (deer ? -8.6 : goat ? -7.4 : -5.2) + graze;
    poly(x, [pt(p, s, 3.4, -6.4), pt(p, s, hx - 1, hy + 1.6), pt(p, s, hx + 1.4, hy + 2.4), pt(p, s, 4.6, -3.6)], body);
    ell(x, p.x + hx * s, p.y + hy * s, 2.5 * s, 2.1 * s, body);
    ell(x, p.x + (hx + 2) * s, p.y + (hy + .8) * s, 1.2 * s, .95 * s, dark);
    if (!far) ell(x, p.x + (hx + .6) * s, p.y + (hy - .5) * s, .42 * s, .5 * s, "#241a12");
    if (deer) {
      if (!far) { const twitch = Math.sin(t * 13 + p.x) > .93 ? 1.1 : 0; // an ear flicks at a fly
        poly(x, [pt(p, s, hx - 1.6, hy - 1.4), pt(p, s, hx - 2.6 - twitch, hy - 3), pt(p, s, hx - .4, hy - 2)], dark) }
      polys(x, [[pt(p, s, hx - .4, hy - 1.8), pt(p, s, hx - 1.4, hy - 6.4), pt(p, s, hx + .8, hy - 2)],
        [pt(p, s, hx + .8, hy - 1.8), pt(p, s, hx + 1.6, hy - 6), pt(p, s, hx + 1.9, hy - 1.8)]], "#e6d3ac"); // antlers
      const wag = Math.sin(t * 5.4 + p.x) * 1.3;
      poly(x, [pt(p, s, -5.8, -6.4), pt(p, s, -7.4 + wag, -4.4), pt(p, s, -5.2, -4)], "#e6d3ac");
    } else if (goat) {
      if (!far) { const twitch = Math.sin(t * 11 + p.x) > .93 ? 1 : 0;
        poly(x, [pt(p, s, hx - 1.8, hy - 1.2), pt(p, s, hx - 3 - twitch, hy - 2.2), pt(p, s, hx - .6, hy - 2)], dark) } // ear
      poly(x, [pt(p, s, hx - .8, hy - 1.8), pt(p, s, hx - 3.2, hy - 5.2), pt(p, s, hx - 1.2, hy - 5.8), pt(p, s, hx + .6, hy - 2.2)], "#e6dcc4"); // curved horns
      if (!far) {
        poly(x, [pt(p, s, hx + .8, hy - 1.8), pt(p, s, hx - .8, hy - 5.6), pt(p, s, hx + 1.2, hy - 5.4), pt(p, s, hx + 2, hy - 2)], "#d9cdb2");
        poly(x, [pt(p, s, hx + 1.2, hy + 2), pt(p, s, hx + 2.2, hy + 4.6), pt(p, s, hx + 2.8, hy + 1.8)], dark); // beard
      }
      const wag = Math.sin(t * 6.2 + p.x) * 1.1;
      poly(x, [pt(p, s, -5.8, -6.2), pt(p, s, -7 + wag, -8.2), pt(p, s, -4.8, -5.4)], dark); // tail up
    } else {
      if (!far) poly(x, [pt(p, s, hx - 1.8, hy - 1.2), pt(p, s, hx - 1, hy - 3.4), pt(p, s, hx + .2, hy - 1.4)], dark);
      poly(x, [pt(p, s, hx + 2.4, hy + .8), pt(p, s, hx + 4.2, hy - .8), pt(p, s, hx + 3, hy + 1.8)], "#eee6d2");
      polys(x, (far ? [0, 2] : [0, 1, 2, 3]).map(n => [pt(p, s, -3 + n * 2.2, -8), pt(p, s, -2 + n * 2.2, -9.6), pt(p, s, -1 + n * 2.2, -8)]), dark); // bristles
    }
  }
  // Some animals have a young one at their side: a fawn, piglet, kid, hatchling or chick, drawn smaller and plainer.
  // far keeps the young one's silhouette and hop, dropping its spots, eye and horn nubs like the adult's detail.
  function drawYoung(x, p, s, kind, t, far) {
    const q = { x: p.x - 8.5 * s, y: p.y + 3.4 * s }, deer = kind === "deer", goat = kind === "goat";
    if (kind === "turtle") { // a hatchling, paddling after its mother
      const paddle = Math.sin(t * 4 + p.x) * .6;
      ell(x, q.x, q.y + .8 * s, 3.4 * s, 1.4 * s, "rgba(0,0,0,.28)");
      ells(x, [[-2.6, .4], [2.2, .4]].map(([dx, dy]) => [q.x + (dx + paddle) * s, q.y + dy * s, 1.1 * s, .8 * s]), "#8a9a68");
      ell(x, q.x + 3.8 * s, q.y - 1.4 * s, 1.2 * s, 1 * s, "#8a9a68");
      if (!far) ell(x, q.x + 4.2 * s, q.y - 1.7 * s, .3 * s, .32 * s, "#241a12");
      ell(x, q.x, q.y - 1.6 * s, 3.6 * s, 2.3 * s, "#6e8448");
      if (!far) ell(x, q.x - .4 * s, q.y - 2.3 * s, 2.4 * s, 1.4 * s, "#7d9452");
      return;
    }
    if (kind === "bird") { // a chick by the nest, hopping and cheeping
      const hop = Math.abs(Math.sin(t * 4.6 + p.x)) * 1.2, gape = Math.sin(t * 5.2 + p.x) > .4 ? .7 : 0;
      ell(x, q.x + 2 * s, q.y + .8 * s, 2.6 * s, 1.1 * s, "rgba(0,0,0,.28)");
      lines(x, [[pt(q, s, 1.6, -1.2 - hop), pt(q, s, 1.3, .8)], [pt(q, s, 2.8, -1.2 - hop), pt(q, s, 3.1, .8)]], "#6b4a2e", .8 * s);
      ell(x, q.x + 2 * s, q.y - (3 + hop) * s, 2.7 * s, 2.3 * s, "#a8bdd0");
      if (!far) ell(x, q.x + 2.6 * s, q.y - (2.4 + hop) * s, 1.7 * s, 1.3 * s, "#eef2f4");
      ell(x, q.x + 4.2 * s, q.y - (4.6 + hop) * s, 1.5 * s, 1.35 * s, "#a8bdd0");
      poly(x, [pt(q, s, 5.4, -5 - hop), pt(q, s, 7.2, -4.4 - hop - gape), pt(q, s, 5.4, -4 - hop)], "#e8a13a");
      if (!far) ell(x, q.x + 4.6 * s, q.y - (4.9 + hop) * s, .34 * s, .36 * s, "#1d2a36");
      return;
    }
    const body = deer ? "#c49a68" : goat ? "#c9c2b2" : "#5d4a42", hop = Math.abs(Math.sin(t * 3.4 + p.x)) * (deer || goat ? 1.6 : .7);
    ell(x, q.x, q.y + .8 * s, 4 * s, 1.7 * s, "rgba(0,0,0,.28)");
    polys(x, [-2.4, 1.8].map(dx => [pt(q, s, dx, -2.2 - hop), pt(q, s, dx + 1, -2.2 - hop), pt(q, s, dx + .7, 1), pt(q, s, dx - .2, 1)]), shade(body, .82));
    ell(x, q.x, q.y - (3.2 + hop) * s, 3.9 * s, 2.5 * s, body);
    if (deer && !far) ells(x, [[-1.6, -3.8], [.8, -2.9]].map(([dx, dy]) => [q.x + dx * s, q.y + (dy - hop) * s, .6 * s, .45 * s]), "rgba(240,225,195,.8)");
    ell(x, q.x + 4.1 * s, q.y - (deer ? 5.4 : goat ? 4.8 : 3.8) * s - hop * s, 1.7 * s, 1.5 * s, body);
    if (!far) ell(x, q.x + 4.6 * s, q.y - (deer ? 5.7 : goat ? 5.1 : 4.1) * s - hop * s, .34 * s, .4 * s, "#241a12");
    poly(x, [pt(q, s, 3.2, (deer ? -6.4 : goat ? -5.8 : -4.8) - hop), pt(q, s, 2.4, (deer ? -8 : goat ? -7.2 : -6.2) - hop), pt(q, s, 4.2, (deer ? -6.6 : goat ? -6 : -5) - hop)], shade(body, .82));
    if (goat && !far) poly(x, [pt(q, s, 3.8, -6.2 - hop), pt(q, s, 3.2, -7.8 - hop), pt(q, s, 4.8, -6.4 - hop)], "#e6dcc4"); // horn nubs on the kid
  }
  // The companion dog, dynamic only (never in the static cache): trotting at your heels while you
  // walk, sitting and wagging while you work, curled asleep when you sleep, standing wary while
  // wild. Same LOD rule as the animals — near the player he is full detail; a dog left staying far
  // away paints the plain silhouette. Deterministic in t like every other sprite.
  function drawDog(x, p, s, dog, t, far, pose) {
    const body = "#8a5a36", dark = "#6b4226", cream = "#e3c9a3";
    const hurt = (dog?.injury || 0) > 0, wag = dog?.state === "tamed" ? Math.sin(t * 8) * 1.6 : 0;
    ell(x, p.x, p.y + 1.4 * s, 5.6 * s, 2.1 * s, "rgba(0,0,0,.3)");
    if (pose === "sleep") { // curled nose-to-tail, breathing slowly
      const br = Math.sin(t * 1.6) * .35;
      ell(x, p.x, p.y - 1.7 * s, 5.4 * s, (2.9 + br * .4) * s, body);
      if (!far) ell(x, p.x - 1.6 * s, p.y - 2.8 * s, 3 * s, 1.6 * s, shade(body, 1.12));
      ell(x, p.x + 4 * s, p.y - 1.2 * s, 2.3 * s, 1.7 * s, body); // head tucked on paws
      poly(x, [pt(p, s, 3.2, -2.6), pt(p, s, 2.4, -4.4), pt(p, s, 4.6, -3)], dark); // ear
      if (!far) ell(x, p.x + 5.6 * s, p.y - .8 * s, .55 * s, .45 * s, "#241a12"); // nose
      line(x, pt(p, s, -5.2, -1), pt(p, s, -3.4, .8), dark, 1.3 * s); // tail wrapped round
      return;
    }
    if (pose === "sit") { // haunches down, front legs straight, tail sweeping the ground
      line(x, pt(p, s, -3.6, -.4), pt(p, s, -6.4, .9 + wag * .5), dark, 1.4 * s);
      ell(x, p.x - 2.2 * s, p.y - 2.2 * s, 3.6 * s, 3 * s, body); // haunch
      polys(x, [0, 1].map(n => [pt(p, s, 1.4 + n * 1.8, -4.6), pt(p, s, 2.6 + n * 1.8, -4.6), pt(p, s, 2.8 + n * 1.8, 1.5), pt(p, s, 1.6 + n * 1.8, 1.5)]), dark);
      ell(x, p.x + .6 * s, p.y - 5.4 * s, 3.4 * s, 4.2 * s, body); // chest up
      if (!far) ell(x, p.x + 1.8 * s, p.y - 4.6 * s, 1.9 * s, 3 * s, cream);
      const hy = hurt ? -9.4 : -10.6;
      ell(x, p.x + 2.4 * s, p.y + hy * s, 2.7 * s, 2.3 * s, body);
      poly(x, [pt(p, s, .8, hy - 1.2), pt(p, s, .2, hy - 4.2), pt(p, s, 2.6, hy - 2)], dark); // ear up
      poly(x, [pt(p, s, 4.4, hy + .6), pt(p, s, 7.2, hy + 1.4), pt(p, s, 4.6, hy + 2)], body); // muzzle
      if (!far) { ell(x, p.x + 3.4 * s, p.y + (hy - .5) * s, .42 * s, .48 * s, "#241a12"); ell(x, p.x + 6.8 * s, p.y + (hy + 1.3) * s, .55 * s, .45 * s, "#241a12"); }
      if (!far && dog?.state === "tamed") line(x, pt(p, s, .4, hy + 2.6), pt(p, s, 4.4, hy + 3.4), "#b03a2e", 1.2 * s); // collar
      if (!far && hurt) poly(x, [pt(p, s, -3.4, -4.4), pt(p, s, -.6, -4.8), pt(p, s, -.4, -2.8), pt(p, s, -3.2, -2.4)], cream); // bandage
      return;
    }
    // Trot or stand: four legs (two far), tail up and wagging when tamed, low when wild or hurt.
    const trot = pose === "trot", bob = trot ? Math.abs(Math.sin(t * 9)) * .8 : Math.sin(t * 1.8) * .25;
    const swing = trot ? Math.sin(t * 9) * 1.9 : 0;
    polys(x, (far ? [-3.2, 3] : [-4, -2.2, 2.4, 4]).map((dx, n) => {
      const sw = n % 2 ? swing : -swing;
      return [pt(p, s, dx, -3.6 - bob), pt(p, s, dx + 1.3, -3.6 - bob), pt(p, s, dx + 1 + sw, 1.5), pt(p, s, dx - .2 + sw, 1.5)];
    }), dark);
    const tailUp = dog?.state === "tamed" && !hurt;
    line(x, pt(p, s, -5.4, -6.4 - bob), pt(p, s, -8.2, (tailUp ? -9.6 : -4.6) - bob + wag * .7), dark, 1.5 * s);
    ell(x, p.x, p.y - (5.6 + bob) * s, 5.8 * s, 3.3 * s, body);
    if (!far) { ell(x, p.x - 1.2 * s, p.y - (6.8 + bob) * s, 3.4 * s, 1.8 * s, shade(body, 1.12)); ell(x, p.x + .8 * s, p.y - (4.2 + bob) * s, 3.2 * s, 1.5 * s, cream); }
    const hy = (hurt ? -7.2 : -8.6) - bob;
    ell(x, p.x + 6.2 * s, p.y + hy * s, 2.8 * s, 2.3 * s, body);
    poly(x, [pt(p, s, 4.6, hy - 1.4), pt(p, s, 4, hy - 4.4), pt(p, s, 6.4, hy - 2.2)], dark); // ear
    poly(x, [pt(p, s, 8.2, hy + .4), pt(p, s, 11, hy + 1.2), pt(p, s, 8.4, hy + 1.9)], body); // muzzle
    if (!far) { ell(x, p.x + 7.2 * s, p.y + (hy - .5) * s, .42 * s, .48 * s, "#241a12"); ell(x, p.x + 10.6 * s, p.y + (hy + 1.1) * s, .55 * s, .45 * s, "#241a12"); }
    if (!far && dog?.state === "tamed") line(x, pt(p, s, 4.2, hy + 2.2), pt(p, s, 7.6, hy + 3), "#b03a2e", 1.2 * s); // collar
    if (!far && hurt) poly(x, [pt(p, s, -1.8, -7.6 - bob), pt(p, s, 1.2, -7.9 - bob), pt(p, s, 1.4, -5.6 - bob), pt(p, s, -1.6, -5.3 - bob)], cream); // bandage
  }
  // Which animals paint far (level of detail, above): only inside a viewport at follow-ish zoom — with no
  // viewport the whole island paints full detail exactly as before, and zoomed in (o.zoom in CSS px per world
  // px, about 0.88 at phone follow; o.scale/2 stands in for it, the backing scale at the capped 2x) the sprite
  // is big enough that its detail shows, so everything is full. At follow zoom an animal is full detail within
  // 80 world px of the player (about 70 CSS px on a phone) or 70 of the viewport centre (so panning an animal
  // to the middle of the screen brings its detail back), and far beyond both. Pure in o, so still deterministic.
  function animalFar(v, o, vp, p) {
    if (!vp) return false;
    const zoom = Number.isFinite(o.zoom) && o.zoom > 0 ? o.zoom : Number.isFinite(o.scale) && o.scale > 0 ? o.scale / 2 : 1;
    if (zoom >= 1.35) return false;
    const pl = o.player;
    if (pl && Number.isFinite(pl.x) && Number.isFinite(pl.y)) {
      const q = Iso.toScreen(v, pl.x + .5, pl.y + .5);
      if (Math.hypot(p.x - q.x, p.y - q.y) <= 80) return false;
    }
    return Math.hypot(p.x - (vp.x + vp.width / 2), p.y - (vp.y + vp.height / 2)) > 70;
  }
  // Outline of the tile the player stands on, breathing gently.
  function ring(x, v, rows, i, j, color = "#e8b04a", t = 0) {
    const o = Iso.toScreen(v, 0, 0), u = up(rows, i, j), d = Iso.diamond(i, j, v.tw, v.th);
    const k = 1 + Math.sin(t * 2.4) * .03, mx = (d[1].x + d[3].x) / 2, my = (d[0].y + d[2].y) / 2;
    x.beginPath();
    d.forEach((q, n) => { const px = o.x + mx + (q.x - mx) * k, py = o.y - u + my + (q.y - my) * k; n ? x.lineTo(px, py) : x.moveTo(px, py) });
    x.closePath(); x.strokeStyle = color; x.lineWidth = 2; x.stroke();
  }
  // Ambient life over the island: drifting cloud shadows by day, pollen motes, fireflies at night, the odd bird.
  // vp, when given, culls whatever cannot reach the visible rect.
  function ambient(x, v, t, dark, vp) {
    const W = v.width, H = v.height;
    const vis = (cx, cy, r) => !vp || (cx + r >= vp.x && cx - r <= vp.x + vp.width && cy + r >= vp.y && cy - r <= vp.y + vp.height);
    if (dark < .7) for (let n = 0; n < 2; n++) {
      const cx = ((t * 6 + n * W * .55) % (W * 1.5)) - W * .25, cy = H * (.24 + n * .34);
      if (vis(cx, cy, W * .17)) ell(x, cx, cy, W * .17, H * .055, "rgba(20,40,30," + (.1 * (1 - dark)).toFixed(3) + ")");
      if (vis(cx + W * .08, cy + H * .02, W * .12)) ell(x, cx + W * .08, cy + H * .02, W * .12, H * .045, "rgba(20,40,30," + (.08 * (1 - dark)).toFixed(3) + ")");
    }
    for (let n = 0; n < 14; n++) {
      const px = (jitter(n, 3) * W + Math.sin(t * .5 + n * 2.1) * 14 + W) % W;
      const py = (jitter(n, 8) * H + Math.cos(t * .4 + n * 1.7) * 10 + H) % H;
      if (!vis(px, py, 4)) continue;
      const tw = .5 + .5 * Math.sin(t * (dark > .5 ? 2.6 : 1.4) + n * 2.4);
      ell(x, px, py, dark > .5 ? 1.7 : 1.3, dark > .5 ? 1.7 : 1.3,
        dark > .5 ? "rgba(255,230,140," + (.75 * tw * dark).toFixed(3) + ")" : "rgba(255,250,215," + (.4 * tw * (1 - dark)).toFixed(3) + ")");
    }
    if (dark > .45) for (let n = 0; n < 26; n++) { // stars come out with the dark
      const sx = jitter(n, 31) * W, sy = jitter(n, 37) * H * .8;
      if (!vis(sx, sy, 4)) continue;
      const tw = .45 + .55 * Math.sin(t * (1 + jitter(n, 21)) + n * 2.7);
      ell(x, sx, sy, 1.15, 1.15, "rgba(235,242,255," + (.8 * tw * dark).toFixed(3) + ")");
    }
    if (dark < .5) for (let n = 0; n < 2; n++) { // butterflies wander the meadow
      const bx = (jitter(n, 41) * W + Math.sin(t * .33 + n * 2.4) * W * .16 + W) % W;
      const by = H * (.3 + n * .22) + Math.sin(t * 1.7 + n * 3) * 16;
      if (!vis(bx, by, 10)) continue;
      const flap = Math.abs(Math.sin(t * 11 + n * 2)) * 3.4 + .8, col = n ? "#e8a7c9" : "#f2d06b";
      ell(x, bx - flap, by, 3.4, 2.3, col); ell(x, bx + flap, by, 3.4, 2.3, col);
      ell(x, bx, by, .9, 2.4, "#3a2e22");
    }
    if (dark < .8) for (let n = 0; n < 7; n++) { // leaves drift down through the trees
      const ph = (t * .07 + jitter(n, 51)) % 1;
      const lx = (jitter(n, 53) * W + Math.sin(ph * 12 + n) * 18 + W) % W, ly = ph * H;
      if (vis(lx, ly, 4)) ell(x, lx, ly, 2.2, 1.3, "rgba(150,180,90," + (.55 * (1 - dark)).toFixed(3) + ")");
    }
    if (dark < .6) { // a bird crosses now and then, wings beating
      const ph = (t % 26) / 26;
      if (ph < .32) {
        const bx = ph / .32 * (W + 60) - 30, by = H * .16 + Math.sin(ph * 40) * 6, flap = Math.sin(t * 10) * 4;
        if (vis(bx, by, 12)) {
          line(x, { x: bx - 7, y: by + flap }, { x: bx, y: by }, "rgba(30,40,36,.75)", 1.8);
          line(x, { x: bx, y: by }, { x: bx + 7, y: by + flap }, "rgba(30,40,36,.75)", 1.8);
        }
      }
    }
  }

  // A night predator that closed in: two eyes in the dark beside the player, blinking slowly. Drawn after the night
  // tint (in finish) so they glow through it; dynamic only, never in the static layers.
  function drawEyes(x, p, s, t, dark) {
    const blink = .55 + .45 * Math.sin(t * 1.7), a = (.85 * dark * Math.max(.25, blink)).toFixed(3);
    for (const dx of [-1.7, 1.7]) ell(x, p.x + dx * s, p.y, 1.15 * s, 1.5 * s, "rgba(255,214,90," + a + ")");
  }

  // The season over the island, painted per frame in finish() like the weather (never into the static layers,
  // so a season turn rebuilds nothing): fresh green in spring, golden in summer, warm in autumn with a few
  // falling leaves, pale blue in winter with snow dusting. Speckle is one batched path, deterministic in t.
  const SEASON_TINT = { spring: "rgba(110,220,140,.06)", summer: "rgba(255,190,80,.08)", autumn: "rgba(220,120,40,.12)", winter: "rgba(170,200,240,.14)" };
  function seasonFx(x, v, t, dark, vp, code, animated) {
    const tint = SEASON_TINT[code];
    if (!tint) return;
    const W = v.width, H = v.height, view = vp || { x: 0, y: 0, width: W, height: H };
    x.save(); x.globalCompositeOperation = "source-atop"; x.fillStyle = tint;
    x.fillRect(view.x - 2, view.y - 2, view.width + 4, view.height + 4); x.restore();
    if (code !== "winter" && code !== "autumn") return;
    const dots = [], fall = animated ? t * (code === "winter" ? 14 : 9) : 0;
    for (let i = 0; i < 36; i++) {
      const sx = jitter(i, 97) * W + (animated ? Math.sin(t * .8 + i * 1.7) * 4 : 0), sy = (jitter(i, 101) * H + fall + i * 29) % H;
      if (sx + 3 >= view.x && sx - 3 <= view.x + view.width && sy + 3 >= view.y && sy - 3 <= view.y + view.height)
        dots.push([sx, sy, code === "winter" ? 1.6 : 2.2, code === "winter" ? 1.1 : 1.4]);
    }
    if (dots.length) ells(x, dots, code === "winter" ? "rgba(240,248,255," + (.5 * (1 - dark * .6)).toFixed(3) + ")" : "rgba(214,120,44,.55)");
  }

  // Weather over the island, painted per frame in finish() (never into the static layers, so a change of sky rebuilds nothing):
  // fog veils, heat tint and shimmer, a calm golden wash, cold pale tint with frost at the edges, storm/thunder darkening with
  // rain streaks and, only while animating (o.time given: the --ambient / reduced-motion decision), an occasional lightning flash.
  // Deterministic in t: the same weather and time always paint the same ops.
  const WX_TINT = { overcast: "rgba(90,100,112,.13)", drizzle: "rgba(72,90,112,.14)", rain: "rgba(60,80,110,.15)", storm: "rgba(20,28,50,.3)", thunder: "rgba(14,20,42,.36)", cold: "rgba(140,180,240,.12)", heat: "rgba(255,160,70,.13)", calm: "rgba(255,214,130,.12)", fog: "rgba(205,218,228,.2)" };
  function weatherFx(x, v, t, dark, vp, code, animated) {
    const tint = WX_TINT[code];
    if (!tint) return;
    const W = v.width, H = v.height, view = vp || { x: 0, y: 0, width: W, height: H };
    const vis = (cx, cy, r) => cx + r >= view.x && cx - r <= view.x + view.width && cy + r >= view.y && cy - r <= view.y + view.height;
    x.save(); x.globalCompositeOperation = "source-atop"; x.fillStyle = tint;
    x.fillRect(view.x - 2, view.y - 2, view.width + 4, view.height + 4); x.restore();
    if (code === "fog") for (let n = 0; n < 5; n++) { // veils drifting across, deeper at night; nested
      // ellipses so the edge fades instead of seaming as one flat oval
      const cx = ((jitter(n, 61) * W + (animated ? t * (5 + n * 2) : 0)) % (W * 1.4)) - W * .2, cy = H * (.16 + n * .19);
      if (vis(cx, cy, W * .3)) for (const [r, a] of [[1, .05], [.78, .06], [.55, .07]])
        ell(x, cx, cy, W * .3 * r, H * .07 * r, "rgba(228,238,246," + ((a + .04 * dark)).toFixed(3) + ")");
    }
    if (code === "heat") { // a warm glow high up and faint shimmer lines rising
      if (vis(W / 2, H * .2, W * .4)) ell(x, W / 2, H * .2, W * .4, H * .16, "rgba(255,200,110," + (.14 * (1 - dark)).toFixed(3) + ")");
      for (let n = 0; n < 8; n++) {
        const sx = jitter(n, 71) * W + (animated ? Math.sin(t * 2.2 + n * 1.9) * 5 : 0), sy = H * (.3 + jitter(n, 73) * .55);
        if (vis(sx, sy, 16)) line(x, { x: sx, y: sy }, { x: sx + 3, y: sy - 14 }, "rgba(255,230,180," + (.2 * (1 - dark)).toFixed(3) + ")", 1.6);
      }
    }
    if (code === "calm" && vis(W / 2, H * .3, W * .42)) ell(x, W / 2, H * .3, W * .42, H * .2, "rgba(255,226,150," + (.13 * (1 - dark)).toFixed(3) + ")");
    if (code === "cold") for (let n = 0; n < 4; n++) { // frost creeping in from the corners
      const cx = n % 2 ? view.x + view.width : view.x, cy = n < 2 ? view.y : view.y + view.height;
      ell(x, cx, cy, view.width * .34, view.height * .2, "rgba(205,232,255,.2)");
    }
    if (["drizzle", "rain", "storm", "thunder"].includes(code)) { // falling streaks, denser and faster the worse it is
      const n = code === "drizzle" ? 14 : code === "rain" ? 30 : 44, fall = animated ? t * (code === "drizzle" ? 90 : 190) : 0;
      for (let i = 0; i < n; i++) {
        const sx = jitter(i, 83) * W, sy = (jitter(i, 89) * H + fall + i * 37) % H, len = code === "drizzle" ? 6 : 11;
        if (vis(sx, sy, len)) line(x, { x: sx, y: sy }, { x: sx - 2.5, y: sy + len }, "rgba(200,220,255,.34)", 1.3);
      }
    }
    if (animated && (code === "thunder" || code === "storm")) { // lightning: a brief double flash every few seconds
      const ph = t % (code === "thunder" ? 7 : 11);
      const a = ph < .09 ? .22 : ph > .16 && ph < .24 ? .14 : 0;
      if (a) { x.save(); x.globalCompositeOperation = "source-atop"; x.fillStyle = "rgba(225,235,255," + a + ")"; x.fillRect(view.x - 2, view.y - 2, view.width + 4, view.height + 4); x.restore(); }
    }
  }

  // Offscreen canvases for the static layers, where the platform has them. Tests inject o.makeCanvas instead.
  const defaultMake = typeof document !== "undefined" && document.createElement
    ? (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c } : null;

  // The cached frame: blit the static diagonal bands back to front, repainting only the dynamic bits of each band
  // (sparkle, then animals, pennants, strips, flames, cursor and player in painter order) before the next band
  // covers what stands behind it. Bands are rebuilt only when the key changes: rows, view, backing scale bucket,
  // or where shelters, racks, traps, remains, found places and fire bases stand. Time, dark, animals and the player never rebuild.
  const dogPose = o => o.act === "sleep" ? "sleep" : o.walking || o.act === "walk" ? "trot" : o.dog?.state === "wild" ? "stand" : "sit";
  function drawCached(x, v, rows, o, inside, s, t, vp, cache, make) {
    const w = rows[0].length, h = rows.length;
    const places = (list, xy) => (list || []).map(xy).filter(Boolean).sort().join(";");
    const pair = p => Array.isArray(p) && inside(p[0], p[1]) ? p[0] + "," + p[1] : null;
    const sig = "t" + places(o.shelters, pair) + "|r" + places(o.racks, pair) + "|g" + places(o.remains, pair)
      + "|x" + places(o.traps, t => t && inside(t.x, t.y) ? t.x + "," + t.y + ":" + (t.kind === "fishtrap" ? "fishtrap" : "snare") : null)
      + "|p" + places(o.sites, t => t && inside(t.x, t.y) && ["wreck", "cave", "spring"].includes(t.kind) ? t.x + "," + t.y + ":" + t.kind + (t.looted ? "!" : "") : null)
      + "|f" + places(o.fires, f => f && inside(f.x, f.y) ? f.x + "," + f.y + (f.signal ? "!" : "") : null)
      + "|h" + places(o.huts, pair) + "|s" + places(o.stores, pair) + "|i" + places(o.firepits, p => Array.isArray(p) ? p[0] + "," + p[1] + ":" + (p[2] || 1) : "") + "|l" + places(o.lookouts, pair)
      + "|d" + places(o.gardens, t => t && inside(t.x, t.y) ? t.x + "," + t.y + ":" + (t.ripe ? "ripe" : t.planted ? "growing" : "empty") : null)
      + "|b" + places(o.benches, pair)
      + "|a" + (o.raft && inside(o.raft.x, o.raft.y) ? o.raft.x + "," + o.raft.y + ":" + (o.raft.hull < 60 ? "torn" : "sound") : "");
    // Render layers near backing resolution, bucketed so a gliding zoom does not rebuild them every frame.
    const want = Number.isFinite(o.scale) && o.scale > 0 ? o.scale : 1;
    const scale = Math.min(4, Math.max(.25, Math.pow(2, Math.round(Math.log2(want) * 8) / 8)));
    const key = [rows.join("/"), v.tw, v.th, v.ox, v.oy, v.width, v.height, scale, sig].join("|");
    if (cache.key !== key || !cache.bands) {
      const statics = new Map(), putS = (i, j, k) => { const at = i + "," + j; if (!statics.has(at)) statics.set(at, []); statics.get(at).push(k) };
      const hutTiles = new Set((o.huts || []).map(pair).filter(Boolean));
      (o.shelters || []).forEach(p => pair(p) && !hutTiles.has(p[0] + "," + p[1]) && putS(p[0], p[1], "tent"));
      (o.huts || []).forEach(p => pair(p) && putS(p[0], p[1], "hut"));
      (o.stores || []).forEach(p => pair(p) && putS(p[0], p[1], "store"));
      (o.firepits || []).forEach(p => pair(p) && putS(p[0], p[1], "firepit:" + (p[2] || 1)));
      (o.lookouts || []).forEach(p => pair(p) && putS(p[0], p[1], "lookout"));
      (o.gardens || []).forEach(t => t && inside(t.x, t.y) && putS(t.x, t.y, "garden:" + (t.ripe ? "ripe" : t.planted ? "growing" : "empty")));
      (o.benches || []).forEach(p => pair(p) && putS(p[0], p[1], "bench"));
      if (o.raft && inside(o.raft.x, o.raft.y)) putS(o.raft.x, o.raft.y, "raft:" + (o.raft.hull < 60 ? "torn" : "sound"));
      (o.racks || []).forEach(p => pair(p) && putS(p[0], p[1], "rack"));
      (o.traps || []).forEach(t => t && inside(t.x, t.y) && putS(t.x, t.y, t.kind === "fishtrap" ? "fishtrap" : "snare"));
      (o.remains || []).forEach(p => pair(p) && putS(p[0], p[1], "grave"));
      (o.sites || []).forEach(t => t && inside(t.x, t.y) && ["wreck", "cave", "spring"].includes(t.kind) && putS(t.x, t.y, "site:" + t.kind + (t.looted ? "!" : "")));
      (o.fires || []).forEach(f => f && inside(f.x, f.y) && putS(f.x, f.y, f.signal ? "signal" : "fire"));
      const bands = [];
      for (let band = 0; band <= w + h - 2; band++) {
        const i0 = Math.max(0, band - (h - 1)), i1 = Math.min(w - 1, band), cy = v.oy + (band + 1) * v.th / 2;
        const x0 = Math.max(0, v.ox + (2 * i0 - band) * v.tw / 2 - v.tw / 2 - 3 * s), x1 = Math.min(v.width, v.ox + (2 * i1 - band) * v.tw / 2 + v.tw / 2 + 3 * s);
        const y0 = Math.max(0, cy - 36 * s), y1 = Math.min(v.height, cy + 13 * s); // headroom for a lookout
        const canvas = make(Math.ceil((x1 - x0) * scale), Math.ceil((y1 - y0) * scale));
        const bx = canvas && canvas.getContext && canvas.getContext("2d");
        if (!bx || typeof bx.setTransform !== "function") throw new Error("no offscreen canvas");
        bx.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale);
        const water = [], reflect = [];
        for (let i = i0; i <= i1; i++) {
          const j = band - i;
          drawTile(bx, v, rows, i, j, 0, "static");
          if (rows[j][i] === "W") { // still reflections bake into this water tile's band, over the tile, under front bands
            water.push([i, j]);
            const src = reflectionSource(rows, (a, b) => statics.get(a + "," + b), i, j);
            if (src) { drawReflection(bx, v, rows, i, j, src, s); reflect.push([i, j]) }
          }
          const ks = statics.get(i + "," + j); if (!ks) continue;
          const p = spot(v, rows, i, j);
          for (const k of ks) {
            if (k == "tent") drawTent(bx, p, s, 0, "base"); else if (k == "hut") drawHut(bx, p, s, 0, "base");
            else if (k == "store") drawStore(bx, p, s); else if (k.startsWith("firepit")) drawFirepit(bx, p, s, +k.slice(8) || 1);
            else if (k == "lookout") drawLookout(bx, p, s);
            else if (k.startsWith("garden:")) drawGarden(bx, p, s, k !== "garden:empty", k === "garden:ripe");
            else if (k == "bench") drawBench(bx, p, s);
            else if (k.startsWith("raft:")) drawRaft(bx, p, s, k === "raft:torn" ? 40 : 100);
            else if (k == "rack") drawRack(bx, p, s, 0, null, "base");
            else if (k == "snare" || k == "fishtrap") drawTrap(bx, p, s, k);
            else if (k.startsWith("site:")) drawSite(bx, p, s, k.slice(5).replace("!", ""), k.endsWith("!"));
            else if (k == "grave") drawGrave(bx, p, s); else drawFire(bx, p, s, 0, "base", { signal: k == "signal" });
          }
        }
        bands.push({ canvas, x0, y0, x1, y1, water, reflect });
      }
      cache.key = key; cache.bands = bands; cache.scale = scale;
    }
    // Dynamic items in painter order: band, then tile, then the order things were put on a tile (cursor first).
    const items = [], add = (i, j, sub, draw, margin) => { const p = spot(v, rows, i, j); items.push({ band: i + j, i, sub, cx: p.x, cy: p.y, margin, draw: () => draw(p) }) };
    (o.animals || []).forEach(a => { if (a && inside(a.x, a.y)) { const i = a.x, j = a.y, kind = a.kind; add(i, j, 0, p => { const far = animalFar(v, o, vp, p); drawAnimal(x, p, s, kind, t, far); if (["deer", "boar", "goat", "turtle", "bird"].includes(kind) && jitter(i * 7, j * 13) > .55) drawYoung(x, p, s, kind, t, far) }) } });
    (o.shelters || []).forEach(p => { if (pair(p) && !(o.huts || []).some(h => pair(h) && h[0] === p[0] && h[1] === p[1])) { const i = p[0], j = p[1]; add(i, j, 1, q => drawTent(x, q, s, t, "pennant")) } });
    (o.huts || []).forEach(p => { if (pair(p)) { const i = p[0], j = p[1]; add(i, j, 1, q => drawHut(x, q, s, t, "pennant")) } });
    (o.racks || []).forEach(p => { if (pair(p)) { const i = p[0], j = p[1]; add(i, j, 2, q => drawRack(x, q, s, t, (o.drying || []).filter(d => d.x === i && d.y === j), "strips")) } });
    (o.fires || []).forEach(f => { if (f && inside(f.x, f.y)) add(f.x, f.y, 3, q => drawFire(x, q, s, t, "flames", { signal: !!f.signal, wind: WIND[o.weather] ?? .18, far: animalFar(v, o, vp, q) }), f.signal ? 96 * s + 6 : undefined) }); // a signal column shows from far: keep it while any of it could be on screen
    if (o.cursor && inside(o.cursor.i, o.cursor.j)) { const i = o.cursor.i, j = o.cursor.j; add(i, j, -1, () => ring(x, v, rows, i, j, "#ffffff", t)) }
    const pl = o.player, pi = pl && Math.round(pl.x), pj = pl && Math.round(pl.y);
    if (pl && Number.isFinite(pl.x) && Number.isFinite(pl.y) && inside(pi, pj))
      if (o.dog && Number.isFinite(o.dog.x) && inside(Math.round(o.dog.x), Math.round(o.dog.y)))
        add(Math.round(o.dog.x), Math.round(o.dog.y), 3.5, p => { const q = Iso.toScreen(v, o.dog.x + .5, o.dog.y + .5), dp = { x: q.x, y: q.y - up(rows, Math.round(o.dog.x), Math.round(o.dog.y)) }; drawDog(x, dp, s, o.dog, t, animalFar(v, o, vp, dp), dogPose(o)) });
      add(pi, pj, 4, () => { ring(x, v, rows, pi, pj, "#e8b04a", t); const q = Iso.toScreen(v, pl.x + .5, pl.y + .5); drawPlayer(x, { x: q.x, y: q.y - up(rows, pi, pj) }, s, t, o.act === "hunt" && o.bow ? "bow" : o.act || (o.walking || pl.x % 1 !== 0 || pl.y % 1 !== 0 ? "walk" : null), o.actFrom === "hunt" && o.bow ? "bow" : o.actFrom, o.actBlend ?? 1, o.worn || {}, o.days || 0, !!o.torch) });
    // Player and dog reflected in the water in front of them, ordered by that water tile's band.
    if (pl && Number.isFinite(pl.x) && Number.isFinite(pl.y) && inside(pi, pj)) {
      const wt = figureWater(rows, pi, pj);
      if (wt) add(wt[0], wt[1], -2, () => drawFigureReflection(x, v, rows, pl, wt, s, t, false));
    }
    if (o.dog && Number.isFinite(o.dog.x) && Number.isFinite(o.dog.y) && inside(Math.round(o.dog.x), Math.round(o.dog.y))) {
      const wt = figureWater(rows, Math.round(o.dog.x), Math.round(o.dog.y));
      if (wt) add(wt[0], wt[1], -1.9, () => drawFigureReflection(x, v, rows, o.dog, wt, s, t, true));
    }
    items.sort((a, b) => a.band - b.band || a.i - b.i || a.sub - b.sub);
    const view = vp || { x: 0, y: 0, width: v.width, height: v.height }, sc = cache.scale, margin = 46 * s + 6;
    const prints = printGroups(v, rows, o, s, vp);
    // Ripple streaks only over the nearest few reflected tiles (level of detail: far reflections are baked
    // and still, sparkle already moves over them). Nearest the player, else the viewport centre; cap five.
    const focus = o.player && Number.isFinite(o.player.x) ? Iso.toScreen(v, o.player.x + .5, o.player.y + .5) : { x: view.x + view.width / 2, y: view.y + view.height / 2 };
    const ripples = new Map();
    cache.bands.flatMap(b => b.reflect || []).map(([i, j]) => { const p = spot(v, rows, i, j); return [Math.hypot(p.x - focus.x, p.y - focus.y), i, j, p] })
      .filter(([d, i, j, p]) => d <= 190 && p.x + 16 >= view.x && p.x - 16 <= view.x + view.width && p.y + 16 >= view.y && p.y - 16 <= view.y + view.height)
      .sort((a, b) => a[0] - b[0]).slice(0, 5)
      .forEach(([, i, j]) => { const band = i + j; if (!ripples.has(band)) ripples.set(band, []); ripples.get(band).push([i, j]) });
    let next = 0;
    cache.bands.forEach((band, bandIdx) => {
      const dx = Math.max(band.x0, view.x), dy = Math.max(band.y0, view.y);
      const dw = Math.min(band.x1, view.x + view.width) - dx, dh = Math.min(band.y1, view.y + view.height) - dy;
      if (dw > 0 && dh > 0) x.drawImage(band.canvas, (dx - band.x0) * sc, (dy - band.y0) * sc, dw * sc, dh * sc, dx, dy, dw, dh);
      for (const [i, j] of band.water) {
        const cx = v.ox + (i - j) * v.tw / 2, cy = v.oy + (i + j + 1) * v.th / 2;
        if (cx + 24 >= view.x && cx - 24 <= view.x + view.width && cy + 24 >= view.y && cy - 24 <= view.y + view.height) drawSparkle(x, v, rows, i, j, t);
      }
      if (ripples.has(bandIdx)) drawRipples(x, v, rows, ripples.get(bandIdx), s, t);
      drawPrintGroup(x, prints.get(bandIdx));
      while (next < items.length && items[next].band === bandIdx) {
        const it = items[next++];
        const m = it.margin ?? margin; if (it.cx + m >= view.x && it.cx - m <= view.x + view.width && it.cy + m >= view.y && it.cy - m <= view.y + view.height) it.draw();
      }
    });
  }

  // Terrain plus things. o = { player: {x, y} (may be fractional), shelters: [[i, j]], fires: [{x, y, signal?}],
  // dark: 0..1 (or night: bool), time: seconds, walking: bool, act: what he is doing (chop, fish, sleep, ...),
  // bow: hunt with a bow, prints: recent trail [{x, y, age, dog?}] oldest-first, weather/season codes }.
  // Optional o.cache / o.viewport / o.scale / o.makeCanvas turn on the static-layer cache described at the top.
  // At night the picture is tinted blue (only where something was painted) and each fire gets a warm, flickering glow.
  function drawScene(x, v, rows, o = {}) {
    if (!rows || !rows.length || !rows[0] || !rows[0].length) return;
    const s = v.tw / Iso.TW, t = o.time || 0;
    const inside = (i, j) => Number.isInteger(i) && Number.isInteger(j) && j >= 0 && j < rows.length && i >= 0 && i < rows[0].length;
    const dark = o.dark ?? (o.night ? 1 : 0); // 0 full day .. 1 night, so dusk and dawn fade
    const vp = o.viewport && [o.viewport.x, o.viewport.y, o.viewport.width, o.viewport.height].every(Number.isFinite) && o.viewport.width > 0 && o.viewport.height > 0 ? o.viewport : null;
    const finish = () => {
      if (o.time != null) ambient(x, v, t, dark, vp); // ambient life only when the caller is animating
      seasonFx(x, v, t, dark, vp, o.season, o.time != null); // dynamic seasonal tint/speckle; the static cache never sees the season
      weatherFx(x, v, t, dark, vp, o.weather, o.time != null); // dynamic tint/veils/streaks; the static cache never sees the sky
      if (o.glint && o.player && Number.isFinite(o.player.x) && inside(Math.round(o.player.x), Math.round(o.player.y))) {
        const q = Iso.toScreen(v, o.player.x + .5, o.player.y + .5);
        drawGlint(x, { x: q.x + 7 * s, y: q.y - up(rows, Math.round(o.player.x), Math.round(o.player.y)) - 13 * s }, s, t);
      }
      if (dark > 0) {
        x.save(); x.globalCompositeOperation = "source-atop"; x.fillStyle = "rgba(5,10,40," + +(.38 * dark).toFixed(3) + ")";
        if (vp) x.fillRect(vp.x - 2, vp.y - 2, vp.width + 4, vp.height + 4); else x.fillRect(0, 0, v.width, v.height);
        x.restore();
        for (const f of o.fires || []) if (f && inside(f.x, f.y)) {
          const p = spot(v, rows, f.x, f.y);
          if (vp && (p.x + 34 * s < vp.x || p.x - 34 * s > vp.x + vp.width || p.y + 34 * s < vp.y || p.y - 34 * s > vp.y + vp.height)) continue;
          const flick = 1 + Math.sin(t * 8 + f.x * 3) * .09;
          ell(x, p.x, p.y, 30 * s * flick, 15 * s * flick, "rgba(255,170,60," + +(.2 * dark).toFixed(3) + ")");
          ell(x, p.x, p.y, 15 * s * flick, 7.5 * s * flick, "rgba(255,190,80," + +(.22 * dark).toFixed(3) + ")");
        }
        const pl = o.player;
        if (o.torch && pl && Number.isFinite(pl.x) && Number.isFinite(pl.y) && inside(Math.round(pl.x), Math.round(pl.y))) {
          const q = Iso.toScreen(v, pl.x + .5, pl.y + .5), p = { x: q.x, y: q.y - up(rows, Math.round(pl.x), Math.round(pl.y)) - 8 * s };
          if (!vp || (p.x + 26 * s >= vp.x && p.x - 26 * s <= vp.x + vp.width && p.y + 26 * s >= vp.y && p.y - 26 * s <= vp.y + vp.height)) {
            const flick = 1 + Math.sin(t * 9) * .1; // a small fire's glow, dynamic only
            ell(x, p.x, p.y, 22 * s * flick, 11 * s * flick, "rgba(255,170,60," + +(.18 * dark).toFixed(3) + ")");
            ell(x, p.x, p.y, 11 * s * flick, 5.5 * s * flick, "rgba(255,190,80," + +(.2 * dark).toFixed(3) + ")");
          }
        }
        if (o.predator && pl && Number.isFinite(pl.x) && Number.isFinite(pl.y) && inside(Math.round(pl.x), Math.round(pl.y))) {
          const q = Iso.toScreen(v, pl.x + .5, pl.y + .5), p = { x: q.x - 15 * s, y: q.y - up(rows, Math.round(pl.x), Math.round(pl.y)) - 7 * s };
          if (!vp || (p.x + 8 * s >= vp.x && p.x - 8 * s <= vp.x + vp.width && p.y + 8 * s >= vp.y && p.y - 8 * s <= vp.y + vp.height)) drawEyes(x, p, s, t, dark);
        }
      }
    };
    const cache = o.cache && typeof o.cache === "object" ? o.cache : null, make = o.makeCanvas || defaultMake;
    if (cache && make && !cache.failed && typeof x.drawImage === "function") {
      try { drawCached(x, v, rows, o, inside, s, t, vp, cache, make); finish(); return }
      catch { cache.failed = true; cache.key = null; cache.bands = null } // no offscreen canvas here: paint directly, and do not retry every frame
    }
    const at = new Map(), put = (i, j, k) => { const key = i + "," + j; if (!at.has(key)) at.set(key, []); at.get(key).push(k) };
    (o.animals || []).forEach(a => a && inside(a.x, a.y) && put(a.x, a.y, a.kind));
    const hutTiles = new Set((o.huts || []).filter(p => Array.isArray(p) && inside(p[0], p[1])).map(p => p[0] + "," + p[1]));
    (o.shelters || []).forEach(([i, j]) => inside(i, j) && !hutTiles.has(i + "," + j) && put(i, j, "tent"));
    (o.huts || []).forEach(p => Array.isArray(p) && inside(p[0], p[1]) && put(p[0], p[1], "hut"));
    (o.stores || []).forEach(p => Array.isArray(p) && inside(p[0], p[1]) && put(p[0], p[1], "store"));
    (o.firepits || []).forEach(p => Array.isArray(p) && inside(p[0], p[1]) && put(p[0], p[1], "firepit:" + (p[2] || 1)));
    (o.lookouts || []).forEach(p => Array.isArray(p) && inside(p[0], p[1]) && put(p[0], p[1], "lookout"));
    (o.gardens || []).forEach(t => t && inside(t.x, t.y) && put(t.x, t.y, "garden:" + (t.ripe ? "ripe" : t.planted ? "growing" : "empty")));
    (o.benches || []).forEach(p => Array.isArray(p) && inside(p[0], p[1]) && put(p[0], p[1], "bench"));
    if (o.raft && inside(o.raft.x, o.raft.y)) put(o.raft.x, o.raft.y, "raft");
    (o.racks || []).forEach(([i, j]) => inside(i, j) && put(i, j, "rack"));
    (o.traps || []).forEach(t => t && inside(t.x, t.y) && put(t.x, t.y, t.kind === "fishtrap" ? "fishtrap" : "snare"));
    (o.remains || []).forEach(([i, j]) => inside(i, j) && put(i, j, "grave"));
    (o.sites || []).forEach(t => t && inside(t.x, t.y) && ["wreck", "cave", "spring"].includes(t.kind) && put(t.x, t.y, "site:" + t.kind + (t.looted ? "!" : "")));
    (o.fires || []).forEach(f => f && inside(f.x, f.y) && put(f.x, f.y, f.signal ? "signal" : "fire"));
    // The player may stand between tiles while walking: the sprite goes at the exact spot, but is ordered (and ringed) by the nearest tile.
    const pl = o.player, pi = pl && Math.round(pl.x), pj = pl && Math.round(pl.y);
    if (o.dog && Number.isFinite(o.dog.x) && Number.isFinite(o.dog.y) && inside(Math.round(o.dog.x), Math.round(o.dog.y))) put(Math.round(o.dog.x), Math.round(o.dog.y), "dog");
    if (pl && Number.isFinite(pl.x) && Number.isFinite(pl.y) && inside(pi, pj)) put(pi, pj, "player");
    const prints = printGroups(v, rows, o, s, vp), printsDrawn = new Set();
    let ripplesLeft = 5; // same cap as the cached path; painter order spends it on the nearest shore first seen
    const focus = pl && Number.isFinite(pl.x) ? Iso.toScreen(v, pl.x + .5, pl.y + .5) : null;
    drawTerrain(x, v, rows, (i, j) => {
      if (!printsDrawn.has(i + j)) { printsDrawn.add(i + j); drawPrintGroup(x, prints.get(i + j)) }
      if (rows[j][i] === "W") { // still reflection over the tile, ripple streaks near the player, figure reflections
        const src = reflectionSource(rows, (a, b) => at.get(a + "," + b), i, j);
        if (src) {
          drawReflection(x, v, rows, i, j, src, s);
          const p = spot(v, rows, i, j);
          if (ripplesLeft > 0 && (!focus || Math.hypot(p.x - focus.x, p.y - focus.y) <= 190)) { ripplesLeft--; drawRipples(x, v, rows, [[i, j]], s, t) }
        }
        if (pl && Number.isFinite(pl.x) && inside(pi, pj)) { const wt = figureWater(rows, pi, pj); if (wt && wt[0] === i && wt[1] === j) drawFigureReflection(x, v, rows, pl, wt, s, t, false) }
        if (o.dog && Number.isFinite(o.dog.x) && inside(Math.round(o.dog.x), Math.round(o.dog.y))) { const wt = figureWater(rows, Math.round(o.dog.x), Math.round(o.dog.y)); if (wt && wt[0] === i && wt[1] === j) drawFigureReflection(x, v, rows, o.dog, wt, s, t, true) }
      }
      if (o.cursor && o.cursor.i === i && o.cursor.j === j) ring(x, v, rows, i, j, "#ffffff", t);
      const ks = at.get(i + "," + j); if (!ks) return;
      const p = spot(v, rows, i, j);
      for (const k of ks) {
        if (k == "tent") drawTent(x, p, s, t); else if (k == "hut") drawHut(x, p, s, t);
        else if (k == "store") drawStore(x, p, s); else if (k.startsWith("firepit")) drawFirepit(x, p, s, +k.slice(8) || 1);
        else if (k == "lookout") drawLookout(x, p, s);
        else if (k.startsWith("garden:")) drawGarden(x, p, s, k !== "garden:empty", k === "garden:ripe");
        else if (k == "bench") drawBench(x, p, s);
        else if (k == "raft") drawRaft(x, p, s, o.raft?.hull ?? 100);
        else if (k == "grave") drawGrave(x, p, s); else if (k == "fire" || k == "signal") drawFire(x, p, s, t, undefined, { signal: k == "signal", wind: WIND[o.weather] ?? .18, far: animalFar(v, o, vp, p) });
        else if (k == "rack") drawRack(x, p, s, t, (o.drying || []).filter(d => d.x === i && d.y === j));
        else if (k == "snare" || k == "fishtrap") drawTrap(x, p, s, k);
        else if (k.startsWith("site:")) drawSite(x, p, s, k.slice(5).replace("!", ""), k.endsWith("!"));
        else if (k == "dog") { const q = Iso.toScreen(v, o.dog.x + .5, o.dog.y + .5), dp = { x: q.x, y: q.y - up(rows, i, j) }; drawDog(x, dp, s, o.dog, t, animalFar(v, o, vp, dp), dogPose(o)) }
        else if (k != "player") { const far = animalFar(v, o, vp, p); drawAnimal(x, p, s, k, t, far); if (["deer", "boar", "goat", "turtle", "bird"].includes(k) && jitter(i * 7, j * 13) > .55) drawYoung(x, p, s, k, t, far) }
        else { ring(x, v, rows, i, j, "#e8b04a", t); const q = Iso.toScreen(v, pl.x + .5, pl.y + .5); drawPlayer(x, { x: q.x, y: q.y - up(rows, i, pj) }, s, t, o.act === "hunt" && o.bow ? "bow" : o.act || (o.walking || pl.x % 1 !== 0 || pl.y % 1 !== 0 ? "walk" : null), o.actFrom === "hunt" && o.bow ? "bow" : o.actFrom, o.actBlend ?? 1, o.worn || {}, o.days || 0, !!o.torch) }
      }
    }, t, vp);
    finish();
  }

  const api = { LOOK, shade, drawTerrain, drawScene, weatherFx, WX_TINT, seasonFx, SEASON_TINT, poseOf, reflectionSource, WIND };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.IsoView = api;
})();
