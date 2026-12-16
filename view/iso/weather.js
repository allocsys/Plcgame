// Weather and seasons over the island (plan.md R4.4): painted per frame in finish(), never into
// the static layers, so a change of sky rebuilds nothing. Deterministic in t. WIND is smoke drift
// and how hard flames lean, by weather code.
import { ell, ells, jitter, line, lines, up } from "./paint.js";

// Wind by weather code, for smoke drift (and how hard flames lean): calm air lets a column rise straight,
// storm air tears it sideways. Pure in the code, so the picture stays deterministic in t.
export const WIND = { calm: 0, clear: .18, fog: .1, heat: .15, overcast: .25, cold: .3, drizzle: .35, rain: .55, storm: 1, thunder: 1 };
// part: "base" is the static stones and logs, "flames" the fire itself repainted per frame; no part paints both.
// opts: { signal } a signal fire (bigger pile, taller flames, a tall smoke column a ship could see, painted in
// full however far away it is — that is its job), { wind } 0..1 drift, { far } level of detail for a campfire
// well away from the player and screen centre (fewer puffs and embers, same silhouette).


// The season over the island, painted per frame in finish() like the weather (never into the static layers,
// so a season turn rebuilds nothing): fresh green in spring, golden in summer, warm in autumn with a few
// falling leaves, pale blue in winter with snow dusting. Speckle is one batched path, deterministic in t.
export const SEASON_TINT = { spring: "rgba(110,220,140,.06)", summer: "rgba(255,190,80,.08)", autumn: "rgba(220,120,40,.12)", winter: "rgba(170,200,240,.14)" };
export function seasonFx(x, v, t, dark, vp, code, animated) {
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
export const WX_TINT = { overcast: "rgba(90,100,112,.13)", drizzle: "rgba(72,90,112,.14)", rain: "rgba(60,80,110,.15)", storm: "rgba(20,28,50,.3)", thunder: "rgba(14,20,42,.36)", cold: "rgba(140,180,240,.12)", heat: "rgba(255,160,70,.13)", calm: "rgba(255,214,130,.12)", fog: "rgba(205,218,228,.2)" };
export function weatherFx(x, v, t, dark, vp, code, animated) {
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

