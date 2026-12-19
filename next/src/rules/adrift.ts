// When the host dies (plan.md 8a, "Host death"). The voice is not
// destroyed: it is shocked, then adrift for a short window in which it
// may leap into a living companion. Pure constants and formulas; the
// state changes live in sim/adrift.ts.
import { clamp } from "./bonds.ts";
import type { CharStats } from "./bonds.ts";
import { XP_AT, perksAt } from "./parasite.ts";
import { ticksToSteps } from "./time-scale.ts";

export const ADRIFT_WINDOW_STEPS = ticksToSteps(6); // six game hours to find a host
export const LEAP_FAIL_COST_STEPS = ticksToSteps(1); // a failed leap burns an hour
export const ADRIFT_CAUSE = "the voice faded"; // ending cause when the window runs out
export const SHOCK_SHARE = 0.15; // share of xp lost to the shock of losing a host
export const XP_LEAP = 4; // xp for a leap that lands
export const HAND_OVER_BONUS = 0.15; // a willing host (an Ally) eases the leap

// Xp after the shock: a share is lost, but never enough to drop a
// level, so the shock hurts without undoing what was earned.
export function shockXp(xp: number, level: number): number {
  const floor = XP_AT[Math.max(1, Math.floor(level)) - 1] ?? 0;
  return Math.max(floor, xp - xp * SHOCK_SHARE);
}

// Steps left before the voice fades.
export function adriftLeft(sinceStep: number, step: number, window: number = ADRIFT_WINDOW_STEPS): number {
  return Math.max(0, window - (step - sinceStep));
}

export interface LeapInput {
  level: number; // the voice's level
  distance: number; // tiles from where the host fell
  bond: number; // 0..100, his bond toward the party
  stats: CharStats;
  asleep: boolean;
  injured: boolean;
  exhausted: boolean;
  mood: number; // 0..100
  strain: number; // 0..100
  handOver?: boolean; // the dead host was an Ally and let go willingly
}

export const LEAP_BASE = 0.35;
export const LEAP_MIN = 0.05;
export const LEAP_MAX = 0.95;
const STAT_MID = 3;

// Chance the leap lands, or 0 when he is out of reach. Open minds
// (intuition) and the bonded are easier, strong wills are harder, a
// weak, asleep or low host is easiest, a strained one resists.
export function leapChance(input: LeapInput): number {
  const perks = perksAt(input.level);
  if (input.distance > perks.leapRange) return 0;
  let chance = LEAP_BASE + perks.leapBonus;
  chance += (input.stats.intuition - STAT_MID) * 0.03;
  chance -= (input.stats.will - STAT_MID) * 0.03;
  chance += ((input.bond - 50) / 100) * 0.2;
  chance += (1 - input.distance / perks.leapRange) * 0.15;
  if (input.asleep) chance += 0.15;
  if (input.injured) chance += 0.05;
  if (input.exhausted) chance += 0.08;
  if (input.mood < 35) chance += 0.05;
  chance -= (input.strain / 100) * 0.2;
  if (input.handOver) chance += HAND_OVER_BONUS;
  return clamp(chance, LEAP_MIN, LEAP_MAX);
}

// A word for the odds; the player never sees the number.
export function oddsTag(chance: number): string {
  if (chance < 0.25) return "long shot";
  if (chance < 0.5) return "fair";
  if (chance < 0.75) return "good";
  return "sure";
}
