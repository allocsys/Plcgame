// New play (RW-2c): night is dark and only light shows the ground.
// Painted over the finished frame from a quarter-size mask, hole
// for each lit fire, hut and torch, plus a faint one round the hero.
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
      this.shade(x, make, v, rows, cam, width, height, dpr, state, heroAt, alpha);
      this.pools(x, v, rows, cam, dpr, state, heroAt, t, alpha);
    }
    if (sight) markMoving(x, v, rows, cam, dpr, state);
  }

  // E-3 light pools: warm ground glow round each light, flickering
  // gently, drawn over the shade so lit ground reads warm, not grey.
  private pools(
    x: CanvasRenderingContext2D, v: IsoView, rows: string[], cam: Camera,
    dpr: number, state: SimState, heroAt: { x: number; y: number } | null,
    t: number, alpha: number,
  ): void {
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const light of lightsFor(state, heroAt)) {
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
    heroAt: { x: number; y: number } | null, alpha: number,
  ): void {
    // Quarter-size mask: the shade is a soft alpha gradient, so
    // the upscale is invisible, and the mask passes cost a
    // quarter of the half-size mask's (C-7: scenarios now paint
    // darkness like the real game, night fullres gate).
    const S = 4;
    const w = Math.max(1, Math.ceil(width / S));
    const h = Math.max(1, Math.ceil(height / S));
    this.mask ??= make(w, h);
    if (this.mask.width !== w || this.mask.height !== h) { this.mask.width = w; this.mask.height = h; }
    const m = this.mask.getContext("2d");
    if (!m) return;
    m.setTransform(1, 0, 0, 1, 0, 0);
    // "copy" replaces the old mask outright: no clear pass.
    m.globalCompositeOperation = "copy";
    // A daimon's lie: the dark looks warm.
    m.fillStyle = screenDistortion(state) === "warm" ? `rgba(58,26,6,${alpha * 0.8})` : `rgba(2,4,12,${alpha})`;
    m.fillRect(0, 0, w, h);
    m.globalCompositeOperation = "destination-out";
    for (const light of lightsFor(state, heroAt)) {
      const p = toScreen(v, light.x, light.y);
      const lift = up(rows, Math.floor(light.x), Math.floor(light.y));
      // A ground circle of r tiles is a 2:1 ellipse on screen.
      const radius = (light.r * v.tw * Math.SQRT2 * cam.zoom) / (2 * S);
      m.setTransform(1, 0, 0, 0.5, (p.x * cam.zoom + cam.tx) / S, ((p.y - lift) * cam.zoom + cam.ty) / S);
      const glow = m.createRadialGradient(0, 0, 0, 0, 0, radius * 1.6);
      glow.addColorStop(0, `rgba(0,0,0,${light.strength})`);
      glow.addColorStop(0.625, `rgba(0,0,0,${light.strength})`);
      glow.addColorStop(1, "rgba(0,0,0,0)");
      m.fillStyle = glow;
      m.fillRect(-radius * 1.6, -radius * 1.6, radius * 3.2, radius * 3.2);
    }
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.drawImage(this.mask, 0, 0, w * S, h * S);
  }
}
