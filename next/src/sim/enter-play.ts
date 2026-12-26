// Direct control is how the game plays (plan.md RW-7). Every real game
// enters it on boot, old saves included.
import { HOLD_MAX, HOLD_START } from "../rules/daimon.ts";
import type { SimState } from "./state.ts";

export function enterNewPlay(state: SimState): void {
  if (state.newPlay === true) return;
  state.newPlay = true;
  // An old save keeps its village; the daimon's hold starts from how
  // near the host was to noticing the voice.
  const suspicion = state.actors[0]?.mind.suspicion ?? 0;
  state.daimon ??= { hold: Math.min(HOLD_MAX, Math.max(HOLD_START, Math.round(suspicion))) };
}
