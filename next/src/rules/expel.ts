// Expulsion (plan.md 8a, "Other ways to change host"). A Hostile host
// who fasts to purge the voice may succeed. The voice is thrown out
// into a companion in reach: a forced leap with a bigger shock than a
// death, and no adrift window. Pure constants and formulas; the state
// changes live in sim/expel.ts.
import { clamp } from "./bonds.ts";
import type { CharStats } from "./bonds.ts";
import { XP_AT } from "./parasite.ts";

export const EXPEL_BASE = 0.12; // chance per ritual day for an average host
export const EXPEL_MIN = 0.03;
export const EXPEL_MAX = 0.4;
export const EXPEL_SHARE = 0.3; // share of xp lost, double the shock of a death
export const EXPEL_GRIEVANCE = 60; // the purged host holds this against the party
export const EXPEL_BOND = 20; // and his bond falls to at most this
export const EXPEL_LINE = "He gasps and sags. Something lets go of him and is gone.";
const STAT_MID = 3;
const LEVEL_RESIST = 0.015; // a stronger voice is harder to throw out

// Chance a ritual day throws the voice out. A strong will and a sharp
// ear for his own head help him, a higher level resists.
export function expelChance(stats: CharStats, level: number): number {
  const raw = EXPEL_BASE + (stats.will - STAT_MID) * 0.04 + (stats.intuition - STAT_MID) * 0.02
    - (Math.max(1, level) - 1) * LEVEL_RESIST;
  return clamp(raw, EXPEL_MIN, EXPEL_MAX);
}

// Xp after the purge: a share is lost, but never enough to drop a level.
export function expelXp(xp: number, level: number): number {
  const floor = XP_AT[Math.max(1, Math.floor(level)) - 1] ?? 0;
  return Math.max(floor, xp - xp * EXPEL_SHARE);
}
