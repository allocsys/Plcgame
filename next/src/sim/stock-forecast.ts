// Days-of-cover stock forecast (E-2): how long the food in packs
// and chests feeds the household, as data Beta can render and the
// alert board can explain. Pure and deterministic: same state,
// same forecast; no RNG, no clock beyond state.step.
//
// The maths: hunger drains RATE.hunger per waking hour and half
// that asleep (rules/needs.ts). A 16h waking / 8h sleeping day is
// 1.7*16 + 0.85*8 = 34 hunger a head a day — one bread (gain 34)
// is one person-day. Food value is eat gain (rules/items.ts), so
// berries (5) and stew (28) count for what they restore.
import { itemDef } from "../rules/items.ts";
import { RATE, SLEEP_DRAIN_MUL } from "../rules/needs.ts";
import { chestCounts } from "./chest.ts";
import { countOf } from "./inventory.ts";
import type { SimState } from "./state.ts";
import { livingParty } from "./state.ts";

export const WAKING_HOURS = 16;
export const HUNGER_PER_HEAD_DAY =
  RATE.hunger * WAKING_HOURS + RATE.hunger * SLEEP_DRAIN_MUL * (24 - WAKING_HOURS); // 34
export const COVER_WARN_DAYS = 2; // under this, the board warns
export const COVER_DANGER_DAYS = 1; // under this, it is danger

export interface FoodCover {
  heads: number; // living party the food must feed
  portions: number; // edible items in packs + chests
  gain: number; // total hunger they restore
  dailyGain: number; // hunger the household burns a day
  days: number; // gain / dailyGain; Infinity with nobody to feed
  band: "danger" | "warn" | "ok";
}

// Edible gain in one item kind across packs and chests.
export function itemFoodGain(state: SimState, item: string): number {
  const gain = itemDef(item)?.eat?.gain ?? 0;
  if (!gain) return 0;
  let count = livingParty(state).reduce((n, a) => n + countOf(a, item), 0);
  for (const entity of state.entities) {
    if (entity.kind === "chest" || entity.kind === "storage") count += chestCounts(entity)[item] ?? 0;
  }
  return count * gain;
}

export function foodCover(state: SimState): FoodCover {
  const heads = livingParty(state).length;
  let portions = 0;
  let gain = 0;
  const add = (item: string, count: number): void => {
    const eat = itemDef(item)?.eat;
    if (!eat || count <= 0) return;
    portions += count;
    gain += count * eat.gain;
  };
  for (const actor of livingParty(state)) {
    for (const item of Object.keys(actor.inv)) add(item, countOf(actor, item));
  }
  for (const entity of state.entities) {
    if (entity.kind !== "chest" && entity.kind !== "storage") continue;
    for (const [item, count] of Object.entries(chestCounts(entity))) add(item, count);
  }
  const dailyGain = heads * HUNGER_PER_HEAD_DAY;
  const days = dailyGain > 0 ? gain / dailyGain : Number.POSITIVE_INFINITY;
  const band = days < COVER_DANGER_DAYS ? "danger"
    : days < COVER_WARN_DAYS ? "warn" : "ok";
  return { heads, portions, gain, dailyGain, days, band };
}

// Cover if this one food were all there was; null when it is not
// food at all (wood has no eat gain, so no honest day count).
export function itemCoverDays(state: SimState, item: string): number | null {
  if (!itemDef(item)?.eat) return null;
  const heads = livingParty(state).length;
  if (!heads) return Number.POSITIVE_INFINITY;
  return itemFoodGain(state, item) / (heads * HUNGER_PER_HEAD_DAY);
}

export function coverLine(cover: FoodCover): string {
  const days = Number.isFinite(cover.days) ? cover.days.toFixed(1) : "many";
  return `Food covers ${days} day(s) for ${cover.heads} ` +
    `(${cover.portions} portions, ${cover.gain} hunger against ` +
    `${cover.dailyGain} a day).`;
}
