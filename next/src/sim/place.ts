// Free building in new play (plan.md 18): the player picks the tile. Every
// ground, cap and cost rule is the build action's own, asked as if the
// builder stood on that tile.

import { buildingDef, buildMissing, BUILDING_KINDS } from "../rules/buildings.ts";
import { WOOD } from "../rules/fire.ts";
import { buildingsOf } from "./camp.ts";
import { notThoughtOf } from "./hunch.ts";
import type { ActorState, SimState } from "./state.ts";
import { structureRefusal } from "./structures.ts";
import { PLAIN_BUILDS } from "./validate-build.ts";
import { countOf } from "./inventory.ts";
import { validateAction } from "./validate.ts";

export const PLACE_REACH = 3;

export const isPlaceable = (recipe: string): boolean =>
  recipe === "campfire" || PLAIN_BUILDS.includes(recipe);

// The campfire recipe runs the fire action; the rest share their names.
export const placeAction = (recipe: string): string => recipe === "campfire" ? "fire" : recipe;

export const tileCentre = (x: number, y: number): { x: number; y: number } =>
  ({ x: Math.floor(x) + 0.5, y: Math.floor(y) + 0.5 });

// What stops the build wherever it goes: knowledge, cap and materials.
export function placeBlocked(state: SimState, actor: ActorState, recipe: string): string | null {
  if (!isPlaceable(recipe)) return "That cannot be placed.";
  const unknown = notThoughtOf(state, actor, recipe);
  if (unknown) return unknown;
  if (recipe === "campfire") {
    return countOf(actor, "wood") < WOOD.fire ? `You need ${WOOD.fire} wood.` : null;
  }
  const def = buildingDef(recipe);
  if (!def) return "That cannot be placed.";
  if (buildingsOf(state, recipe).length >= def.max) return `You cannot keep up more than ${def.max} ${def.name}s.`;
  const missing = buildMissing(actor.inv, def.make);
  return missing.length
    ? `You need ${missing.map((m) => `${m.n} more ${m.item}`).join(" and ")} for a ${def.name}.`
    : null;
}

// Why the build cannot go on the tile at (x, y), or null.
export function placeReason(
  state: SimState, actor: ActorState, recipe: string, x: number, y: number,
): string | null {
  if (!state.newPlay) return "Free building is part of new play.";
  if (!Number.isFinite(x) || !Number.isFinite(y)) return "place needs a spot";
  const blocked = placeBlocked(state, actor, recipe);
  if (blocked) return blocked;
  const spot = tileCentre(x, y);
  if (Math.hypot(spot.x - actor.x, spot.y - actor.y) > PLACE_REACH) return "Too far: walk closer.";
  const taken = state.entities.some((e) =>
    // A dead campfire can be lit again where it lies.
    ((e.kind === "campfire" && (recipe !== "campfire" || e.lit)) || BUILDING_KINDS.includes(e.kind) || e.kind === "site") &&
    Math.floor(e.x) === Math.floor(x) && Math.floor(e.y) === Math.floor(y));
  if (taken) return "Something is already built there.";
  const barred = structureRefusal(state, recipe, spot, true);
  if (barred) return barred;
  return validateAction(state, { ...actor, ...spot }, placeAction(recipe), undefined, null);
}
