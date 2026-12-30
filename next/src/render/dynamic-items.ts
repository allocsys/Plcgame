// Dynamic items in painter order (marker, animals, campfires,
// ground items, hero): each carries the world-px rect it can paint
// into, for the front-band occlusion repaint and sprite tint.
// Culled to the viewport; static terrain entities draw nothing here.

import { FIRE_BURN_STEPS } from "../rules/fire.ts";
import type { SimState } from "../sim/state.ts";
import { colonyBegun } from "../sim/state.ts";
import { householdHas } from "../sim/village-tools.ts";
import { drawAnimal } from "./animals.ts";
import { drawDog, drawPredator, drawTrap } from "./creatures.ts";
import { garmentDef } from "../rules/gear.ts";
import type { Held } from "./action-poses.ts";
import { heldOf, poseFor } from "./action-poses.ts";
import { STEPS_PER_OLD_TICK } from "../rules/time-scale.ts";
import { drawCampfire, drawGroundItem, drawProgressRing } from "./entities.ts";
import { BUILDING_DRAW_KINDS, drawBuilding } from "./buildings.ts";
import { drawHouse, homeScenery } from "./houses.ts";
import { drawHero, drawNameTag, drawPartyDot, drawRing, drawTargetMarker } from "./figure.ts";
import {
  ROOF_FADE_ALPHA, behindBuilding, drawLaggingShadow, drawNoiseRings,
  drawPossession, drawThoughtBubble, noiseSources, thoughtFor,
} from "./e3-fx.ts";
import type { ActorSnapshot } from "./interpolate.ts";
import { interpolateActor } from "./interpolate.ts";
import type { IsoView } from "./iso.ts";
import { toScreen } from "./iso.ts";
import type { Ctx } from "./paint.ts";
import { up } from "./paint.ts";
import type { ViewportRect } from "./terrain.ts";

const COMPANION_COLORS = ["#3f7fbf", "#7fbf3f", "#bf7f3f", "#9a5fc0"];
const BUILDING_KIND_SET = new Set(BUILDING_DRAW_KINDS);

