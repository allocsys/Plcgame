// Grain (plan.md 16, rung 5). Gardens grow berries until a mill stands; then a
// villager with a hoe in hand and seed grain in the pack sows grain instead.
// The crop is kept on the plot's own `item` field (null = berries), so no new
// saved field is needed.

import { GRAIN_GROW_TICKS, GROW_TICKS, PLANT_GRAIN } from "../rules/buildings.ts";
import { hasTool } from "../rules/tools.ts";
import { buildingsOf } from "./camp.ts";
import { countOf } from "./inventory.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";

export function cropOf(plot: EntityState): "grain" | "berries" {
  return plot.item === "grain" ? "grain" : "berries";
}

export function cropWord(plot: EntityState): string {
  return cropOf(plot) === "grain" ? "grain" : "berries";
}

// Whether this actor would sow grain now: a mill stands, a hoe is in hand and
// the pack holds seed.
export function sowsGrain(state: SimState, actor: ActorState): boolean {
  return buildingsOf(state, "mill").length > 0 &&
    (hasTool(actor.tools, "hoe") || hasTool(actor.tools, "plough")) && countOf(actor, "grain") >= PLANT_GRAIN;
}

export function growTicks(crop: "grain" | "berries"): number {
  return crop === "grain" ? GRAIN_GROW_TICKS : GROW_TICKS;
}
