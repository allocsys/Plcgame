// Meals and spoilage (todo #22): when a meal stops, and when food
// counts as going off. Data and small pure helpers only; the choice
// of what to eat, cook, dry or store lives in sim/meals.ts and
// sim/meal-jobs.ts.

import { itemDef } from "./items.ts";
import { ticksToSteps } from "./time-scale.ts";

// A meal goes on until hunger reaches this (not one bite).
export const FULL_AT = 90;
// A bite may overshoot a full belly by this much, no more: food is
// not wasted on someone who is already full.
export const WASTE_SLACK = 6;
// Food this far through its keeping life is going off: eaten or
// preserved before fresher stock.
export const SPOIL_SOON = 0.55;
// Going-off portions in the pack that justify a trip to the pit.
export const STASH_MIN = 3;
// Job scores (urgent needs sit above 92, routine work below 70).
export const EAT_SOON_SCORE = 71;
export const COOK_OFF_SCORE = 68;
export const DRY_OFF_SCORE = 66;
export const CURE_OFF_SCORE = 65;
export const STASH_SCORE = 61;
export const COLLECT_SCORE = 60;
// Hungry with nothing to eat but food in the pit: fetch it.
export const RETRIEVE_BASE = 132;
export const RETRIEVE_BELOW = 60;

// Steps an item keeps: until it turns risky, else until it rots away.
// Null for things that do not spoil.
export function keepSteps(item: string): number | null {
  const life = itemDef(item)?.life;
  return life ? ticksToSteps(life.risky ?? life.gone) : null;
}

// How far through its keeping life a portion this old is (0 fresh,
// 1 at the risky age).
export function ageShare(item: string, ageSteps: number): number {
  const keep = keepSteps(item);
  return keep ? Math.max(0, ageSteps) / keep : 0;
}

// Whether eating this item now still fits: not yet full, and the
// bite does not overshoot by more than the slack.
export function fitsMeal(hunger: number, item: string): boolean {
  const gain = itemDef(item)?.eat?.gain ?? 0;
  return hunger < FULL_AT && hunger + gain <= 100 + WASTE_SLACK;
}
