// Terrain (plan.md R4.4): trees and tile detail, one tile (side faces, top diamond, detail)
// and every tile back to front. Deterministic for a given time t (sway and shimmer).
import Iso from "./iso.js";
import { LOOK, UNKNOWN, ell, j2, jitter, line, poly, shade, up } from "./paint.js";
import { drawSparkle } from "./water.js";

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


// One tile: side faces (land only), then the top diamond, then its detail. t is seconds, for shimmer and sway.
// mode "static" paints the cacheable picture (t=0, no sparkle: that is repainted per frame over the blit).
export function drawTile(x, v, rows, i, j, t, mode) {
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
export function drawTerrain(x, v, rows, after, t = 0, vp) {
  const h = rows.length, w = h ? rows[0].length : 0;
  for (const [i, j] of Iso.order(w, h)) {
    if (vp) {
      const cx = v.ox + (i - j) * v.tw / 2, cy = v.oy + (i + j + 1) * v.th / 2;
      if (cx + v.tw < vp.x || cx - v.tw > vp.x + vp.width || cy + v.th * 1.5 < vp.y || cy - v.th * 2.5 > vp.y + vp.height) continue;
    }
    drawTile(x, v, rows, i, j, t); if (after) after(i, j)
  }
}

