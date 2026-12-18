// Foresight (todo #21): how far ahead a person plans. A wiser mind
// (intelligence and intuition) reads the sky and the island and
// gets ready before the need bites: gear for the hunting and
// fishing to come, firewood, a roof and a fire before a cold
// night. Below PLAN_MIN a person only reacts once already cold or
// hungry. Weather is derived from seed and clock, so a forecast
// is exact and pure: same state, same answer, no RNG.

import type { CharStats } from "./bonds.ts";
import { clamp } from "./bonds.ts";
import {
  DAY_LEN, SEASONS, seasonAtTick, tickAtStep, tickOfDay, wxAtTick,
} from "./weather.ts";

export const PLAN_MIN = 3.5; // plans ahead from here up
export const PLAN_BENCH = 4; // wise enough to build the workbench for gear
export const PLAN_SKY = 4; // reads tomorrow's sky into the coming night
export const COLD_CHILL = -0.5; // a night this chilly (season + sky) is a cold one

// The slice of a person foresight reads.
export interface MindLike {
  stats: CharStats;
  traits: readonly string[];
}

// Roughly 1..5.5, 3 average: int and intuition, cautious minds
// look further, reckless ones less.
export function foresightOf(person: MindLike): number {
  const int = person.stats?.int ?? 3;
  const intuition = person.stats?.intuition ?? 3;
  return clamp(
    (int + intuition) / 2 +
      (person.traits.includes("cautious") ? 0.4 : 0) -
      (person.traits.includes("reckless") ? 0.4 : 0),
    1, 5.5,
  );
}

export const plans = (foresight: number): boolean => foresight >= PLAN_MIN;

// Old ticks (game hours) of warning: 4.25 at the threshold, the
// whole afternoon for the very wise.
export const lookAheadTicks = (foresight: number): number =>
  clamp(3 + (foresight - 3) * 2.5, 0, 12);

// Old ticks until night falls today; 0 once it is dark.
export function ticksToNight(step: number): number {
  const tick = tickAtStep(step);
  const h = tickOfDay(tick);
  const from = SEASONS[seasonAtTick(tick)].nightFrom;
  return h < from ? from - h : 0;
}

// Will tonight be cold, as far as this mind can see? Only inside
// its look-ahead; the wise also read the evening weather turn.
export function coldNightAhead(seed: number, step: number, foresight: number): boolean {
  const left = ticksToNight(step);
  if (!plans(foresight) || left <= 0 || left > lookAheadTicks(foresight)) return false;
  const tick = tickAtStep(step);
  const dusk = wxAtTick(seed, tick + left).chill;
  const late = foresight >= PLAN_SKY
    ? wxAtTick(seed, tick - tickOfDay(tick) + DAY_LEN - 1).chill : dusk;
  return Math.min(dusk, late) <= COLD_CHILL;
}
