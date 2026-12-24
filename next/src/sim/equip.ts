// Taking a tool into the hand (plan.md section 18).
import { hasTool, isHandTool, toolDef } from "../rules/tools.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState } from "./state.ts";

export function applyEquip(actor: ActorState, item: string, events: SimEvent[]): string | null {
  if (actor.hand === undefined) return "there is no hand slot";
  if (!isHandTool(item) || !hasTool(actor.tools, item)) return "you cannot hold that";
  actor.hand = item;
  events.push({ type: "note", actor: actor.id, text: `You take up the ${toolDef(item)!.name}.` });
  return null;
}
