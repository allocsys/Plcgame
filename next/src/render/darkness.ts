// New play (RW-2c): night is dark and only light shows the ground.
// Painted over the finished frame from an eighth-size mask, hole
// for each lit fire, hut and torch, plus a faint one round the hero.
// Only the holes need the mask: the rest of the shade is one uniform
// colour, filled solid, and the mask is blitted cropped to each hole
// (night adaptive gate: a full-screen scaled alpha blit every frame
// kept p95 over the 16.7 ms adaptive budget even as the ratio fell).
import { FIRE_RANGE } from "../sim/context.ts";
import type { SimState } from "../sim/state.ts";
import { screenDistortion } from "./comfort.ts";
import { boosted } from "../sim/daimon-state.ts";
import { daylightAtStep, isNightAtStep } from "../rules/weather.ts";
import type { Camera, IsoView } from "./iso.ts";
import { toScreen } from "./iso.ts";
import { up } from "./paint.ts";
import type { MakeCanvas } from "./static-cache.ts";

export interface Light { x: number; y: number; r: number; strength: number } // tiles
export interface Rect { x: number; y: number; w: number; h: number } // css px

// Merge overlapping rects into disjoint union rects, so no pixel is
// shade-blitted twice (a double blit would darken the overlap).
export function mergeRects(rects: Rect[]): Rect[] {
  const out: Rect[] = [];
  for (const r of rects) {
    let cur = { ...r };
    for (let i = out.length - 1; i >= 0; i--) {
      const o = out[i]!;
      if (cur.x < o.x + o.w && o.x < cur.x + cur.w && cur.y < o.y + o.h && o.y < cur.y + cur.h) {
        const x = Math.min(cur.x, o.x), y = Math.min(cur.y, o.y);
        cur = { x, y, w: Math.max(cur.x + cur.w, o.x + o.w) - x, h: Math.max(cur.y + cur.h, o.y + o.h) - y };
        out.splice(i, 1);
      }
    }
    out.push(cur);
  }
  return out;
}

// The screen minus the (disjoint) hole rects, as horizontal strips:
// together with the holes these partition the screen exactly.
export function uniformStrips(holes: Rect[], width: number, height: number): Rect[] {
  const ys = [...new Set([0, height, ...holes.flatMap((r) => [r.y, r.y + r.h])])].sort((a, b) => a - b);
  const strips: Rect[] = [];
  for (let i = 0; i + 1 < ys.length; i++) {
    const y = ys[i]!, h = ys[i + 1]! - y;
    if (h <= 0) continue;
    const spans = holes.filter((r) => r.y <= y && y < r.y + r.h)
      .map((r) => [r.x, r.x + r.w] as const).sort((a, b) => a[0] - b[0]);
    let x = 0;
    for (const [a, b] of spans) {
      if (a > x) strips.push({ x, y, w: a - x, h });
      x = Math.max(x, b);
    }
    if (x < width) strips.push({ x, y, w: width - x, h });
  }
  return strips;
}

// E-3 brightness floor: night stays readable at phone size;
// light pools (below) carry the contrast instead of near-black.
export const NIGHT_ALPHA = 0.82;
export const darkAlpha = (step: number): number =>
  isNightAtStep(step) ? NIGHT_ALPHA : (1 - daylightAtStep(step)) * 0.4;

export function lightsFor(state: SimState, heroAt: { x: number; y: number } | null): Light[] {
  const lights: Light[] = [];
  for (const e of state.entities) {
    if (e.kind === "campfire" && e.lit) lights.push({ x: e.x, y: e.y, r: FIRE_RANGE, strength: 1 });
    else if (e.kind === "shelter" && e.hut) lights.push({ x: e.x, y: e.y, r: 2, strength: 1 });
  }
  const hero = state.actors[0];
  if (hero && heroAt) {
    const torch = hero.torchUntilStep > state.step;
    lights.push({ x: heroAt.x, y: heroAt.y, r: torch ? 3 : 1, strength: torch ? 1 : 0.45 });
  }
  return lights;
}

function markMoving(
  x: CanvasRenderingContext2D, v: IsoView, rows: string[], cam: Camera, dpr: number, state: SimState,
): void {
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.lineWidth = 2;
  const at = (i: number, j: number) => {
    const p = toScreen(v, i, j);
    const lift = up(rows, Math.floor(i), Math.floor(j));
    return { x: p.x * cam.zoom + cam.tx, y: (p.y - lift) * cam.zoom + cam.ty };
  };
  // The way home: a dotted line to the well.
  const hero = state.actors[0]!;
  const well = state.entities.find((e) => e.kind === "site" && e.species === "well");
  if (well) {
    const from = at(hero.x, hero.y);
    const to = at(well.x, well.y);
    x.strokeStyle = "#e6dbff";
    x.lineWidth = 4;
    x.lineCap = "round";
    x.setLineDash([2, 12]);
    x.beginPath();
    x.moveTo(from.x, from.y);
    x.lineTo(to.x, to.y);
    x.stroke();
    x.setLineDash([]);
    x.lineCap = "butt";
    x.lineWidth = 2;
  }
  for (const e of state.entities) {
    if (e.kind !== "animal" && e.kind !== "predator") continue;
    const p = at(e.x, e.y);
    x.strokeStyle = e.kind === "predator" ? "#ff6a5c" : "#b79cff";
    x.beginPath();
    x.ellipse(p.x, p.y, 14 * cam.zoom, 7 * cam.zoom, 0, 0, Math.PI * 2);
    x.stroke();
  }
}

export class Darkness {
  private mask: HTMLCanvasElement | null = null;

