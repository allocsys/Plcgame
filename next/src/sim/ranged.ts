// A drawn bow with an arrow in the quiver: hunts reach out to
// BOW_RANGE (more with hunting skill) instead of arm's length
// (rules/entities.ts).
import { skillLevelFromXp } from "../rules/actions.ts";
import { bowRangeFor } from "../rules/entities.ts";
import { hasTool } from "../rules/tools.ts";
import { countOf } from "./inventory.ts";
import type { ActorState } from "./state.ts";

export function bowReady(actor: ActorState): boolean {
  return hasTool(actor.tools, "bow") && countOf(actor, "arrows") > 0;
}

// How far this actor shoots, in tiles; 0 with no bow or no arrows.
export function bowRangeOf(actor: ActorState): number {
  return bowReady(actor) ? bowRangeFor(skillLevelFromXp(actor.skillXp.hunting)) : 0;
}
