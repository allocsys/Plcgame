// What the barge packs for a crossing (sim/barge.ts): ready food and
// clean water from the household's packs.

import { packSupplies } from "../rules/escape.ts";
import { FOOD, itemDef } from "../rules/items.ts";
import type { SimEvent } from "./events.ts";
import { countOf, removeItem } from "./inventory.ts";
import type { ActorState, SimState } from "./state.ts";

export interface Load { food: number; water: number; score: number }
export function raftLoad(boarded: ActorState[], cap = 4): Load {
  let food = 0;
  let water = 0;
  for (const a of boarded) {
    const p = packSupplies(a.inv, a.water.clean, cap);
    food += p.food;
    water += p.water;
  }
  food = Math.min(cap, food);
  water = Math.min(cap, water);
  return { food, water, score: food + water };
}

// Supplies go aboard and are spent win or lose, packs in fixed
// actor order: ready food first, then clean water.
export function takeSupplies(_state: SimState, plan: { load: Load; boarded: ActorState[] },
  events: SimEvent[]): void {
  let foodLeft = plan.load.food;
  let waterLeft = plan.load.water;
  for (const a of plan.boarded) {
    for (const k of FOOD.filter((f) => !itemDef(f)?.eat?.cooksTo)) {
      if (!foodLeft) break;
      foodLeft -= removeItem(a, k, Math.min(foodLeft, countOf(a, k)), events, false);
    }
    if (waterLeft) {
      const take = Math.min(waterLeft, a.water.clean);
      a.water.clean -= take;
      waterLeft -= take;
    }
  }
}
