// Water (plan.md R4.4): moving sparkle, reflections of still things and of the player/dog,
// and ripple streaks. Still reflections bake into the static bands; ripples repaint per frame.
import Iso from "./iso.js";
import { ell, j2, jitter, lines, poly, spot, up } from "./paint.js";

// Moving sparkle on a water tile: the one tile detail repainted every frame in the cached path, so it lives apart.
export function drawSparkle(x, v, rows, i, j, t) {
  const p = Iso.toScreen(v, i + .5, j + .5), mx = p.x, my = p.y - up(rows, i, j), u = v.tw / Iso.TW;
  for (let n = 0; n < 2; n++) {
    const ph = (t * .35 + j2(i, j, n)) % 1, sx = mx + (j2(i, j, n + 2) - .5) * 18 * u + ph * 6 * u, sy = my + (j2(i, j, n + 6) - .5) * 7 * u;
    ell(x, sx, sy, (2.6 - ph * 1.4) * u, .8 * u, "rgba(190,225,250," + (.5 * (1 - ph)).toFixed(3) + ")");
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
export function reflectionSource(rows, kindsAt, i, j) {
  let best = null;
  for (const [si, sj] of [[i, j - 1], [i - 1, j], [i - 1, j - 1]]) { // the land behind the water, screen-up
    if (sj < 0 || si < 0 || sj >= rows.length || si >= rows[0].length) continue;
    const k = rows[sj][si]; if (k === "W") continue;
    const kinds = kindsAt ? kindsAt(si, sj) || [] : [];
    let kind = null, score = 0;
    for (const c of kinds) {
      const name = c.startsWith("site:wreck") ? "wreck" : c.startsWith("raft") ? "raft" : c.startsWith("tent") ? "tent" : c.startsWith("hut") ? "hut" : c;
      if (["hut", "tent", "lookout", "raft", "wreck", "grave"].includes(name) && score < 5) { kind = name; score = 5 }
    }
    if (!kind && k === "F") { kind = "tree"; score = 4 }
    else if (!kind && k === "S" && jitter(si, sj) > .62) { kind = "palm"; score = 3 } // the same palm drawTile plants
    else if (!kind && (k === "R" || k === "H")) { kind = k === "R" ? "rock" : "hill"; score = 2 }
    if (kind && (!best || score > best.score)) best = { kind, si, sj, score };
  }
  return best;
}
export function drawReflection(x, v, rows, i, j, src, s) {
  const [col, len, hw] = REFLECT[src.kind], p = spot(v, rows, i, j), q = spot(v, rows, src.si, src.sj);
  const bx = (p.x + q.x) / 2 + (jitter(i * 3, j * 7) - .5) * 2 * s, by = (p.y + q.y) / 2 + 1.6 * s;
  poly(x, [{ x: bx - hw * s, y: by }, { x: bx + hw * s, y: by }, { x: bx + hw * .34 * s, y: by + len * s }, { x: bx - hw * .34 * s, y: by + len * s }], col + ".24)");
  ell(x, bx + (jitter(i, j * 3) - .5) * 3 * s, by + len * .45 * s, hw * .82 * s, 1.5 * s, col + ".14)");
  ell(x, bx + (jitter(i * 5, j) - .5) * 4 * s, by + len * .82 * s, hw * .55 * s, 1.2 * s, col + ".08)");
}
// Ripple streaks over a reflected tile, wobbling with t (frozen at t=0 under reduced motion, like sparkle).
// The caller caps how many tiles ripple and how near they must be; one batched stroke for the whole set.
export function drawRipples(x, v, rows, tiles, s, t) {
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
export function figureWater(rows, i, j) {
  for (const [wi, wj] of [[i + 1, j + 1], [i + 1, j], [i, j + 1]])
    if (wj >= 0 && wi >= 0 && wj < rows.length && wi < rows[0].length && rows[wj][wi] === "W") return [wi, wj];
  return null;
}
export function drawFigureReflection(x, v, rows, fig, water, s, t, dog) {
  const p = Iso.toScreen(v, fig.x + .5, fig.y + .5), q = spot(v, rows, water[0], water[1]);
  const bx = (p.x + q.x) / 2 + Math.sin(t * 2.3 + fig.x) * 1.1 * s, by = (p.y + q.y) / 2 + 2.4 * s;
  const len = (dog ? 7 : 11) * s, hw = (dog ? 5.5 : 3.6) * s;
  poly(x, [{ x: bx - hw, y: by }, { x: bx + hw, y: by }, { x: bx + hw * .4, y: by + len }, { x: bx - hw * .4, y: by + len }],
    dog ? "rgba(122,82,46,.22)" : "rgba(188,78,58,.22)");
  if (!dog) ell(x, bx, by + len + 1.2 * s, 2.4 * s, 1.7 * s, "rgba(240,207,160,.18)"); // his head, furthest down
}