  paint(
    x: CanvasRenderingContext2D, make: MakeCanvas, v: IsoView, rows: string[], cam: Camera,
    width: number, height: number, dpr: number, state: SimState,
    heroAt: { x: number; y: number } | null, t = 0,
  ): void {
    // The daimon's Sight thins the dark and marks what moves.
    const hero = state.actors[0];
    const sight = !!hero && boosted(state, hero, "sight");
    const alpha = darkAlpha(state.step) * (sight ? 0.35 : 1);
    if (alpha > 0) {
      const lights = lightsFor(state, heroAt);
      this.shade(x, make, v, rows, cam, width, height, dpr, state, lights, alpha);
      this.pools(x, v, rows, cam, dpr, lights, t, alpha);
    }
    if (sight) markMoving(x, v, rows, cam, dpr, state);
  }

  // E-3 light pools: warm ground glow round each light, flickering
  // gently, drawn over the shade so lit ground reads warm, not grey.
  private pools(
    x: CanvasRenderingContext2D, v: IsoView, rows: string[], cam: Camera,
    dpr: number, lights: Light[], t: number, alpha: number,
  ): void {
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const light of lights) {
      const p = toScreen(v, light.x, light.y);
      const lift = up(rows, Math.floor(light.x), Math.floor(light.y));
      const cx = p.x * cam.zoom + cam.tx;
      const cy = (p.y - lift) * cam.zoom + cam.ty;
      const r = (light.r * v.tw * Math.SQRT2 * cam.zoom) / 4 *
        (1 + Math.sin(t * 6 + light.x * 3) * 0.04);
      x.save();
      x.translate(cx, cy);
      x.scale(1, 0.5);
      const glow = x.createRadialGradient(0, 0, 0, 0, 0, r);
      glow.addColorStop(0, `rgba(255,176,84,${0.34 * alpha * light.strength})`);
      glow.addColorStop(0.7, `rgba(255,140,60,${0.16 * alpha * light.strength})`);
      glow.addColorStop(1, "rgba(255,140,60,0)");
      x.fillStyle = glow;
      x.fillRect(-r, -r, r * 2, r * 2);
      x.restore();
    }
  }

  private shade(
    x: CanvasRenderingContext2D, make: MakeCanvas, v: IsoView, rows: string[], cam: Camera,
    width: number, height: number, dpr: number, state: SimState,
    lights: Light[], alpha: number,
  ): void {
    // A daimon's lie: the dark looks warm.
    const colour = screenDistortion(state) === "warm" ? `rgba(58,26,6,${alpha * 0.8})` : `rgba(2,4,12,${alpha})`;
    // Hole rects (css px): a ground circle of r tiles is a 2:1
    // ellipse on screen, gradient reaching 1.6x the radius.
    const placed = lights.map((light) => {
      const p = toScreen(v, light.x, light.y);
      const lift = up(rows, Math.floor(light.x), Math.floor(light.y));
      return { light, cx: p.x * cam.zoom + cam.tx, cy: (p.y - lift) * cam.zoom + cam.ty,
        reach: (light.r * v.tw * Math.SQRT2 * cam.zoom * 1.6) / 2 };
    });
    const holes = mergeRects(placed.map(({ cx, cy, reach }) => {
      const x0 = Math.max(0, cx - reach), y0 = Math.max(0, cy - reach / 2);
      return { x: x0, y: y0, w: Math.min(width, cx + reach) - x0, h: Math.min(height, cy + reach / 2) - y0 };
    }).filter((r) => r.w > 0 && r.h > 0));
    // Uniform shade everywhere the holes are not: a solid fill,
    // no scaled-image sampling over the whole screen.
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.fillStyle = colour;
    for (const s of uniformStrips(holes, width, height)) x.fillRect(s.x, s.y, s.w, s.h);
    if (!holes.length) return;
    // Eighth-size mask, blitted cropped to the holes only: the
    // shade is a soft alpha gradient, so the upscale is invisible
    // (C-7 night gates: quarter mask passed fullres, not adaptive).
    const S = 8;
    const w = Math.max(1, Math.ceil(width / S));
    const h = Math.max(1, Math.ceil(height / S));
    this.mask ??= make(w, h);
    if (this.mask.width !== w || this.mask.height !== h) { this.mask.width = w; this.mask.height = h; }
    const m = this.mask.getContext("2d");
    if (!m) return;
    m.setTransform(1, 0, 0, 1, 0, 0);
    // "copy" replaces the old mask outright: no clear pass.
    m.globalCompositeOperation = "copy";
    m.fillStyle = colour;
    m.fillRect(0, 0, w, h);
    m.globalCompositeOperation = "destination-out";
    for (const { light, cx, cy, reach } of placed) {
      m.setTransform(1, 0, 0, 0.5, cx / S, cy / S);
      const glow = m.createRadialGradient(0, 0, 0, 0, 0, reach / S);
      glow.addColorStop(0, `rgba(0,0,0,${light.strength})`);
      glow.addColorStop(0.625, `rgba(0,0,0,${light.strength})`);
      glow.addColorStop(1, "rgba(0,0,0,0)");
      m.fillStyle = glow;
      m.fillRect(-reach / S, -reach / S, (reach * 2) / S, (reach * 2) / S);
    }
    // Mask edge pixels are the uniform colour (gradient spent), so
    // cropped blits seam invisibly against the solid fill.
    for (const r of holes) {
      x.drawImage(this.mask, r.x / S, r.y / S, r.w / S, r.h / S, r.x, r.y, r.w, r.h);
    }
  }
}
