// What the voice carries from host to host (plan.md 8a, "Taint").
// Corruption (Partner) and resentment (Cowed) stay with the parasite
// when it leaves. A new host starts with a higher residue floor, and
// he reacts more strongly to the approach that made the taint. Pure
// constants and formulas; sim/host-change.ts owns the mutation.
import { clamp } from "./bonds.ts";

// Structural shape of the taint (rules/parasite.ts Taint fits it) and of
// the two discovery fields it is read from. Kept local so this module
// stays a leaf: discovery and parasite both import it, never the reverse.
export interface TaintShare {
  corruption: number;
  resentment: number;
}

// Residue a new host starts with, per point of taint. Capped under the
// Uneasy stage (25) so a tainted voice never opens on a hesitant host.
export const TAINT_RESIDUE_SHARE = 0.1;
export const TAINT_RESIDUE_MAX = 20;
// Added to an approach's odds at full taint: Seduce leans on
// corruption, Scare on resentment.
export const TAINT_LEAN = 0.12;

// The voice leaves a host: what he was worn down to stays with it.
// Taint only grows here; a calmer host never washes it out.
export function absorbTaint(taint: TaintShare, disc: TaintShare): void {
  taint.corruption = clamp(Math.max(taint.corruption, disc.corruption), 0, 100);
  taint.resentment = clamp(Math.max(taint.resentment, disc.resentment), 0, 100);
}

// Residue floor for a new host.
export function taintResidue(taint: TaintShare): number {
  return Math.min(TAINT_RESIDUE_MAX, Math.round(TAINT_RESIDUE_SHARE * (taint.corruption + taint.resentment)));
}

// Odds bonus for an approach against a host the tainted voice entered.
export function taintLean(taint: TaintShare | undefined, approach: string): number {
  if (!taint) return 0;
  if (approach === "seduce") return TAINT_LEAN * clamp(taint.corruption, 0, 100) / 100;
  if (approach === "scare") return TAINT_LEAN * clamp(taint.resentment, 0, 100) / 100;
  return 0;
}
