// Things standing on tiles (plan.md R4.4): tent, grave, rack, trap, buildings, raft, found
// places and fire. p is the middle of the tile top, s scales with the tile size. Still things
// paint into the static layers; flames, smoke and pennants repaint per frame.
import { ell, ells, line, poly, pt } from "./paint.js";

// ---- Things standing on tiles: shelter, fire, player. p is the middle of the tile top, s scales with the tile size. ----



// part: "base" is the static tent, "pennant" the fluttering flag repainted per frame; no part paints both.
// up = { cap, ins } (tent expansions/insulation): cap 2 adds a lean-to wing
// on the right, cap 3 a second wing on the left; ins 1 wraps both slopes
// in dark stitched hide, ins 2 adds a pale clay skirt and terracotta band
// — both read at phone size, unlike a tint change.
export function drawTent(x, p, s, t, part, up = {}) {
  const cap = up.cap || 1, ins = up.ins || 0;
  if (part !== "pennant") {
    ell(x, p.x, p.y + 2 * s, (11 + (cap - 1) * 3.4) * s, 4 * s, "rgba(0,0,0,.3)");
    if (cap >= 3) { // left wing first, behind the main slope
      poly(x, [pt(p, s, -16.5, 3.4), pt(p, s, -8, 3.4), pt(p, s, -8, -6.5)], "#b89a6e");
      poly(x, [pt(p, s, -16.5, 3.4), pt(p, s, -8, -6.5), pt(p, s, -13, -6.5)], "#9a7d54");
      line(x, pt(p, s, -16.5, 3.4), pt(p, s, -13, -6.5), "rgba(90,70,40,.55)", .8 * s);
      poly(x, [pt(p, s, -13.6, 3.4), pt(p, s, -11.4, 3.4), pt(p, s, -12.5, -1.5)], "#3a2e1e");
    }
    poly(x, [pt(p, s, -10, 3), pt(p, s, 0, 3), pt(p, s, 0, -14)], "#cdb68a");
    poly(x, [pt(p, s, 0, 3), pt(p, s, 10, 3), pt(p, s, 0, -14)], "#a68c62");
    line(x, pt(p, s, -10, 3), pt(p, s, 0, -14), "rgba(90,70,40,.5)", .8 * s);
    line(x, pt(p, s, -5, 3), pt(p, s, 0, -14), "rgba(90,70,40,.35)", .7 * s);
    line(x, pt(p, s, 5, 3), pt(p, s, 0, -14), "rgba(90,70,40,.35)", .7 * s);
    if (cap >= 2) { // right lean-to wing, lower than the main ridge
      poly(x, [pt(p, s, 8, 3.4), pt(p, s, 16.5, 3.4), pt(p, s, 13, -6.5)], "#8f744c");
      poly(x, [pt(p, s, 8, 3.4), pt(p, s, 13, -6.5), pt(p, s, 8, -6.5)], "#a68c62");
      line(x, pt(p, s, 16.5, 3.4), pt(p, s, 13, -6.5), "rgba(90,70,40,.55)", .8 * s);
      poly(x, [pt(p, s, 11.4, 3.4), pt(p, s, 13.6, 3.4), pt(p, s, 12.5, -1.5)], "#3a2e1e");
    }
    if (ins >= 1) { // dark hide wrapped over both slopes, pale stitching along the top seam
      poly(x, [pt(p, s, -9.4, 3), pt(p, s, 0, 3), pt(p, s, 0, -9.2), pt(p, s, -4.6, -9.2)], "#7a4a28");
      poly(x, [pt(p, s, 0, 3), pt(p, s, 9.4, 3), pt(p, s, 4.6, -9.2), pt(p, s, 0, -9.2)], "#633b1f");
      for (let i = 0; i < 4; i++) { // stitch dashes
        line(x, pt(p, s, -4.4 + i * 1.1, -8.6 + i * .2), pt(p, s, -3.9 + i * 1.1, -8.5 + i * .2), "#e8d5ae", .9 * s);
        line(x, pt(p, s, 4.4 - i * 1.1, -8.6 + i * .2), pt(p, s, 3.9 - i * 1.1, -8.5 + i * .2), "#e8d5ae", .9 * s);
      }
      line(x, pt(p, s, -9.4, 3), pt(p, s, 9.4, 3), "#4a2e16", 1.4 * s); // rolled eave
    }
    if (ins >= 2) { // pale clay skirt + terracotta band sealing the lower walls
      poly(x, [pt(p, s, -10, 3), pt(p, s, 0, 3), pt(p, s, -2.6, -4.2), pt(p, s, -7.8, -4.2)], "#dcb98f");
      poly(x, [pt(p, s, 0, 3), pt(p, s, 10, 3), pt(p, s, 7.8, -4.2), pt(p, s, 2.6, -4.2)], "#c9a273");
      poly(x, [pt(p, s, -8.6, -.6), pt(p, s, -1.4, -.6), pt(p, s, -2, -2.2), pt(p, s, -7.9, -2.2)], "#b4653a");
      poly(x, [pt(p, s, 1.4, -.6), pt(p, s, 8.6, -.6), pt(p, s, 7.9, -2.2), pt(p, s, 2, -2.2)], "#a3562f");
      line(x, pt(p, s, -7.8, -4.2), pt(p, s, 7.8, -4.2), "#8a5a34", 1 * s);
    }
    poly(x, [pt(p, s, -2.5, 3), pt(p, s, 2.5, 3), pt(p, s, 0, -5)], "#3a2e1e");
    if (ins >= 1) { // heavy door flap with a warm slit of firelight
      poly(x, [pt(p, s, .4, 3), pt(p, s, 2.9, 3), pt(p, s, .4, -4.6)], "#54351c");
      line(x, pt(p, s, .45, 2.8), pt(p, s, .45, -4.2), "#ffb84d", 1 * s);
    }
  }
  if (part === "base") return;
  // A little pennant that flutters, so camp reads as home from across the island.
  const fl = Math.sin(t * 5) * 1.2;
  line(x, pt(p, s, 0, -14), pt(p, s, 0, -19), "#6b4a2e", 1 * s);
  poly(x, [pt(p, s, 0, -19), pt(p, s, 5.4, -17.6 + fl * .4), pt(p, s, 0, -16.2)], "#e8b04a");
}
// The remains of an earlier castaway: a small cairn with a cross, mossy with age.
export function drawGrave(x, p, s) {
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
export function drawGlint(x, p, s, t) {
  const r = (5 + Math.sin(t * 6) * 1.6) * s, a = .55 + .35 * Math.sin(t * 6);
  line(x, { x: p.x - r, y: p.y }, { x: p.x + r, y: p.y }, "rgba(255,244,190," + a.toFixed(2) + ")", 1.1 * s);
  line(x, { x: p.x, y: p.y - r }, { x: p.x, y: p.y + r }, "rgba(255,244,190," + a.toFixed(2) + ")", 1.1 * s);
  ell(x, p.x, p.y, 2 * s, 2 * s, "rgba(255,250,220,.9)");
}
// A drying rack: two posts and a crossbar, with strips hanging when food is on it (pale while drying, dark once ready).
// part: "base" is the static frame, "strips" the swaying food repainted per frame; no part paints both.
export function drawRack(x, p, s, t, drying, part) {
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
export function drawTrap(x, p, s, kind) {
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
export function drawHut(x, p, s, t, part, up = {}) {
  const cap = up.cap || 1, ins = up.ins || 0;
  if (part !== "pennant") {
    ell(x, p.x, p.y + 2.4 * s, (12 + (cap - 1) * 3.4) * s, 4.2 * s, "rgba(0,0,0,.32)");
    if (cap >= 3) { // left annex: lower walls under a lean-to roof
      poly(x, [pt(p, s, -16, 3.4), pt(p, s, -8.5, 3.4), pt(p, s, -8.5, -3.4), pt(p, s, -16, -1.6)], "#96754e");
      poly(x, [pt(p, s, -17.4, -1.2), pt(p, s, -8.5, -5.2), pt(p, s, -8.5, -3), pt(p, s, -17.4, .6)], "#b8945e");
      poly(x, [pt(p, s, -13.6, 3.4), pt(p, s, -11.6, 3.4), pt(p, s, -11.9, -.8), pt(p, s, -13.3, -.8)], "#5d4028");
    }
    poly(x, [pt(p, s, -9.5, 3), pt(p, s, 0, 3), pt(p, s, 0, -8), pt(p, s, -9.5, -5)], "#a9825a");
    poly(x, [pt(p, s, 0, 3), pt(p, s, 9.5, 3), pt(p, s, 9.5, -5), pt(p, s, 0, -8)], "#8a6a44");
    for (const dx of [-7, -4, 4, 7]) line(x, pt(p, s, dx, 3), pt(p, s, dx, -5.6), "rgba(90,64,36,.45)", .7 * s);
    poly(x, [pt(p, s, -11.5, -4.6), pt(p, s, 0, -16.5), pt(p, s, 0, -7.6)], "#c9a86a");
    poly(x, [pt(p, s, 0, -16.5), pt(p, s, 11.5, -4.6), pt(p, s, 0, -7.6)], "#a8844e");
    for (const dx of [-7.5, -4, 4, 7.5]) line(x, pt(p, s, dx, -6.4), pt(p, s, dx * .35, -14.6), "rgba(120,90,45,.5)", .7 * s);
    if (cap >= 2) { // right annex with its own little door
      poly(x, [pt(p, s, 8.5, 3.4), pt(p, s, 16, 3.4), pt(p, s, 16, -1.6), pt(p, s, 8.5, -3.4)], "#7d5f3c");
      poly(x, [pt(p, s, 8.5, -5.2), pt(p, s, 17.4, -1.2), pt(p, s, 17.4, .6), pt(p, s, 8.5, -3)], "#9a7a48");
      poly(x, [pt(p, s, 11.6, 3.4), pt(p, s, 13.6, 3.4), pt(p, s, 13.3, -.8), pt(p, s, 11.9, -.8)], "#4a3220");
    }
    if (ins >= 1) { // dark hide panels wrapping both walls, pale stitching
      poly(x, [pt(p, s, -9.5, 3), pt(p, s, 0, 3), pt(p, s, 0, -6.4), pt(p, s, -9.5, -3.8)], "#7a4a28");
      poly(x, [pt(p, s, 0, 3), pt(p, s, 9.5, 3), pt(p, s, 9.5, -3.8), pt(p, s, 0, -6.4)], "#633b1f");
      for (const dx of [-7, -4, 4, 7]) line(x, pt(p, s, dx, 2.6), pt(p, s, dx, -4.4), "#e8d5ae", .7 * s);
    }
    if (ins >= 2) { // pale clay-daubed lower walls with a terracotta band
      poly(x, [pt(p, s, -9.5, 3), pt(p, s, 0, 3), pt(p, s, 0, -2.4), pt(p, s, -9.5, -1)], "#dcb98f");
      poly(x, [pt(p, s, 0, 3), pt(p, s, 9.5, 3), pt(p, s, 9.5, -1), pt(p, s, 0, -2.4)], "#c9a273");
      poly(x, [pt(p, s, -9.5, .4), pt(p, s, 0, .4), pt(p, s, 0, -1), pt(p, s, -9.5, .1)], "#b4653a");
      poly(x, [pt(p, s, 0, .4), pt(p, s, 9.5, .4), pt(p, s, 9.5, .1), pt(p, s, 0, -1)], "#a3562f");
      line(x, pt(p, s, -9.5, -1), pt(p, s, 0, -2.4), "#8a5a34", 1 * s);
      line(x, pt(p, s, 0, -2.4), pt(p, s, 9.5, -1), "#8a5a34", 1 * s);
    }
    poly(x, [pt(p, s, -2.6, 3), pt(p, s, 2.6, 3), pt(p, s, 2.2, -4.6), pt(p, s, -2.2, -4.6)], "#6e5136");
    line(x, pt(p, s, 0, 3), pt(p, s, 0, -4.6), "rgba(40,28,16,.6)", .8 * s);
    if (ins >= 1) { // heavier door flap, warm slit of firelight
      poly(x, [pt(p, s, .3, 3), pt(p, s, 3, 3), pt(p, s, 2.6, -4.4), pt(p, s, .3, -4.4)], "#54351c");
      line(x, pt(p, s, .35, 2.8), pt(p, s, .35, -4), "#ffb84d", 1 * s);
    }
    ell(x, p.x + 6.4 * s, p.y - 1.6 * s, 1.7 * s, 1.3 * s, "#3a2e1e");
  }
  if (part === "base") return;
  const fl = Math.sin(t * 5) * 1.2;
  line(x, pt(p, s, 0, -16.5), pt(p, s, 0, -21), "#6b4a2e", 1 * s);
  poly(x, [pt(p, s, 0, -21), pt(p, s, 5.4, -19.6 + fl * .4), pt(p, s, 0, -18.2)], "#c2543f");
}
export function drawStore(x, p, s) {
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
export function drawFirepit(x, p, s, lv = 1) {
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
export function drawLookout(x, p, s) {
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
export function drawGarden(x, p, s, planted, ripe) {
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
export function drawBench(x, p, s) {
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
export function drawRaft(x, p, s, hull = 100, size = 1) {
  ell(x, p.x, p.y + 2.2 * s, 11 * s, 3 * s, "rgba(0,0,0,.3)");
  const logs = size === 2 ? 3 : 2; // an enlarged raft is visibly broader
  for (let n = -logs; n <= logs; n++) {
    const dx = n * 3.6, dy = Math.abs(n) * .7;
    poly(x, [pt(p, s, dx - 1.6, 1.6 + dy), pt(p, s, dx + 1.6, 1.6 + dy), pt(p, s, dx + 1.2, -3.4 + dy), pt(p, s, dx - 1.2, -3.4 + dy)], n % 2 ? "#8a6238" : "#75522e");
    ell(x, p.x + dx * s, p.y + (1.8 + dy) * s, 1.5 * s, .8 * s, "#c9a86a");
  }
  line(x, pt(p, s, -8.6 - logs, -.6), pt(p, s, 8.6 + logs, -.6), "#5a4630", 1.1 * s); // lashings
  line(x, pt(p, s, -8.6 - logs, -2.6), pt(p, s, 8.6 + logs, -2.6), "#5a4630", 1.1 * s);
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
export function drawSite(x, p, s, kind, looted) {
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


export function drawFire(x, p, s, t, part, opts = {}) {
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

