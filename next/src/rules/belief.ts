// Belief (E-2): what a witness makes of the odd things around the
// host. Two counters, not one suspicion meter: Mundane (explained
// away — a bird, a lie believed, an ordinary day) against Uncanny
// (a takeover seen, a tell, a sign at night). The net decides the
// stance; gossip carries Uncanny to whoever stands near. Leaf:
// numbers in, answers out; the sim owns the effects. Deterministic.
import type { Witness } from "./daimon.ts";

export const BELIEF_CAP = 12; // each counter stops here
export const BELIEF_ASK_NET = 3; // net Uncanny that asks (SIGNS_ASK)
export const BELIEF_SETTLED_NET = -2; // net Mundane that settles it
export const BELIEF_LIE_MUNDANE = 2; // a lie believed explains a lot
export const BELIEF_TRUTH_UNCANNY = 2; // the truth told confirms it
export const GOSSIP_RANGE = 6; // tiles a story carries across
export const GOSSIP_MIN_NET = 2; // net Uncanny before they talk
export const GOSSIP_UNCANNY = 1; // what hearing it adds
export const GOSSIP_SIGNS_CAP = 3; // gossip alone never distances

export type BeliefStance = "mundane" | "torn" | "uncanny";

export interface Belief {
  mundane: number;
  uncanny: number;
  net: number; // uncanny - mundane
  stance: BeliefStance;
}

const clampCount = (n: number | undefined): number =>
  Math.min(BELIEF_CAP, Math.max(0, Math.floor(n ?? 0)));

// Read a witness's counters; absent fields (old saves) read as the
// signs they already had, all Uncanny, none explained yet.
export function beliefOf(w: Witness | undefined): Belief {
  const mundane = clampCount(w?.mundane);
  const uncanny = clampCount(w?.uncanny ?? w?.signs);
  const net = uncanny - mundane;
  const stance: BeliefStance =
    net >= BELIEF_ASK_NET ? "uncanny" : net <= BELIEF_SETTLED_NET ? "mundane" : "torn";
  return { mundane, uncanny, net, stance };
}

// Counters start at creation (witnessOf) or load backfill
// (cleanDaimon); absent here means zero, never signs again.
export function addMundane(w: Witness, by = 1): Belief {
  w.mundane = clampCount((w.mundane ?? 0) + by);
  return beliefOf(w);
}

export function addUncanny(w: Witness, by = 1): Belief {
  w.uncanny = clampCount((w.uncanny ?? 0) + by);
  return beliefOf(w);
}

// Whether this witness talks today: convinced enough, not already
// told the truth (they watch instead), and not yet gossiped today.
export function willGossip(w: Witness | undefined, day: number): boolean {
  return !!w && !w.told && w.gossipDay !== day && beliefOf(w).net >= GOSSIP_MIN_NET;
}
