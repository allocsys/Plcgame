// Sky over the island (S3-T1/S3-T5 rendering): season tint, weather
// tint/veils/streaks and night darkness, painted per frame over the
// dynamic layer and never into the static cache, so a change of sky
// rebuilds nothing. Ported from the old view/iso/weather.js and the
// night finish in view/iso/scene.js: same tints, same streak/fog/
// speckle counts, deterministic in t. The three full-viewport tints
// (season, weather, night) are composited arithmetically into one
// fill, so the overlay costs one blit-sized fill plus its particles
// however dark and stormy it gets (perf gate, plan.md 12.9).

import type { SeasonName, WeatherCode } from "../rules/weather.ts";
import { daylightAtStep, seasonAtStep, weatherCodeAtStep } from "../rules/weather.ts";
import { shipDay } from "../rules/escape.ts";
import { STEPS_PER_DAY, dayAtStep } from "../rules/time-scale.ts";
import type { SimState } from "../sim/state.ts";
import type { IsoView } from "./iso.ts";
import { toScreen } from "./iso.ts";
import type { Ctx } from "./paint.ts";
import { ell, jitter, line, poly, up } from "./paint.ts";
import type { ViewportRect } from "./terrain.ts";

// Wind by weather code (old WIND): smoke drift / flame lean, kept
// for the fire painter; exported so the table ports whole.
export const WIND: Readonly<Record<WeatherCode, number>> = {
  calm: 0, clear: 0.18, fog: 0.1, heat: 0.15, overcast: 0.25,
  drizzle: 0.35, rain: 0.55, cold: 0.3, storm: 1, thunder: 1,
};

type Rgba = readonly [number, number, number, number];

export const SEASON_TINT: Readonly<Record<SeasonName, Rgba>> = {
  spring: [110, 220, 140, 0.06],
  summer: [255, 190, 80, 0.08],
  autumn: [220, 120, 40, 0.12],
  winter: [170, 200, 240, 0.14],
};

export const WX_TINT: Partial<Readonly<Record<WeatherCode, Rgba>>> = {
  overcast: [90, 100, 112, 0.13],
  drizzle: [72, 90, 112, 0.14],
  rain: [60, 80, 110, 0.15],
  storm: [20, 28, 50, 0.3],
  thunder: [14, 20, 42, 0.36],
  cold: [140, 180, 240, 0.12],
  heat: [255, 160, 70, 0.13],
  calm: [255, 214, 130, 0.12],
  fog: [205, 218, 228, 0.2],
};

// Night blue, alpha scaled by darkness. Deeper than the old scene finish
// (0.38): on a phone screen 22:33 looked like noon (todo #17).
export const NIGHT_TINT: Rgba = [4, 8, 34, 0.62];

