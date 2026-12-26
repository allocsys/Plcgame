// Inventory slots (plan.md section 18, RW-2a): the pack stays a count per
// item; slots are worked out from those counts, so saves need no migration.
import { garmentDef } from "./gear.ts";
import { itemDef } from "./items.ts";

export const PACK_SLOTS = 9;
export const BACKPACK_SLOTS = 6;
export const FOOD_STACK = 10;
export const MATERIAL_STACK = 20;

// What is worn in the body slot decides how many slots there are.
export function packSlots(body: string | null): number {
  return PACK_SLOTS + (body === "backpack" ? BACKPACK_SLOTS : 0);
}

// Clothes, containers and the spear take a slot each.
export function stackSize(item: string): number {
  const def = itemDef(item);
  if (def?.eat) return FOOD_STACK;
  return def?.holds || garmentDef(item) || item === "spear" ? 1 : MATERIAL_STACK;
}

export function slotsUsed(inv: Readonly<Record<string, number>>): number {
  return Object.entries(inv).reduce(
    (n, [item, count]) => n + Math.ceil(Math.max(0, count) / stackSize(item)), 0);
}

// How many more of an item fit: the open stack plus the free slots.
export function roomFor(inv: Readonly<Record<string, number>>, item: string, slots = PACK_SLOTS): number {
  const size = stackSize(item);
  const have = Math.max(0, inv[item] ?? 0);
  const open = Math.ceil(have / size) * size - have;
  return open + Math.max(0, slots - slotsUsed(inv)) * size;
}

// How much of a stack a command asks for; anything but a whole number of one or more means all of it.
export const wanted = (count: unknown): number =>
  Number.isInteger(count) && (count as number) >= 1 ? (count as number) : Number.POSITIVE_INFINITY;
