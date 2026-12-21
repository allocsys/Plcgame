// The death of the hunted (WORLD-1). A hunt that lands takes one animal of
// the local population: the sim bolts the rest (or hides the herd as gone),
// so on its own nothing on screen ever dies. This notes the kill from the
// step's events, remembers where the animal stood the frame before, and
// draws it toppling onto its side and fading. Render-side only: nothing
// here is saved or hashed, so replays and saves are untouched.
import { animalAct } from "../rules/animals.ts";
import { isAnimal } from "../sim/animals.ts";
import type { SimEvent } from "../sim/events.ts";
import type { SimState } from "../sim/state.ts";
import { drawAnimal } from "./animals.ts";
import type { DynamicItem } from "./dynamic-items.ts";
import type { IsoView } from "./iso.ts";
import { toScreen } from "./iso.ts";
import type { Ctx } from "./paint.ts";
import { up } from "./paint.ts";
import type { ViewportRect } from "./terrain.ts";

export const DEATH_S = 2.4;
const TOPPLE_SHARE = 0.16; // part of it spent going over
const FADE_FROM = 0.65;
const LAY_ANGLE = 1.4; // rad, on its side

export interface Corpse {
  species: string;
  x: number;
  y: number;
  start: number;
  dir: 1 | -1;
}

// Hunts that landed in one step's events: completed, and not also failed.
export function killedTargets(events: readonly SimEvent[]): number[] {
  const out: number[] = [];
  for (const e of events) {
    if (e.type !== "actionCompleted" || e.action !== "hunt" || e.target === null) continue;
    const failed = events.some((f) => f.type === "actionFailed" && f.actor === e.actor && f.action === "hunt");
    if (!failed) out.push(e.target);
  }
  return out;
}

// Quick topple, then it lies still.
export function deathAngle(age: number, dir: number): number {
  const p = Math.max(0, Math.min(1, age / TOPPLE_SHARE));
  return dir * (1 - (1 - p) * (1 - p)) * LAY_ANGLE;
}

export function deathAlpha(age: number): number {
  return age <= FADE_FROM ? 1 : Math.max(0, 1 - (age - FADE_FROM) / (1 - FADE_FROM));
}

export class Corpses {
  list: Corpse[] = [];
  // Where each huntable animal stood at the last frame (a take moves it).
  private seen = new Map<number, { x: number; y: number; species: string }>();
  private fresh: { species: string; x: number; y: number; id: number }[] = [];

  private map: string[] | null = null;

  // Call with each step's events.
  note(events: readonly SimEvent[]): void {
    for (const id of killedTargets(events)) {
      const at = this.seen.get(id);
      if (at) this.fresh.push({ ...at, id });
    }
  }

  // Once a frame, before the items are used: stamp new kills with the
  // frame time, drop the finished, remember where the animals stand.
  update(state: SimState, now: number): void {
    if (this.map && this.map !== state.world.tiles) { // the other map's animals
      this.list = [];
      this.fresh.length = 0;
      this.seen.clear();
    }
    this.map = state.world.tiles;
    for (const k of this.fresh) {
      this.list.push({ species: k.species, x: k.x, y: k.y, start: now, dir: k.id % 2 ? 1 : -1 });
    }
    this.fresh.length = 0;
    if (this.list.length) this.list = this.list.filter((c) => now - c.start >= 0 && now - c.start < DEATH_S);
    for (const entity of state.entities) {
      if (!isAnimal(entity) || entity.animalMode === "gone") continue;
      const species = entity.species as string;
      if (animalAct(species) !== "hunt") continue;
      this.seen.set(entity.id, { x: entity.x, y: entity.y, species });
    }
  }

  // The frame's dynamic items with the dying animals merged in, painter order.
  addTo(
    items: DynamicItem[], state: SimState, x: Ctx, v: IsoView, rows: string[], now: number,
    vp: ViewportRect, s: number,
  ): void {
    this.update(state, now);
    if (!this.list.length) return;
    const before = items.length;
    for (const c of this.list) {
      const age = (now - c.start) / DEATH_S;
      const p = toScreen(v, c.x, c.y);
      const py = p.y - up(rows, Math.floor(c.x), Math.floor(c.y));
      if (p.x + 30 * s < vp.x || p.x - 30 * s > vp.x + vp.width ||
          py + 10 * s < vp.y || py - 26 * s > vp.y + vp.height) continue;
      items.push({
        band: Math.floor(c.x) + Math.floor(c.y),
        rect: { x: p.x - 20 * s, y: py - 20 * s, width: 40 * s, height: 28 * s },
        draw: () => {
          x.save();
          x.globalAlpha = deathAlpha(age);
          x.translate(p.x, py);
          x.rotate(deathAngle(age, c.dir));
          x.translate(-p.x, -py);
          drawAnimal(x, { x: p.x, y: py }, s, c.species, c.start);
          x.restore();
        },
      });
    }
    if (items.length !== before) items.sort((a, b) => a.band - b.band);
  }
}
