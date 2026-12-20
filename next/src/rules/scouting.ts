// Scouting trips (FLOW-4): when a companion may go out to a known site,
// what the trip turns up, and the story told at home. Leaf module, pure:
// the dice are passed in (the sim draws them from a day-seeded stream).

import { DUSK_LEN, nightFromAtStep } from "./rhythm.ts";
import { OLD_TICK_SECONDS } from "./time-scale.ts";
import { tickAtStep, tickOfDay } from "./weather.ts";

export const SCOUT_SCORE = 57; // above the goal ladder, below needs and the wood pile
export const SCOUT_REASON = "scouting";
export const RETURN_REASON = "bringing word home";
export const SCOUT_KINDS: readonly string[] = ["wreck", "cave", "mine"]; // water gives nothing to carry
export const SEARCH_SECONDS = 26;
export const RETURN_MARGIN_HOURS = 1;
export const SCOUT_DAYLIGHT = 0.5;
export const FIT_HUNGER = 60;
export const FIT_THIRST = 60;
export const FIT_ENERGY = 55;

export interface Condition {
  daylight: number; hunger: number; thirst: number; energy: number; hurt: boolean;
}
export const fitToScout = (c: Condition): boolean =>
  c.daylight >= SCOUT_DAYLIGHT && c.hunger >= FIT_HUNGER && c.thirst >= FIT_THIRST &&
  c.energy >= FIT_ENERGY && !c.hurt;

// Out and back, plus the search, must end before dusk begins (with a margin).
export function backBeforeDusk(step: number, distance: number, speed: number): boolean {
  if (speed <= 0) return false;
  const hoursNeeded = (2 * distance / speed + SEARCH_SECONDS) / OLD_TICK_SECONDS + RETURN_MARGIN_HOURS;
  const duskStarts = nightFromAtStep(step) - DUSK_LEN;
  return tickOfDay(tickAtStep(step)) + hoursNeeded <= duskStarts;
}

// Reckless people go eagerly, cautious and wary ones are slow to.
export function scoutBias(traits: readonly string[]): number {
  let bias = 0;
  if (traits.includes("reckless")) bias += 4;
  if (traits.includes("cautious") || traits.includes("wary")) bias -= 8;
  return bias;
}

export type Outcome = "find" | "news" | "mishap";
export const NEWS_CHANCE = 0.25;
export function mishapChance(traits: readonly string[], hasSpear: boolean): number {
  let p = 0.12;
  if (traits.includes("reckless")) p += 0.08;
  if (traits.includes("cautious") || traits.includes("wary")) p -= 0.06;
  if (hasSpear) p -= 0.05;
  return Math.min(0.3, Math.max(0.02, p));
}
export function outcomeFor(roll: number, mishap: number, newsPossible: boolean): Outcome {
  if (roll < mishap) return "mishap";
  if (newsPossible && roll < mishap + NEWS_CHANCE) return "news";
  return "find";
}

// What a find adds to the pack on top of what the search itself took.
export const FINDS: Readonly<Record<string, readonly (readonly [string, number])[]>> = {
  wreck: [["wood", 3], ["bamboo", 1]],
  cave: [["stones", 3], ["herbs", 1]],
};
// Mood after the trip: the scout, and everyone else at camp.
export const MOOD_SCOUT: Readonly<Record<Outcome, number>> = { find: 3, news: 3, mishap: -3 };
export const MOOD_CAMP: Readonly<Record<Outcome, number>> = { find: 1, news: 1, mishap: -1 };

export function storyLine(name: string, place: string, outcome: Outcome, detail: string): string {
  if (outcome === "find") return `${name} is back from ${place} with ${detail}.`;
  if (outcome === "news") return `${name} is back from ${place} with word of ${detail} along the coast.`;
  return `${name} limps home from ${place}, hurt on the way.`;
}
