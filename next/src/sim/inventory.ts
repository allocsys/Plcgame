// The pack: counts, perishable batches and carried water, ported
// from engine/items/spoilage.js (stock/unstock), food.js (bestFood,
// raw) and water.js (carried water). inv[k] is always the total;
// stacks keep perishable ages oldest first, at most MAX_BATCHES per
// item with the oldest merging and keeping their age, so topping up
// never freshens old stock and a new catch never inherits its age.

import {
  FOOD,
  INV_CAP,
  MAX_BATCHES,
  RAW,
  isPerishable,
  isRottedAge,
  itemDef,
} from "../rules/items.ts";
import { perkCount } from "../rules/levels.ts";
import { packSlots, roomFor } from "../rules/slots.ts";
import { coolShare } from "./cool-store.ts";
import { dropBeside } from "./drop.ts";
import type { SimEvent } from "./events.ts";
import { colonyBegun, type ActorState, type ItemStack, type SimState } from "./state.ts";

export function countOf(actor: ActorState, item: string): number {
  return actor.inv[item] ?? 0;
}

// How many more the pack takes. A begun colony limits the host's pack to slots.
export function packRoom(state: SimState, actor: ActorState, item: string): number {
  const cap = INV_CAP - countOf(actor, item);
  return colonyBegun(state) && actor === state.actors[0] ? Math.min(cap, roomFor(actor.inv, item, packSlots(actor.worn.body) + perkCount(actor.growth, "slot"))) : cap;
}

// Add portions to the pack, stamped as their own batch (perishables
// only; the rest is just a count). What has no slot is dropped beside the
// player unless `spill` is off; portions past the old cap are lost.
// Returns how many actually landed.
export function addItem(
  state: SimState,
  actor: ActorState,
  item: string,
  n: number,
  events: SimEvent[],
  spill = true,
  at = state.step, // when this batch was gathered
): number {
  const add = Math.max(0, Math.min(n, packRoom(state, actor, item)));
  const over = Math.min(n, INV_CAP - countOf(actor, item)) - add;
  if (spill && over > 0) dropBeside(state, actor, item, over);
  if (!add) return 0;
  actor.inv[item] = countOf(actor, item) + add;
  if (isPerishable(item)) {
    const same = actor.stacks.find((s) => s.item === item && s.stockedStep === at);
    if (same) same.count += add;
    else {
      actor.stacks.push({ item, count: add, stockedStep: at });
    }
    actor.stacks.sort((a, b) => a.stockedStep - b.stockedStep);
    // Merge the two oldest batches of this item past the cap, keeping
    // the older stamp.
    let batches = actor.stacks.filter((s) => s.item === item);
    while (batches.length > MAX_BATCHES) {
      const [oldest, second] = batches as [ItemStack, ItemStack];
      oldest.count += second.count;
      actor.stacks = actor.stacks.filter((s) => s !== second);
      batches = actor.stacks.filter((s) => s.item === item);
    }
  }
  events.push({ type: "itemGained", actor: actor.id, item, count: add });
  return add;
}

// Take portions out, oldest batch first. Returns how many were taken
// (fewer only when the pack holds fewer). Spending is announced so
// the HUD and log can follow costs; silent for internal reshuffles.
export function removeItem(
  actor: ActorState,
  item: string,
  n: number,
  events: SimEvent[],
  announce = true,
): number {
  const take = Math.max(0, Math.min(n, countOf(actor, item)));
  if (!take) return 0;
  actor.inv[item] = countOf(actor, item) - take;
  if ((actor.inv[item] ?? 0) <= 0) delete actor.inv[item];
  let left = take;
  for (const stack of actor.stacks) {
    if (left <= 0) break;
    if (stack.item !== item) continue;
    const got = Math.min(stack.count, left);
    stack.count -= got;
    left -= got;
  }
  actor.stacks = actor.stacks.filter((s) => s.count > 0);
  if (announce) events.push({ type: "itemConsumed", actor: actor.id, item, count: take });
  return take;
}

// Age in steps of the oldest portion carried (0 when none batched).
export function oldestAgeSteps(state: SimState, actor: ActorState, item: string): number {
  const stack = actor.stacks.find((s) => s.item === item);
  return stack ? Math.max(0, state.step - stack.stockedStep) : 0;
}

// The best food carried, eat-first order (old bestFood), and how much
// raw food there is to cook (old raw).
export function bestFood(actor: ActorState): string | null {
  return FOOD.find((f) => countOf(actor, f) > 0) ?? null;
}
export function rawCount(actor: ActorState): number {
  return RAW.reduce((n, k) => n + countOf(actor, k), 0);
}

export function foodName(item: string): string {
  return itemDef(item)?.name.toLowerCase() ?? item;
}

// Food past its life rots away, oldest batches first (old tick rot).
// One event per item however much goes.
export function updateSpoilage(state: SimState, events: SimEvent[]): void {
  for (const actor of state.actors) {
    if (!actor.stacks.length) continue;
    const cool = coolShare(state, actor);
    const rotted = new Map<string, number>();
    actor.stacks = actor.stacks.filter((stack) => {
      if (!isRottedAge(stack.item, (state.step - stack.stockedStep) * cool)) return true;
      rotted.set(stack.item, (rotted.get(stack.item) ?? 0) + stack.count);
      return false;
    });
    for (const [item, count] of rotted) {
      const left = countOf(actor, item) - count;
      if (left > 0) actor.inv[item] = left;
      else delete actor.inv[item];
      events.push({ type: "foodRotted", actor: actor.id, item, count });
    }
  }
}

// Ready-to-eat portions carried (old ready list: edible, not raw).
export function readyFoodCount(actor: ActorState): number {
  return FOOD.reduce((n, k) => n + (itemDef(k)?.eat?.cooksTo ? 0 : countOf(actor, k)), 0);
}
export function readyFoodItem(actor: ActorState, prefer?: string | null): string | null {
  if (prefer && countOf(actor, prefer) > 0 && itemDef(prefer)?.eat &&
      !itemDef(prefer)?.eat?.cooksTo) return prefer;
  return FOOD.find((k) => !itemDef(k)?.eat?.cooksTo && countOf(actor, k) > 0) ?? null;
}

// Move portions between packs, oldest batches first, keeping
// their stocked step (a share never freshens old food). Silent:
// the caller notes the share. Returns how many moved.
export function transferItem(
  from: ActorState, to: ActorState, item: string, n: number,
): number {
  const move = Math.max(0, Math.min(n, countOf(from, item),
    INV_CAP - countOf(to, item)));
  if (!move) return 0;
  from.inv[item] = countOf(from, item) - move;
  if ((from.inv[item] ?? 0) <= 0) delete from.inv[item];
  to.inv[item] = countOf(to, item) + move;
  let left = move;
  for (const stack of from.stacks) {
    if (left <= 0) break;
    if (stack.item !== item) continue;
    const got = Math.min(stack.count, left);
    stack.count -= got;
    left -= got;
    const same = to.stacks.find((s) => s.item === item && s.stockedStep === stack.stockedStep);
    if (same) same.count += got;
    else to.stacks.push({ item, count: got, stockedStep: stack.stockedStep });
  }
  from.stacks = from.stacks.filter((s) => s.count > 0);
  to.stacks.sort((a, b) => a.stockedStep - b.stockedStep);
  return move;
}
