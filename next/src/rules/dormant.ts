// The voice without anyone to reach (plan.md section 15, "No host
// found"). When the host is dead and no one can be entered, the
// daimon does not fade and the tale does not end: it goes dormant, a
// state of ParasiteState.adrift, and waits in the ground. It wakes in
// the first living person who comes near a place where daimones
// surface. Pure numbers and the save clean-up; sim/dormant.ts owns
// the mutation.
import { STEPS_PER_DAY } from "./time-scale.ts";

// It sleeps at least this long before anyone can wake it (a night).
export const DORMANT_SLEEP_STEPS = STEPS_PER_DAY / 2;
// Tiles from a surfacing site at which a person wakes it.
export const WAKE_RANGE = 3;
// With nobody alive, a stranger comes to the place after the sleep
// plus 1 to 3 more game days (one seeded roll at the start).
export const STRANGER_MIN_STEPS = STEPS_PER_DAY;
export const STRANGER_SPREAD_STEPS = 2 * STEPS_PER_DAY;
// Site species where daimones surface. The island's cave and spring
// stand in for the village's cave and well until the village exists
// (the mine arrives with it).
export const SURFACE_SPECIES: readonly string[] = ["cave", "spring"];

export interface Dormant {
  strangerAt: number; // step a stranger comes if nobody lives by then
}

// Step a stranger arrives, from one roll in [0, 1).
export function strangerStep(sinceStep: number, roll: number): number {
  const spread = Math.floor(Math.min(Math.max(roll, 0), 0.999999) * STRANGER_SPREAD_STEPS);
  return sinceStep + DORMANT_SLEEP_STEPS + STRANGER_MIN_STEPS + spread;
}

// Nobody can wake it before its sleep is over.
export const sleepOver = (sinceStep: number, step: number): boolean =>
  step - sinceStep >= DORMANT_SLEEP_STEPS;

// Save backfill: junk drops, and the voice is then plainly adrift.
export function cleanDormant(value: unknown): Dormant | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const at = (value as Record<string, unknown>).strangerAt;
  return typeof at === "number" && Number.isFinite(at) && at >= 0 ? { strangerAt: Math.floor(at) } : null;
}
