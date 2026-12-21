// Escape/endings state (S6-T1 part B), split from state.ts
// for size: milestones and dream/omen memory, and
// the ending once the tale is over (over stops the world;
// the end screen reads ending).

import type { MilestoneState, OmensState } from "../rules/dreams.ts";
import { emptyOmens } from "../rules/dreams.ts";
import type { EndingState } from "../rules/escape.ts";

// Escape and endings (S6-T1 part B): milestones and
// dream/omen memory, and the ending once the tale is over
// (over stops the world; the end screen reads ending).
export interface EscapeState {
  milestones: MilestoneState[];
  omens: OmensState;
  ending: EndingState | null;
  over: boolean;
}
export const startEscape = (): EscapeState => ({
  milestones: [],
  omens: emptyOmens(), ending: null, over: false,
});

