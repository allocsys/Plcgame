// The chest (plan.md 18): 12 slots, anything from the pack, one stack a tap.
// Food keeps its age inside, so it is no substitute for drying.
import { itemDef } from "../rules/items.ts";
import { roomFor, slotsUsed, stackSize } from "../rules/slots.ts";
import type { SimEvent } from "./events.ts";
import { countOf, addItem, packRoom, removeItem } from "./inventory.ts";
import { findEntity, type ActorState, type EntityState, type SimState } from "./state.ts";

export const CHEST_SLOTS = 12;
export const CHEST_REACH = 1.6;

export function chestCounts(chest: EntityState): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const s of chest.stored) counts[s.item] = (counts[s.item] ?? 0) + s.count;
  return counts;
}
export const chestSlotsUsed = (chest: EntityState): number => slotsUsed(chestCounts(chest));

export const inReach = (actor: ActorState, chest: EntityState): boolean =>
  Math.hypot(chest.x - actor.x, chest.y - actor.y) <= CHEST_REACH;

export function applyChest(
  state: SimState, actor: ActorState,
  command: { kind: "chestPut" | "chestTake"; target: number; item: string }, events: SimEvent[],
): string | null {
  const chest = findEntity(state, command.target);
  if (chest?.kind !== "chest") return "there is no chest there";
  if (!inReach(actor, chest)) return "walk up to the chest";
  const item = command.item;
  if (typeof item !== "string" || !itemDef(item)) return "there is no such thing";
  return command.kind === "chestPut" ? put(state, actor, chest, item, events) : take(state, actor, chest, item, events);
}

function put(state: SimState, actor: ActorState, chest: EntityState, item: string, events: SimEvent[]): string | null {
  if (countOf(actor, item) <= 0) return "you are not carrying that";
  const n = Math.min(countOf(actor, item), stackSize(item), roomFor(chestCounts(chest), item, CHEST_SLOTS));
  if (n <= 0) return "the chest is full";
  let left = n;
  for (const stack of actor.stacks) {
    if (left <= 0) break;
    if (stack.item !== item) continue;
    const got = Math.min(stack.count, left);
    chest.stored.push({ item, count: got, stockedStep: stack.stockedStep, storedStep: state.step });
    left -= got;
  }
  // Goods with no age.
  if (left > 0) chest.stored.push({ item, count: left, stockedStep: state.step, storedStep: state.step });
  removeItem(actor, item, n, events);
  return null;
}

function take(state: SimState, actor: ActorState, chest: EntityState, item: string, events: SimEvent[]): string | null {
  const held = chestCounts(chest)[item] ?? 0;
  if (held <= 0) return "the chest has none of that";
  let left = Math.min(held, stackSize(item), packRoom(state, actor, item));
  if (left <= 0) return "your pack is full";
  for (const stack of chest.stored) {
    if (left <= 0) break;
    if (stack.item !== item) continue;
    const got = addItem(state, actor, item, Math.min(stack.count, left), events, false, stack.stockedStep);
    stack.count -= got;
    left -= got;
    if (!got) break;
  }
  chest.stored = chest.stored.filter((s) => s.count > 0);
  return null;
}
