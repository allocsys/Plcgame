// Sneaking (todo #2): derived, never stored. An actor is sneaking while
// it walks up to huntable game to hunt it and its sneaking skill has
// reached SNEAK_LEVEL. Heroes and companions alike (a companion's hunt
// job is the same interact order). Kept free of sim/animals.ts so the
// animal update and movement can both use it.
import { skillLevelFromXp } from "../rules/actions.ts";
import { SNEAK_LEVEL, animalAct, sneakFleeShare } from "../rules/animals.ts";
import type { ActorState, SimState } from "./state.ts";
import { findEntity } from "./state.ts";

export function sneakLevelOf(actor: ActorState): number {
  return skillLevelFromXp(actor.skillXp.sneaking);
}

export function isSneaking(state: SimState, actor: ActorState): boolean {
  const order = actor.order;
  if (!order || order.kind !== "interact" || actor.action || actor.dead) return false;
  if (order.action !== undefined && order.action !== "hunt") return false;
  if (sneakLevelOf(actor) < SNEAK_LEVEL) return false;
  const prey = findEntity(state, order.target);
  if (!prey || prey.kind !== "animal" || prey.species === null) return false;
  if (animalAct(prey.species) !== "hunt") return false;
  // A tap on a nest forages it; only an ordered hunt sneaks up on a bird.
  return !(order.action === undefined && prey.species === "bird");
}

// How much of its flee radius game keeps around this actor: 1 for
// anyone not sneaking.
export function sneakShare(state: SimState, actor: ActorState): number {
  return isSneaking(state, actor) ? sneakFleeShare(sneakLevelOf(actor)) : 1;
}
