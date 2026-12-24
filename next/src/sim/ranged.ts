// A drawn bow with an arrow in the quiver: hunts reach out to
// BOW_RANGE (more with hunting skill) instead of arm's length
// (rules/entities.ts).
import { skillLevelFromXp } from "../rules/actions.ts";
import { HUNT_STALK_RANGE, INTERACT_REACH, STALK_RANGE_PER_LEVEL, bowRangeFor } from "../rules/entities.ts";
import { hasTool, inHand } from "../rules/tools.ts";
import { countOf } from "./inventory.ts";
import { sneakLevelOf } from "./sneak.ts";
import type { ActorState } from "./state.ts";

export function bowReady(actor: ActorState): boolean {
  return hasTool(inHand(actor), "bow") && countOf(actor, "arrows") > 0;
}

// How far this actor shoots, in tiles; 0 with no bow or no arrows.
export function bowRangeOf(actor: ActorState): number {
  return bowReady(actor) ? bowRangeFor(skillLevelFromXp(actor.skillXp.hunting)) : 0;
}

// How far out a no-bow hunter may start the stalk: arm's length (INTERACT_REACH) for a
// novice, further with each sneaking level (an unseen hunter lines up the
// strike from out where the game has not yet noticed him).
export function stalkRangeOf(actor: ActorState): number {
  return Math.min(HUNT_STALK_RANGE, INTERACT_REACH + STALK_RANGE_PER_LEVEL * sneakLevelOf(actor));
}

// How far out a hunt may start: a drawn bow shoots from its range, and
// without one the hunter stalks from stalkRangeOf and creeps in
// (sim/stalk.ts).
export function huntRangeOf(actor: ActorState): number {
  return bowReady(actor) ? bowRangeOf(actor) : stalkRangeOf(actor);
}
