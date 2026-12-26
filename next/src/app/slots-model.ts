// The slot bar's contents: carried goods cut into stacks, then tools, in
// the order the player has dragged them into. Pure, so it can be tested.
import { stackSize } from "../rules/slots.ts";
import type { ActorState } from "../sim/state.ts";

export interface Slot { key: string; item: string; count: number; tool: boolean }

// splits: per item, the sizes of the part-stacks the player has cut off.
export function slotList(
  hero: ActorState, order: readonly string[], splits: Readonly<Record<string, readonly number[]>> = {},
): Slot[] {
  const slots: Slot[] = [];
  for (const [item, total] of Object.entries(hero.inv)) {
    const size = stackSize(item);
    const cuts = splits[item] ?? [];
    for (let n = 0, left = total ?? 0; left > 0; n++) {
      // The last part keeps at least what the cuts leave over.
      const count = Math.min(size, left, cuts[n] ?? size);
      slots.push({ key: `${item}:${n}`, item, count, tool: false });
      left -= count;
    }
  }
  for (const [item, uses] of Object.entries(hero.tools)) {
    if ((uses ?? 0) > 0) slots.push({ key: `tool:${item}`, item, count: 1, tool: true });
  }
  const rank = (key: string): number => {
    const at = order.indexOf(key);
    return at < 0 ? order.length : at;
  };
  return slots.sort((a, b) => rank(a.key) - rank(b.key));
}

// Where a dragged slot lands: taken out and put before the one it was let go on.
export function moveSlot(keys: readonly string[], from: string, to: string): string[] {
  const next = keys.filter((k) => k !== from);
  const at = keys.indexOf(to);
  next.splice(at < 0 ? next.length : at, 0, from);
  return next;
}
