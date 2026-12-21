// Old age (PACE-AGE, plan.md 17): a host does not last for ever. The voice
// wears each host out after a seeded stretch of play days, so a generation
// has a length a player can plan for and an era a play time. Leaf: numbers
// and pure functions; sim/old-age.ts acts on them. No sim RNG.
import { rollBetween } from "./era.ts";
import { STEPS_PER_DAY } from "./time-scale.ts";

export const LIFESPAN_DAYS_MIN = 20;
export const LIFESPAN_DAYS_MAX = 30;

// Play days the voice rides this host before he is worn out.
export function lifespanDays(seed: number, hostId: number): number {
  return rollBetween(seed, 7000 + hostId, LIFESPAN_DAYS_MIN, LIFESPAN_DAYS_MAX);
}

export function lifespanSteps(seed: number, hostId: number): number {
  return lifespanDays(seed, hostId) * STEPS_PER_DAY;
}

// True once the host has carried the voice for his whole span. `since` is
// the step the voice first counted him as its host (rules/echo-bank.ts).
export function wornOut(seed: number, hostId: number, since: number, step: number): boolean {
  return since >= 0 && step - since >= lifespanSteps(seed, hostId);
}

export const WORN_OUT_NOTE = "He has carried the voice too long. His strength gives out.";
