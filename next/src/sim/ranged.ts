// A drawn bow with an arrow in the quiver: hunts reach out to
// BOW_RANGE instead of arm's length (rules/entities.ts).
import { hasTool } from "../rules/tools.ts";
import { countOf } from "./inventory.ts";
import type { ActorState } from "./state.ts";

export function bowReady(actor: ActorState): boolean {
  return hasTool(actor.tools, "bow") && countOf(actor, "arrows") > 0;
}
