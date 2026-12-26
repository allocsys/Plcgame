// The player throws a stack out of the pack (plan.md section 18). Food
// keeps its age on the ground.
import { stackSize, wanted } from "../rules/slots.ts";
import { dropBeside } from "./drop.ts";
import type { SimEvent } from "./events.ts";
import { countOf, removeItem } from "./inventory.ts";
import type { ActorState, SimState } from "./state.ts";

export function applyDrop(
  state: SimState, actor: ActorState, item: string, events: SimEvent[], wish?: number,
): string | null {
  const have = typeof item === "string" && Object.hasOwn(actor.inv, item) ? countOf(actor, item) : 0;
  if (have <= 0) return "you are not carrying that";
  const count = Math.min(have, stackSize(item), wanted(wish));
  const batches: { item: string; count: number; stockedStep: number }[] = [];
  let left = count;
  for (const stack of actor.stacks) {
    if (left <= 0) break;
    if (stack.item !== item) continue;
    const got = Math.min(stack.count, left);
    batches.push({ item, count: got, stockedStep: stack.stockedStep });
    left -= got;
  }
  if (!dropBeside(state, actor, item, count, batches)) return "there is no room to put it down";
  removeItem(actor, item, count, events);
  return null;
}
