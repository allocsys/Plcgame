// Escape state (S6-T1 part B), split from state.ts for size:
// milestones and dream/omen memory.

import type { MilestoneState, OmensState } from "../rules/dreams.ts";
import { emptyOmens } from "../rules/dreams.ts";

export interface EscapeState {
  milestones: MilestoneState[];
  omens: OmensState;
}
export const startEscape = (): EscapeState => ({
  milestones: [],
  omens: emptyOmens(),
});
