// The daimon's saved state (plan.md section 7). Present only in new play.
import { HOLD_FLOOR, HOLD_MAX, HOLD_START, type Daimon, type OfferKind } from "../rules/daimon.ts";
import type { ActorState, SimState } from "./state.ts";

export type { Daimon };

export const daimonOf = (state: SimState): Daimon => (state.daimon ??= { hold: HOLD_START });

export const boosted = (state: SimState, actor: ActorState, kind: OfferKind): boolean =>
  state.newPlay === true && actor === state.actors[0] &&
  state.daimon?.boost?.kind === kind && state.step < state.daimon.boost.until;

// Save backfill: an offer, a boost or a slip does not outlive the session.
export function cleanDaimon(value: unknown): Daimon | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const daimon: Daimon = { hold: Math.min(HOLD_MAX, Math.max(HOLD_FLOOR, num(raw.hold) ?? HOLD_START)) };
  for (const key of ["offerAt", "urgentDay", "refused", "quietUntil", "slipAt", "slept"] as const) {
    const n = num(raw[key]);
    if (n !== undefined) daimon[key] = n;
  }
  return daimon;
}
