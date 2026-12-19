// Threat reactions (FLOW-5): what a storm, a predator near the camp, a
// hurt companion or the coming winter ask of the party. Leaf module, pure
// data and functions: weather is derived from seed and clock, so a
// warning is exact; same inputs, same answer, no RNG.

import { FOOD_TARGET, WOOD_TARGET } from "./camp-goals.ts";
import { predatorOdds } from "./predators.ts";
import { tickAtStep, weatherAtTick } from "./weather.ts";
import type { SeasonName, WeatherCode } from "./weather.ts";

// Old ticks (game hours) of warning before a storm breaks.
export const STORM_AHEAD_TICKS = 3;
// A hunter this close to the camp centre is a threat to the camp.
export const PREDATOR_CAMP_RANGE = 12;
// Firewood on hand per head the camp wants before a storm.
export const STORM_WOOD_PER_HEAD = 4;

// Scores. Needs (thirst, hunger, worn out) still outrank every one of
// these; routine work and the camp goals sit below them.
export const THREAT_SCORE = {
  fire: 91, spear: 90, home: 89, guard: 88, sit: 87, stoke: 88, pullBack: 86,
  roof: 86, roofWood: 84, expand: 83, firewood: 82,
  herbsMarsh: 96, herbsForest: 94, bring: 95, winter: 44,
} as const;

export const BRING_REASON = "bringing a remedy to";
export const PULLED_ACTS: readonly string[] = ["fish", "hunt", "forage", "gather", "dig", "search"];

export type StormState = "now" | "ahead" | null;
export const isStormCode = (code: WeatherCode): boolean => code === "storm" || code === "thunder";

const codeAt = (seed: number, step: number, aheadTicks: number): WeatherCode =>
  weatherAtTick(seed, tickAtStep(Math.max(0, step)) + aheadTicks).code;

// A storm now, one inside the warning window, or none.
export function stormAt(seed: number, step: number): StormState {
  if (isStormCode(codeAt(seed, step, 0))) return "now";
  return isStormCode(codeAt(seed, step, STORM_AHEAD_TICKS)) ? "ahead" : null;
}

// True on exactly the one step the warning window first sees a storm.
export function stormWarningStarts(seed: number, step: number): boolean {
  if (step <= 0) return false;
  return isStormCode(codeAt(seed, step, STORM_AHEAD_TICKS)) &&
    !isStormCode(codeAt(seed, step - 1, STORM_AHEAD_TICKS));
}

// Autumn and winter: lay in more than the year-round comfortable stock.
export const WINTER_STOCK = 1.5;
export const stockFactor = (season: SeasonName): number =>
  season === "autumn" || season === "winter" ? WINTER_STOCK : 1;
export const foodWanted = (season: SeasonName, heads: number): number =>
  FOOD_TARGET * stockFactor(season) * Math.max(1, heads);
export const woodWanted = (season: SeasonName, heads: number): number =>
  WOOD_TARGET * stockFactor(season) * Math.max(1, heads);

export interface Fighter {
  id: number;
  fightLevel: number;
  spear: boolean;
  bow: boolean;
  injury: number;
}

// The one who stands guard: best fight odds, never one badly hurt;
// equals go to the lower id. Null when nobody is fit.
export function bestFighter(fighters: readonly Fighter[]): number | null {
  let best: { id: number; odds: number } | null = null;
  for (const f of fighters) {
    if (f.injury >= 2) continue;
    const odds = predatorOdds({
      fightingLevel: f.fightLevel, spear: f.spear, bowWithArrows: f.bow, injury: f.injury,
    }).fight;
    if (!best || odds > best.odds || (odds === best.odds && f.id < best.id)) best = { id: f.id, odds };
  }
  return best ? best.id : null;
}

export interface Healer {
  id: number;
  medicine: number;
  foraging: number;
  role: string;
}

// Who fetches the herbs: medicine level counts most, then a medic or
// forager by role, then foraging skill; equals go to the lower id.
export function bestHealer(healers: readonly Healer[]): number | null {
  const fit = (h: Healer): number =>
    h.medicine * 2 + h.foraging + (h.role === "medic" ? 3 : h.role === "forager" ? 1 : 0);
  let best: { id: number; fit: number } | null = null;
  for (const h of healers) {
    const f = fit(h);
    if (!best || f > best.fit || (f === best.fit && h.id < best.id)) best = { id: h.id, fit: f };
  }
  return best ? best.id : null;
}

export const STORM_NOTE = "Storm coming: the camp is getting ready.";
export const PREDATOR_NOTE = "A predator at the camp: the others gather by the fire.";
