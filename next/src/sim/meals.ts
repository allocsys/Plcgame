// What to eat and when a meal ends (todo #22). Ready food is ranked
// by how far through its keeping life it is, so what would turn
// soonest goes first and the oldest batch of it first (fresh stock
// falls back to the usual eat-first order). Pure: same state, same
// pick.

import { FOOD, itemDef } from "../rules/items.ts";
import { ageShare, fitsMeal } from "../rules/meals.ts";
import { countOf, oldestAgeSteps } from "./inventory.ts";
import type { ActorState, SimState } from "./state.ts";

export interface Portion {
  item: string;
  share: number;
}

// Food carried, most aged first: ready to eat by default, raw food
// (waiting to be cooked, dried or cured) when raw is true.
export function portions(state: SimState, actor: ActorState, raw = false): Portion[] {
  return FOOD
    .filter((k) => Boolean(itemDef(k)?.eat?.cooksTo) === raw && countOf(actor, k) > 0)
    .map((item) => ({ item, share: ageShare(item, oldestAgeSteps(state, actor, item)) }))
    .sort((a, b) => b.share - a.share);
}

// The ready food to eat next. With fit set, only a bite that still
// fits a meal; otherwise the most aged, full or not.
export function mealPick(state: SimState, actor: ActorState, fit: boolean): string | null {
  const hunger = actor.needs.hunger;
  const list = portions(state, actor);
  const pick = fit ? list.find((p) => fitsMeal(hunger, p.item)) : list[0];
  return pick?.item ?? null;
}

// The next bite of a meal under way, or null once full.
export const mealNext = (state: SimState, actor: ActorState): string | null =>
  mealPick(state, actor, true);
