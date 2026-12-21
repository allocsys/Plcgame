// The barge entity and the per-step "nobody left" check. Nothing
// ends the game (plan.md 15, RESCUE-3b).

import { enterDormant } from "./dormant.ts";
import type { SimEvent } from "./events.ts";
import type { EntityState, SimState } from "./state.ts";
import { heroOf, livingParty } from "./state.ts";

export const raftEntity = (state: SimState): EntityState | null =>
  state.entities.find((e) => e.kind === "raft") ?? null;

// Nobody left alive sends the voice dormant (RESCUE-3).
export function updateEscape(state: SimState, events: SimEvent[]): void {
  if (heroOf(state) && livingParty(state).length === 0) enterDormant(state, events);
}
