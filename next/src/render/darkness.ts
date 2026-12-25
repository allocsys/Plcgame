// New play (RW-2c): night is dark and only light shows the ground.
// Painted over the finished frame from a half-size mask with a hole
// for each lit fire, hut and torch, plus a faint one round the hero.
import { FIRE_RANGE } from "../sim/context.ts";
import type { SimState } from "../sim/state.ts";
import { daylightAtStep, isNightAtStep } from "../rules/weather.ts";
import type { Camera, IsoView } from "./iso.ts";
import { toScreen } from "./iso.ts";
import { up } from "./paint.ts";
import type { MakeCanvas } from "./static-cache.ts";

export interface Light { x: number; y: number; r: number; strength: number } // tiles

export const darkAlpha = (step: number): number =>
  isNightAtStep(step) ? 0.96 : (1 - daylightAtStep(step)) * 0.4;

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

export class Darkness {
  private mask: HTMLCanvasElement | null = null;

  paint(
    x: CanvasRenderingContext2D, make: MakeCanvas, v: IsoView, rows: string[], cam: Camera,
    width: number, height: number, dpr: number, state: SimState,
    heroAt: { x: number; y: number } | null,
  ): void {
    const alpha = state.newPlay ? darkAlpha(state.step) : 0;
    if (alpha <= 0) return;
    const w = Math.max(1, Math.ceil(width / 2));
    const h = Math.max(1, Math.ceil(height / 2));
    this.mask ??= make(w, h);
    if (this.mask.width !== w || this.mask.height !== h) { this.mask.width = w; this.mask.height = h; }
    const m = this.mask.getContext("2d");
    if (!m) return;
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.globalCompositeOperation = "source-over";
    m.clearRect(0, 0, w, h);
    m.fillStyle = `rgba(2,4,12,${alpha})`;
    m.fillRect(0, 0, w, h);
    m.globalCompositeOperation = "destination-out";
    for (const light of lightsFor(state, heroAt)) {
      const p = toScreen(v, light.x, light.y);
      const lift = up(rows, Math.floor(light.x), Math.floor(light.y));
      // A ground circle of r tiles is a 2:1 ellipse on screen.
      const radius = (light.r * v.tw * Math.SQRT2 * cam.zoom) / 4;
      m.setTransform(1, 0, 0, 0.5, (p.x * cam.zoom + cam.tx) / 2, ((p.y - lift) * cam.zoom + cam.ty) / 2);
      const glow = m.createRadialGradient(0, 0, 0, 0, 0, radius * 1.6);
      glow.addColorStop(0, `rgba(0,0,0,${light.strength})`);
      glow.addColorStop(0.625, `rgba(0,0,0,${light.strength})`);
      glow.addColorStop(1, "rgba(0,0,0,0)");
      m.fillStyle = glow;
      m.fillRect(-radius * 1.6, -radius * 1.6, radius * 3.2, radius * 3.2);
    }
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.drawImage(this.mask, 0, 0, w * 2, h * 2);
  }
}
