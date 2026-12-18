// The voice's focus pool (plan.md 8c). Focus is ours, apart from the
// host's strain. Omens, Overshadow, pooled nudges and branch abilities
// will spend it; plain nudges stay strain-only. This file is a leaf
// (no imports of the other parasite rules): the level comes in as a
// plain number. Pure formulas plus one small mutator, no RNG.
import { clamp } from "./bonds.ts";

export const FOCUS_MAX = 100; // the pool never goes above this
export const FOCUS_CAP_BASE = 40; // cap at level 1
export const FOCUS_CAP_STEP = 6; // cap rise per level above 1
export const FOCUS_REGEN_HOUR = 4; // gained per game hour
export const FOCUS_SLEEP_MULT = 2; // ... doubled while the host sleeps

// The most focus the voice can hold at a level. Rises with level,
// never past FOCUS_MAX.
export function focusCap(level: number): number {
  const up = Math.max(1, Math.floor(Number.isFinite(level) ? level : 1)) - 1;
  return Math.min(FOCUS_MAX, FOCUS_CAP_BASE + FOCUS_CAP_STEP * up);
}

// What one game hour gives back, doubled while the host sleeps.
export function focusRegen(hostAsleep: boolean): number {
  return FOCUS_REGEN_HOUR * (hostAsleep ? FOCUS_SLEEP_MULT : 1);
}

// The pool after one game hour, held at the cap. A pool already over
// the cap (it just dropped a level) is left alone, not pushed up.
export function regenFocus(focus: number, level: number, hostAsleep: boolean): number {
  const cap = focusCap(level);
  if (focus >= cap) return focus;
  return Math.min(cap, focus + focusRegen(hostAsleep));
}

export function canSpendFocus(focus: number, cost: number): boolean {
  return cost >= 0 && focus >= cost;
}

// Takes the cost out of the pool. False, and nothing taken, when the
// pool is short or the cost is not a sane number.
export function spendFocus(pool: { focus: number }, cost: number): boolean {
  if (!Number.isFinite(cost) || !canSpendFocus(pool.focus, cost)) return false;
  pool.focus -= cost;
  return true;
}

// Plain nudges need no focus; anything that costs focus works only
// while the pool is above zero (plan.md 8c: "at zero focus only plain
// nudges work").
export function hasFocus(focus: number): boolean {
  return focus > 0;
}

// Save backfill: a missing or junk value starts full for the level;
// anything else is held inside 0..cap.
export function cleanFocus(value: unknown, level: number): number {
  const cap = focusCap(level);
  if (typeof value !== "number" || !Number.isFinite(value)) return cap;
  return clamp(value, 0, cap);
}
