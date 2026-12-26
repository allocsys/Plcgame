// Handing a stack to a companion beside you (plan.md section 4).
import { stackSize, wanted } from "../rules/slots.ts";
import type { SimEvent } from "./events.ts";
import { countOf, transferItem } from "./inventory.ts";
import type { ActorState, SimState } from "./state.ts";

const GIVE_RANGE = 2;

export function applyGive(
  state: SimState, actor: ActorState, item: string, to: number, events: SimEvent[], count?: number,
): string | null {
  const mate = state.actors.find((a) => a.id === to && a !== actor && !a.dead);
  if (!mate) return "there is no one to give it to";
  if (Math.hypot(mate.x - actor.x, mate.y - actor.y) > GIVE_RANGE) return "stand closer";
  const have = typeof item === "string" && Object.hasOwn(actor.inv, item) ? countOf(actor, item) : 0;
  if (have <= 0) return "you are not carrying that";
  const moved = transferItem(actor, mate, item, Math.min(have, stackSize(item), wanted(count)));
  if (!moved) return `${mate.name} cannot carry any more`;
  events.push({ type: "note", actor: actor.id, text: `You hand ${mate.name} ${moved} ${item}.` });
  return null;
}
