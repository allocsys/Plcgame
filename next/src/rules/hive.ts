// The hive link (plan.md 8c, P7f-2). Carriers are linked: once a game
// hour their strain evens out part of the way toward the group's mean,
// so one carrier can absorb for the rest. A pooled nudge is the same
// kind of thought given to two or more hosts close together: it lands
// easier (+10% per extra host, three hosts at most) and the strain is
// split between them, at a small focus price. The risk: a carrier
// pushed past STRESS_STRAIN leaks suspicion into every host. Leaf:
// numbers and pure formulas; the sim reads and writes the state.
import { ticksToSteps } from "./time-scale.ts";

export const HIVE_SHARE = 0.3; // part of the gap to the mean closed each hour
export const HIVE_MIN_LINKED = 2; // carriers needed before the link does anything
export const POOL_ACCEPT = 0.1; // acceptance per extra host in the pool
export const POOL_MAX_HOSTS = 3; // hosts that count toward one pool, the nudged one included
export const POOL_WINDOW_STEPS = ticksToSteps(1); // "close together": inside one game hour
export const POOL_FOCUS = 4; // focus a pooled nudge costs
export const STRESS_STRAIN = 70; // a carrier this strained leaks suspicion
export const STRESS_LEAK = 1; // suspicion each host takes per hour of it

const finite = (value: number): number => (Number.isFinite(value) ? value : 0);

// Each strain moves HIVE_SHARE of the way to the mean. The total stays
// the same. Fewer than HIVE_MIN_LINKED are left alone.
export function evenStrain(strains: readonly number[], share: number = HIVE_SHARE): number[] {
  const clean = strains.map(finite);
  if (clean.length < HIVE_MIN_LINKED) return clean;
  const mean = clean.reduce((sum, s) => sum + s, 0) / clean.length;
  return clean.map((s) => s + share * (mean - s));
}

// Other hosts already given this kind of thought, as a count of extra
// hosts in the pool: never more than POOL_MAX_HOSTS - 1.
export function poolExtra(others: number): number {
  if (!(others > 0)) return 0;
  return Math.min(Math.floor(others), POOL_MAX_HOSTS - 1);
}

export const poolAccept = (extra: number): number => POOL_ACCEPT * poolExtra(extra);

// The share of the strain each host in the pool pays.
export const poolSplit = (extra: number): number => 1 / (1 + poolExtra(extra));

export const stressed = (strain: number): boolean => strain >= STRESS_STRAIN;
