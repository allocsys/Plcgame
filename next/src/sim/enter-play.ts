// Direct control is the default (plan.md RW-7). A game that never chose
// enters it on boot; one that was turned off in the menu stays off.
import { HOLD_MAX, HOLD_START } from "../rules/daimon.ts";
import type { SimState } from "./state.ts";

export function enterNewPlay(state: SimState): void {
  if (state.newPlay !== undefined) return;
  state.newPlay = true;
  // An old save keeps its village; the daimon's hold starts from how
  // near the host was to noticing the voice.
  const suspicion = state.actors[0]?.mind.suspicion ?? 0;
  state.daimon ??= { hold: Math.min(HOLD_MAX, Math.max(HOLD_START, Math.round(suspicion))) };
}