export interface DynamicItem {
  band: number;
  // Buildings/sites skip the occlusion repaint: their big rects
  // made front-band blits blow the camp perf frame budget, and a
  // roof over a front tree reads fine. Figures still occlude.
  occlude?: boolean;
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
  prev: Record<number, ActorSnapshot> = {},
  alpha = 1,
  backingZoom = 1,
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
  // E-3 noise rings under everyone: loud work visibly pushes sound.
  for (const src of noiseSources(state)) {
    const p = toScreen(v, src.x, src.y);
    const py = p.y - up(rows, Math.floor(src.x), Math.floor(src.y));
    if (p.x + 44 * s < vp.x || p.x - 44 * s > vp.x + vp.width ||
        py + 24 * s < vp.y || py - 24 * s > vp.y + vp.height) continue;
    const noise = src.noise;
    items.push({
      band: Math.floor(src.x) + Math.floor(src.y) - 1, occlude: false,
      rect: { x: p.x - 44 * s, y: py - 24 * s, width: 88 * s, height: 48 * s },
      draw: () => drawNoiseRings(x, { x: p.x, y: py }, s, noise, t),
    });
  }
  // Home village houses and chapel (scenery). One fades while someone is behind
  // it; a building the player put on the plot takes its place.
  for (const plot of homeScenery(state)) {
    const taken = state.entities.some((e) => BUILDING_KIND_SET.has(e.kind) && e.kind !== "site" &&
      e.x >= plot.x && e.x < plot.x + plot.w && e.y >= plot.y && e.y < plot.y + plot.h);
    if (taken) continue;
    const mx = plot.x + plot.w / 2;
    const my = plot.y + plot.h / 2;
    const p = toScreen(v, mx, my);
    const py = p.y - up(rows, Math.floor(mx), Math.floor(my));
    if (p.x + 48 * s < vp.x || p.x - 40 * s > vp.x + vp.width ||
        py + 18 * s < vp.y || py - 58 * s > vp.y + vp.height) continue;
    const band = plot.x + plot.y + plot.w - 1 + plot.h - 1;
    const behind = state.actors.some((a) => {
      if (a.dead || Math.floor(a.x) + Math.floor(a.y) >= band) return false;
      const at = toScreen(v, a.x, a.y);
      return Math.abs(at.x - p.x) < 26 * s && at.y > py - 40 * s && at.y < py + 8 * s;
    });
    items.push({
      band,
      occlude: false,
      rect: { x: p.x - 34 * s, y: py - 56 * s, width: 76 * s, height: 72 * s },
      draw: () => {
        if (behind) x.globalAlpha = 0.4;
        drawHouse(x, { x: p.x, y: py }, s, backingZoom, state.parasite.era.index, plot);
        if (behind) x.globalAlpha = 1;
      },
    });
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
      const winding = entity.animalMode === "windup";
      items.push({
        band: Math.floor(entity.x) + Math.floor(entity.y),
        rect: { x: p.x - 13 * s, y: py - 15 * s, width: 26 * s, height: 20 * s },
        draw: () => drawAnimal(x, { x: p.x, y: py }, s, species, t, winding),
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
      const winding = entity.animalMode === "windup";
      const chasing = entity.animalMode === "chase" || winding;
      const satShare = Math.min(1, (state.step - entity.setStep) / (24 * STEPS_PER_OLD_TICK));
      items.push({
        band: Math.floor(entity.x) + Math.floor(entity.y),
        rect: { x: p.x - 15 * s, y: py - 16 * s, width: 30 * s, height: 24 * s },
        draw: () => kind === "trap"
          ? drawTrap(x, { x: p.x, y: py }, s, t, species, satShare)
          : kind === "dog"
            ? drawDog(x, { x: p.x, y: py }, s, t, heading)
            : drawPredator(x, { x: p.x, y: py }, s, t, heading, chasing, winding),
      });
      continue;
    }
    if (entity.kind === "site" && !entity.seen) continue; // unfound: map gives nothing away
    if (BUILDING_KIND_SET.has(entity.kind)) {
      const p = toScreen(v, entity.x, entity.y);
      const py = p.y - up(rows, Math.floor(entity.x), Math.floor(entity.y));
      if (p.x + 40 * s < vp.x || p.x - 32 * s > vp.x + vp.width ||
          py + 14 * s < vp.y || py - 38 * s > vp.y + vp.height) continue;
      const kind = entity.kind;
      const look = {
        hut: entity.hut, cap: entity.cap, ins: entity.ins,
        level: entity.level, planted: entity.plantedStep >= 0,
        ripe: entity.plantedStep >= 0 && state.step >= entity.doneStep,
        grain: entity.item === "grain",
        looted: entity.looted,
        species: entity.kind === "lookout" && householdHas(state, "spyglass") ? "glass" : entity.species,
        drying: entity.kind === "rack" ? entity.drying.length : 0,
        dryingReady: entity.kind === "rack" &&
          entity.drying.some((b) => state.step >= b.doneStep),
        hull: entity.hull, size: entity.size,
        roofed: entity.species === "well" && state.parasite.era.index >= 1,
      };
      const band = Math.floor(entity.x) + Math.floor(entity.y);
      const faded = behindBuilding(state.actors, band, { x: p.x, y: py }, s,
        (a) => { const q = toScreen(v, a.x, a.y);
          return { x: q.x, y: q.y - up(rows, Math.floor(a.x), Math.floor(a.y)) }; });
      items.push({
        band, occlude: false,
        rect: { x: p.x - 26 * s, y: py - 36 * s, width: 56 * s, height: 50 * s },
        draw: () => { // E-3 roof fade: see who stands behind it
          if (faded) x.globalAlpha = ROOF_FADE_ALPHA;
          drawBuilding(x, { x: p.x, y: py }, s, t, kind, look, backingZoom);
          if (faded) x.globalAlpha = 1;
        },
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
  // Companions (Slice 4): distinct shirt colours, name tag, and
  // the same progress ring as the hero while they work. A waiting
  // newcomer stands by in grey-blue until invited or gone.
  const drawPerson = (
    at: { x: number; y: number; facing: number; moving: boolean },
    name: string, color: string, cap: string | null,
    progress: number | null, asleep: boolean, tag = false, actionId?: string, held?: Held,
    actor?: import("../sim/state.ts").ActorState,
  ): void => {
    const p = toScreen(v, at.x, at.y);
    const py = p.y - up(rows, Math.floor(at.x), Math.floor(at.y));
    if (p.x + 26 * s < vp.x || p.x - 26 * s > vp.x + vp.width ||
        py + 10 * s < vp.y || py - 40 * s > vp.y + vp.height) return;
    items.push({
      band: Math.floor(at.x) + Math.floor(at.y),
      rect: { x: p.x - 24 * s, y: py - 42 * s, width: 48 * s, height: 52 * s },
      draw: () => {
        drawHero(x, { x: p.x, y: py }, s, t, poseFor(at.moving, actionId, held), at.facing,
          { body: color, cap });
        if (tag) drawNameTag(x, { x: p.x, y: py }, s, asleep ? `${name} zzz` : name, color);
        else if (progress === null) drawPartyDot(x, { x: p.x, y: py }, s, color);
        if (progress !== null) drawProgressRing(x, { x: p.x, y: py }, s, progress, actionId);
        if (actor) {
          drawThoughtBubble(x, { x: p.x, y: py }, s, t, thoughtFor(actor), progress !== null);
        }
        if (actor && colonyBegun(state) && actor.id === state.colony.hostId) {
          drawPossession(x, { x: p.x, y: py }, s, t);
        }
      },
    });
  };
  state.actors.slice(1).forEach((actor, index) => {
    if (actor.dead) return;
    const at = interpolateActor(prev[actor.id], actor, alpha);
    const worn = actor.worn.body !== "shirt" ? garmentDef(actor.worn.body)?.color : undefined;
    drawPerson(at, actor.name, worn ?? COMPANION_COLORS[index % COMPANION_COLORS.length] as string,
      garmentDef(actor.worn.head)?.color ?? null,
      actor.action && actor.action.totalSteps > 0
        ? actor.action.progressSteps / actor.action.totalSteps : null,
      actor.asleep, false, actor.action?.actionId, heldOf(actor), actor);
  });
  if (state.newcomer) {
    const n = state.newcomer;
    drawPerson({ x: n.x, y: n.y, facing: 0, moving: false }, `${n.name}?`, "#6a7a8a", null, null, false, true);
  }
  if (hero && heroAt) {
    const ti = Math.floor(heroAt.x);
    const tj = Math.floor(heroAt.y);
    const p = toScreen(v, heroAt.x, heroAt.y);
    const py = p.y - up(rows, ti, tj);
    const action = hero.action;
    const heroThought = thoughtFor(hero);
    items.push({
      band: ti + tj,
      // Sprite plus the tile ring under it (figure.ts proportions),
      // taller/wider while the progress ring and thought bubble ride
      // over his head (people-anim overhead layout).
      rect: {
        x: p.x - (action || heroThought ? 24 : 18) * s,
        y: py - (action || heroThought ? 42 : 20) * s,
        width: (action || heroThought ? 48 : 36) * s,
        height: (action || heroThought ? 52 : 30) * s,
      },
      draw: () => {
        const prevAt = prev[hero.id];
        const lag = prevAt ? toScreen(v, prevAt.x, prevAt.y) : p;
        drawLaggingShadow(x, { x: p.x, y: py },
          { x: lag.x, y: lag.y - up(rows, Math.floor(prevAt?.x ?? heroAt.x), Math.floor(prevAt?.y ?? heroAt.y)) }, s, t);
        drawRing(x, v, rows, ti, tj, "#e8b04a", t);
        drawPossession(x, { x: p.x, y: py }, s, t);
        drawHero(x, { x: p.x, y: py }, s, t, poseFor(heroAt.moving, action?.actionId, heldOf(hero)), heroAt.facing, {
          body: garmentDef(hero.worn.body)?.color ?? "#d9573f",
          cap: garmentDef(hero.worn.head)?.color ?? null,
        });
        if (action && action.totalSteps > 0) {
          drawProgressRing(x, { x: p.x, y: py }, s, action.progressSteps / action.totalSteps, action.actionId);
        }
        drawThoughtBubble(x, { x: p.x, y: py }, s, t, heroThought,
          !!(action && action.totalSteps > 0));
      },
    });
  }
  items.sort((a, b) => a.band - b.band);
  return items;
}