// Composite rgba layers (bottom first) into one rgba() fill.
function composite(layers: Rgba[]): string | null {
  let r = 0, g = 0, b = 0, a = 0;
  for (const [lr, lg, lb, la] of layers) {
    if (la <= 0) continue;
    const out = la + a * (1 - la);
    r = (lr * la + r * a * (1 - la)) / out;
    g = (lg * la + g * a * (1 - la)) / out;
    b = (lb * la + b * a * (1 - la)) / out;
    a = out;
  }
  if (a <= 0.004) return null;
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a.toFixed(3)})`;
}

export interface SkyInput {
  code: WeatherCode;
  season: SeasonName;
  // 0 full day .. 1 pitch night (1 - daylight).
  dark: number;
  // Seconds, for streaks, veils, speckle and lightning.
  time: number;
  // Lit fire ground points in world px, for the night glow.
  fires: { x: number; y: number }[];
  // Hero ground point when a torch is lit, else null.
  torch: { x: number; y: number } | null;
  // Sprite scale (view.tw / TW).
  scale: number;
}

// The composited sky tint (season + weather + lightning + night)
// as one rgba() fill, or null for a clear spring day. Darkness is
// quantized so the renderer can bake the tint into a copy of the
// static scene and rebuild only when the bucket changes: a
// full-viewport alpha fill every frame doubles raster cost and
// broke the perf gate (S3-T1 CI), a baked tint costs nothing.
export function skyTint(code: WeatherCode, season: SeasonName, dark: number, t: number): string | null {
  const layers: Rgba[] = [SEASON_TINT[season]];
  const wxTint = WX_TINT[code];
  if (wxTint) layers.push(wxTint);
  if (code === "thunder" || code === "storm") {
    const ph = t % (code === "thunder" ? 7 : 11);
    const a = ph < 0.09 ? 0.22 : ph > 0.16 && ph < 0.24 ? 0.14 : 0;
    if (a) layers.push([225, 235, 255, a]);
  }
  const quantizedDark = Math.round(dark / 0.02) * 0.02;
  if (quantizedDark > 0) {
    layers.push([NIGHT_TINT[0], NIGHT_TINT[1], NIGHT_TINT[2], NIGHT_TINT[3] * quantizedDark]);
  }
  return composite(layers);
}

export function skyTintForState(state: SimState, time: number): string | null {
  return skyTint(
    weatherCodeAtStep(state.seed, state.step),
    seasonAtStep(state.step),
    1 - daylightAtStep(state.step),
    time,
  );
}

// Paint the sky particles/glow over viewport vp (world px); the
// tint itself is baked by the renderer (skyTint above). Particles
// are placed over the island picture and culled to vp, exactly as
// the old painter placed them over v.width/v.height.
export function drawSky(
  x: Ctx,
  vp: ViewportRect,
  width: number,
  height: number,
  sky: SkyInput,
): void {
  const { code, season, dark, time: t } = sky;

  const vis = (cx: number, cy: number, r: number): boolean =>
    cx + r >= vp.x && cx - r <= vp.x + vp.width && cy + r >= vp.y && cy - r <= vp.y + vp.height;

  // Season speckle: winter snow dusting, autumn falling leaves.
  if (season === "winter" || season === "autumn") {
    const fall = t * (season === "winter" ? 14 : 9);
    const dots: [number, number, number, number][] = [];
    for (let i = 0; i < 36; i++) {
      const sx = jitter(i, 97) * width + Math.sin(t * 0.8 + i * 1.7) * 4;
      const sy = (jitter(i, 101) * height + fall + i * 29) % height;
      if (vis(sx, sy, 3)) dots.push([sx, sy, season === "winter" ? 1.6 : 2.2, season === "winter" ? 1.1 : 1.4]);
    }
    if (dots.length) {
      x.beginPath();
      for (const [cx, cy, rx, ry] of dots) {
        x.moveTo(cx + rx, cy);
        x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      }
      x.fillStyle = season === "winter"
        ? `rgba(240,248,255,${(0.5 * (1 - dark * 0.6)).toFixed(3)})`
        : "rgba(214,120,44,.55)";
      x.fill();
    }
  }

  if (code === "fog") {
    // Veils drifting across, deeper at night; nested ellipses so
    // the edge fades instead of seaming as one flat oval.
    for (let n = 0; n < 5; n++) {
      const cx = ((jitter(n, 61) * width + t * (5 + n * 2)) % (width * 1.4)) - width * 0.2;
      const cy = height * (0.16 + n * 0.19);
      if (!vis(cx, cy, width * 0.3)) continue;
      for (const [r, a] of [[1, 0.05], [0.78, 0.06], [0.55, 0.07]] as [number, number][]) {
        ell(x, cx, cy, width * 0.3 * r, height * 0.07 * r,
          `rgba(228,238,246,${(a + 0.04 * dark).toFixed(3)})`);
      }
    }
  }
  if (code === "heat") {
    if (vis(width / 2, height * 0.2, width * 0.4)) {
      ell(x, width / 2, height * 0.2, width * 0.4, height * 0.16,
        `rgba(255,200,110,${(0.14 * (1 - dark)).toFixed(3)})`);
    }
    for (let n = 0; n < 8; n++) {
      const sx = jitter(n, 71) * width + Math.sin(t * 2.2 + n * 1.9) * 5;
      const sy = height * (0.3 + jitter(n, 73) * 0.55);
      if (vis(sx, sy, 16)) {
        line(x, { x: sx, y: sy }, { x: sx + 3, y: sy - 14 },
          `rgba(255,230,180,${(0.2 * (1 - dark)).toFixed(3)})`, 1.6);
      }
    }
  }
  if (code === "calm" && vis(width / 2, height * 0.3, width * 0.42)) {
    ell(x, width / 2, height * 0.3, width * 0.42, height * 0.2,
      `rgba(255,226,150,${(0.13 * (1 - dark)).toFixed(3)})`);
  }
  if (code === "cold") {
    for (let n = 0; n < 4; n++) {
      const cx = n % 2 ? vp.x + vp.width : vp.x;
      const cy = n < 2 ? vp.y : vp.y + vp.height;
      ell(x, cx, cy, vp.width * 0.34, vp.height * 0.2, "rgba(205,232,255,.2)");
    }
  }
  if (code === "drizzle" || code === "rain" || code === "storm" || code === "thunder") {
    // Falling streaks, denser and faster the worse it is. Snow is
    // the winter speckle above; cold snaps get frost, as in the old.
    const n = code === "drizzle" ? 14 : code === "rain" ? 30 : 44;
    const fall = t * (code === "drizzle" ? 90 : 190);
    const len = code === "drizzle" ? 6 : 11;
    x.beginPath();
    for (let i = 0; i < n; i++) {
      const sx = jitter(i, 83) * width;
      const sy = (jitter(i, 89) * height + fall + i * 37) % height;
      if (!vis(sx, sy, len)) continue;
      x.moveTo(sx, sy);
      x.lineTo(sx - 2.5, sy + len);
    }
    x.strokeStyle = "rgba(200,220,255,.34)";
    x.lineWidth = 1.3;
    x.stroke();
  }

  // Night glow: fires and a carried torch shine through the dark.
  if (dark > 0) {
    const s = sky.scale;
    for (const f of sky.fires) {
      if (!vis(f.x, f.y, 34 * s)) continue;
      const flick = 1 + Math.sin(t * 8 + f.x * 3) * 0.09;
      ell(x, f.x, f.y, 30 * s * flick, 15 * s * flick, `rgba(255,170,60,${(0.2 * dark).toFixed(3)})`);
      ell(x, f.x, f.y, 15 * s * flick, 7.5 * s * flick, `rgba(255,190,80,${(0.22 * dark).toFixed(3)})`);
    }
    if (sky.torch && vis(sky.torch.x, sky.torch.y, 26 * s)) {
      const flick = 1 + Math.sin(t * 9) * 0.1;
      ell(x, sky.torch.x, sky.torch.y, 22 * s * flick, 11 * s * flick, `rgba(255,170,60,${(0.18 * dark).toFixed(3)})`);
      ell(x, sky.torch.x, sky.torch.y, 11 * s * flick, 5.5 * s * flick, `rgba(255,190,80,${(0.2 * dark).toFixed(3)})`);
    }
  }
}

// Sky particles for a sim state: code/season/darkness derived from
// seed + step, fire and torch glow points from the entities/hero.
export function drawSkyForState(
  x: Ctx,
  vp: ViewportRect,
  v: IsoView,
  rows: string[],
  state: SimState,
  heroAt: { x: number; y: number } | null,
  time: number,
  scale: number,
): void {
  const code = weatherCodeAtStep(state.seed, state.step);
  const season = seasonAtStep(state.step);
  const dark = 1 - daylightAtStep(state.step);
  // Clear spring/summer day: no particles, no glow, nothing to paint
  // (and no entity scan to find fires that would not glow).
  // A passing ship's sail on the horizon (S6-T1 part B):
  // seeded schedule, drifting across the day, daylight only.
  if (dark < 0.6 && shipDay(state.seed, dayAtStep(state.step))) {
    const frac = (state.step % STEPS_PER_DAY) / STEPS_PER_DAY;
    const sx = vp.x + vp.width * (0.12 + 0.76 * frac);
    const sy = vp.y + 26 * scale;
    poly(x, [{ x: sx, y: sy - 13 * scale }, { x: sx + 7 * scale, y: sy },
      { x: sx, y: sy }], "rgba(245,242,232,.92)");
    poly(x, [{ x: sx, y: sy - 13 * scale }, { x: sx - 5 * scale, y: sy },
      { x: sx, y: sy }], "rgba(225,220,205,.85)");
    line(x, { x: sx - 6 * scale, y: sy + 1.4 * scale },
      { x: sx + 7 * scale, y: sy + 1.4 * scale }, "rgba(70,55,40,.9)", 1.6 * scale);
  }
  const particles = season === "winter" || season === "autumn" ||
    ["fog", "heat", "calm", "cold", "drizzle", "rain", "storm", "thunder"].includes(code);
  if (!particles && dark <= 0) return;
  const fires = dark > 0
    ? state.entities
        .filter((e) => e.kind === "campfire" && e.lit)
        .map((e) => {
          const p = toScreen(v, e.x, e.y);
          return { x: p.x, y: p.y - up(rows, Math.floor(e.x), Math.floor(e.y)) };
        })
    : [];
  const hero = state.actors[0];
  const torch = dark > 0 && hero && heroAt && hero.torchUntilStep > state.step
    ? (() => {
        const p = toScreen(v, heroAt.x, heroAt.y);
        return { x: p.x, y: p.y - up(rows, Math.floor(heroAt.x), Math.floor(heroAt.y)) - 8 * scale };
      })()
    : null;
  drawSky(x, vp, v.width, v.height, { code, season, dark, time, fires, torch, scale });
}

// Sea outside the island picture as one solid fill: the gradient's
// mid tone with the sky tint blended in, cached per tint bucket.
// (Gradient fill + tint fill over the strips was two large raster
// fills a frame; the baked scene keeps the real gradient.)
const seaStripCache = new Map<string, string>();
export function seaStripColor(tint: string | null): string {
  const key = tint ?? "";
  const hit = seaStripCache.get(key);
  if (hit) return hit;
  let r = 33, g = 86, b = 124; // #21567c, gradient mid
  const m = tint ? /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(tint) : null;
  if (m) {
    const a = Number(m[4]);
    r = Math.round(Number(m[1]) * a + r * (1 - a));
    g = Math.round(Number(m[2]) * a + g * (1 - a));
    b = Math.round(Number(m[3]) * a + b * (1 - a));
  }
  const out = `rgb(${r},${g},${b})`;
  if (seaStripCache.size > 64) seaStripCache.clear();
  seaStripCache.set(key, out);
  return out;
}
