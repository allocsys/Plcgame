// Dynamic items in painter order (marker, animals, campfires,
// ground items, hero): each carries the world-px rect it can paint
// into, for the front-band occlusion repaint and sprite tint.
// Culled to the viewport; static terrain entities draw nothing here.

import { FIRE_BURN_STEPS } from "../rules/fire.ts";
import type { SimState } from "../sim/state.ts";
import { drawAnimal } from "./animals.ts";
import { drawDog, drawPredator, drawTrap } from "./creatures.ts";
import { garmentDef } from "../rules/gear.ts";
import { STEPS_PER_OLD_TICK } from "../rules/time-scale.ts";
import { drawCampfire, drawGroundItem, drawProgressRing } from "./entities.ts";
import { drawHero, drawRing, drawTargetMarker } from "./figure.ts";
import type { IsoView } from "./iso.ts";
import { toScreen } from "./iso.ts";
import type { Ctx } from "./paint.ts";
import { up } from "./paint.ts";
import type { ViewportRect } from "./terrain.ts";

export interface DynamicItem {
  band: number;
  rect: { x: number; y: number; width: number; height: number };
  draw: () => void;
}

export function buildDynamicItems(
  x: Ctx,
  v: IsoView,
  rows: string[],
  state: SimState,
  heroAt: { x: number; y: number; facing: number; moving: boolean } | null,
  vp: ViewportRect,
  s: number,
  t: number,
): DynamicItem[] {
  const hero = state.actors[0];
  // Dynamic items in painter order. Each carries the world-px rect it can
  // paint into, for the front-band occlusion repaint below.
  const items: DynamicItem[] = [];
  if (hero?.order?.kind === "moveTo" || hero?.order?.kind === "interact") {
    const order = hero.order;
    const target =
      order.kind === "moveTo"
        ? { x: order.x, y: order.y }
        : state.entities.find((e) => e.id === order.target);
    if (target) {
      const band = Math.floor(target.x) + Math.floor(target.y);
      const p = toScreen(v, target.x, target.y);
      const py = p.y - up(rows, Math.floor(target.x), Math.floor(target.y));
      items.push({
        band,
        rect: { x: p.x - 8 * s, y: py - 5 * s, width: 16 * s, height: 10 * s },
        draw: () => drawTargetMarker(x, { x: p.x, y: py }, s, t),
      });
    }
  }
  // Campfires and ground items: the dynamic entities. Culled to the
  // viewport; everything else an entity can be is already painted
  // by the static terrain layer.
  for (const entity of state.entities) {
    if (entity.kind === "animal") {
      if (!entity.species || entity.animalMode === "gone") continue;
      const p = toScreen(v, entity.x, entity.y);
      const py = p.y - up(rows, Math.floor(entity.x), Math.floor(entity.y));
      if (p.x + 24 * s < vp.x || p.x - 24 * s > vp.x + vp.width ||
          py + 8 * s < vp.y || py - 24 * s > vp.y + vp.height) continue;
      const species = entity.species;
      items.push({
        band: Math.floor(entity.x) + Math.floor(entity.y),
        rect: { x: p.x - 13 * s, y: py - 15 * s, width: 26 * s, height: 20 * s },
        draw: () => drawAnimal(x, { x: p.x, y: py }, s, species, t),
      });
      continue;
    }
    if (entity.kind === "trap" || entity.kind === "dog" || entity.kind === "predator") {
      const p = toScreen(v, entity.x, entity.y);
      const py = p.y - up(rows, Math.floor(entity.x), Math.floor(entity.y));
      if (p.x + 26 * s < vp.x || p.x - 26 * s > vp.x + vp.width ||
          py + 8 * s < vp.y || py - 26 * s > vp.y + vp.height) continue;
      const kind = entity.kind;
      const species = entity.species ?? "snare";
      const heading = entity.heading;
      const chasing = entity.animalMode === "chase";
      const satShare = Math.min(1, (state.step - entity.setStep) / (24 * STEPS_PER_OLD_TICK));
      items.push({
        band: Math.floor(entity.x) + Math.floor(entity.y),
        rect: { x: p.x - 15 * s, y: py - 16 * s, width: 30 * s, height: 24 * s },
        draw: () => kind === "trap"
          ? drawTrap(x, { x: p.x, y: py }, s, t, species, satShare)
          : kind === "dog"
            ? drawDog(x, { x: p.x, y: py }, s, t, heading)
            : drawPredator(x, { x: p.x, y: py }, s, t, heading, chasing),
      });
      continue;
    }
    if (entity.kind !== "campfire" && entity.kind !== "item") continue;
    const p = toScreen(v, entity.x, entity.y);
    const py = p.y - up(rows, Math.floor(entity.x), Math.floor(entity.y));
    if (p.x + 24 * s < vp.x || p.x - 24 * s > vp.x + vp.width ||
        py + 8 * s < vp.y || py - 24 * s > vp.y + vp.height) continue;
    const lit = entity.lit;
    const fuelShare = entity.fuelSteps / FIRE_BURN_STEPS;
    items.push({
      band: Math.floor(entity.x) + Math.floor(entity.y),
      rect: { x: p.x - 18 * s, y: py - 18 * s, width: 36 * s, height: 26 * s },
      draw: () =>
        entity.kind === "campfire"
          ? drawCampfire(x, { x: p.x, y: py }, s, t, lit, fuelShare)
          : drawGroundItem(x, { x: p.x, y: py }, s, t),
    });
  }
  if (hero && heroAt) {
    const ti = Math.floor(heroAt.x);
    const tj = Math.floor(heroAt.y);
    const p = toScreen(v, heroAt.x, heroAt.y);
    const py = p.y - up(rows, ti, tj);
    const action = hero.action;
    items.push({
      band: ti + tj,
      // Sprite plus the tile ring under it (figure.ts proportions),
      // taller while the progress ring rides over his head.
      rect: { x: p.x - 18 * s, y: py - (action ? 32 : 20) * s, width: 36 * s, height: (action ? 42 : 30) * s },
      draw: () => {
        drawRing(x, v, rows, ti, tj, "#e8b04a", t);
        drawHero(x, { x: p.x, y: py }, s, t, heroAt.moving ? "walk" : "idle", heroAt.facing, {
          body: garmentDef(hero.worn.body)?.color ?? "#d9573f",
          cap: garmentDef(hero.worn.head)?.color ?? null,
        });
        if (action && action.totalSteps > 0) {
          drawProgressRing(x, { x: p.x, y: py }, s, action.progressSteps / action.totalSteps);
        }
      },
    });
  }  items.sort((a, b) => a.band - b.band);
  return items;
}
