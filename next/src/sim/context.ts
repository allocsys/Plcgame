// Shared situation queries for action validation, effects, interact
// and needs: what tile an actor stands on, which entity a gathering
// act draws its stock from, whether a lit fire is near, and what
// water can be drunk here. Ported from the old atKind/waterAt/
// fireNear (engine/world/targets.js, engine/items/water.js,
// engine/world/camp.js), continuous positions instead of tiles: near
// means within reach of the thing, not on an adjacent tile.

import { skillLevelFromXp } from "../rules/actions.ts";
import type { SkillName } from "../rules/actions.ts";
import { POLLUTION } from "../rules/items.ts";
import { isWaterSite } from "../rules/sites.ts";
import type { WaterKind } from "../rules/items.ts";
import { tileAt } from "../rules/terrain.ts";
import type { TerrainCode } from "../rules/terrain.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { findEntity } from "./state.ts";
import { entitiesOfKind } from "./spatial.ts";

// A lit fire warms, cooks and boils within this distance (old
// fireNear: the same or an adjacent tile).
export const FIRE_RANGE = 1.6;

export function tileCodeAt(state: SimState, x: number, y: number): TerrainCode | null {
  return tileAt(state.world, Math.floor(x), Math.floor(y));
}

export function nearTileCode(state: SimState, x: number, y: number, code: TerrainCode): boolean {
  const i = Math.floor(x);
  const j = Math.floor(y);
  return ([[0, -1], [1, 0], [0, 1], [-1, 0]] as [number, number][]).some(
    ([a, b]) => tileAt(state.world, i + a, j + b) === code,
  );
}

export function entityOnTile(
  state: SimState,
  kind: string,
  i: number,
  j: number,
): EntityState | undefined {
  return entitiesOfKind(state, kind).find(
    (e) => Math.floor(e.x) === i && Math.floor(e.y) === j,
  );
}

export function distanceTo(actor: ActorState, entity: EntityState): number {
  return Math.hypot(entity.x - actor.x, entity.y - actor.y);
}

// The entity a gathering act depletes: its target when that carries
// the act's stock, else the matching entity on the actor's tile, else
// (fish and shore clay) the water entity beside them. Null when the
// act draws on no stock here (foraging plain grass, say).
export function stockEntityFor(
  state: SimState,
  actor: ActorState,
  act: string,
  targetId: number | null,
): EntityState | null {
  if (targetId !== null) {
    const target = findEntity(state, targetId);
    if (target?.stocks[act]) return target;
  }
  const i = Math.floor(actor.x);
  const j = Math.floor(actor.y);
  const here = state.entities.find(
    (e) => Math.floor(e.x) === i && Math.floor(e.y) === j && e.stocks[act],
  );
  if (here) return here;
  if (act === "fish" || act === "dig") {
    const beside = entitiesOfKind(state, "water").find(
      (e) =>
        Math.abs(Math.floor(e.x) - i) + Math.abs(Math.floor(e.y) - j) === 1 &&
        e.stocks[act],
    );
    if (beside) return beside;
  }
  return null;
}

// The nearest lit campfire within range of a point, if any.
export function nearLitFire(
  state: SimState,
  x: number,
  y: number,
  range: number = FIRE_RANGE,
): EntityState | null {
  let best: EntityState | null = null;
  let bestDist = range;
  for (const entity of entitiesOfKind(state, "campfire")) {
    if (!entity.lit) continue;
    const d = Math.hypot(entity.x - x, entity.y - y);
    if (d <= bestDist) {
      best = entity;
      bestDist = d;
    }
  }
  return best;
}

export interface WaterSource {
  kind: WaterKind;
  pollution: number;
}

// The water that could be drunk or filled from here: the targeted
// water or swamp entity, else swamp underfoot, else the lake beside
// the actor (old waterAt without rain and the spring, Slice 3).
export function waterSourceAt(
  state: SimState,
  actor: ActorState,
  targetId: number | null,
): WaterSource | null {
  if (targetId !== null) {
    const target = findEntity(state, targetId);
    if (target?.kind === "water") return { kind: "lake", pollution: POLLUTION.lake };
    if (target?.kind === "swamp") return { kind: "swamp", pollution: POLLUTION.swamp };
    if (target?.kind === "site" && isWaterSite(target.species)) {
      return { kind: "spring", pollution: POLLUTION.spring };
    }
  }
  // The spring underfoot: clean water that never runs dry.
  const spring = entitiesOfKind(state, "site").find((e) =>
    isWaterSite(e.species) &&
    Math.floor(e.x) === Math.floor(actor.x) &&
    Math.floor(e.y) === Math.floor(actor.y));
  if (spring) return { kind: "spring", pollution: POLLUTION.spring };
  if (tileCodeAt(state, actor.x, actor.y) === "M") {
    return { kind: "swamp", pollution: POLLUTION.swamp };
  }
  if (nearTileCode(state, actor.x, actor.y, "W")) {
    return { kind: "lake", pollution: POLLUTION.lake };
  }
  return null;
}

export function actorSkillLevel(actor: ActorState, skill: SkillName | null): number {
  return skill ? skillLevelFromXp(actor.skillXp[skill]) : 0;
}
