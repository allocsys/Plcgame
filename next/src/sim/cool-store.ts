// The well-house (plan.md 16, rung 6): it must stand beside the well, and
// food carried near it keeps longer in its cool cellar. Reads entities only,
// so inventory.ts can use it without an import cycle.

import { COOL_AGE_SHARE, COOL_RANGE, WELLHOUSE_NEAR_WELL } from "../rules/buildings.ts";
import type { ActorState, SimState } from "./state.ts";
import { entitiesOfKind } from "./spatial.ts";

// Whether the actor stands near a well (where a well-house may be raised).
export function nearWell(state: SimState, actor: ActorState): boolean {
  return entitiesOfKind(state, "site").some((e) => e.species === "well" &&
    Math.hypot(e.x - actor.x, e.y - actor.y) <= WELLHOUSE_NEAR_WELL);
}

// The share of its real age his food counts as: less near a well-house.
export function coolShare(state: SimState, actor: ActorState): number {
  const cool = entitiesOfKind(state, "wellhouse").some((e) =>
    Math.hypot(e.x - actor.x, e.y - actor.y) <= COOL_RANGE);
  return cool ? COOL_AGE_SHARE : 1;
}

const isWell = (e: { kind: string; species?: string | null }): boolean => e.kind === "site" && e.species === "well";
// A well the player sank: a site like the village well, but his to
// take down. Wells from older saves carry no mark and stand.
export const isBuiltWell = (e: { kind: string; species?: string | null; built?: boolean }): boolean =>
  isWell(e) && e.built === true;
export const wellCount = (state: SimState): number => entitiesOfKind(state, "site").filter(isWell).length;
export const wellWithin = (state: SimState, at: { x: number; y: number }, range: number): boolean =>
  entitiesOfKind(state, "site").some((e) => isWell(e) && Math.hypot(e.x - at.x, e.y - at.y) < range);
