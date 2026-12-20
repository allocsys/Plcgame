// Escape/endings state (S6-T1 part B), split from state.ts
// for size: seen-signal days, the mirror's last day, a
// milestones and dream/omen memory, and
// the ending once the tale is over (over stops the world;
// the end screen reads ending).

import type { MilestoneState, OmensState } from "../rules/dreams.ts";
import { emptyOmens } from "../rules/dreams.ts";
import type { EndingState } from "../rules/escape.ts";

// Escape and endings (S6-T1 part B): seen-signal days, the
// mirror's last day, milestones and
// dream/omen memory, and the ending once the tale is over
// (over stops the world; the end screen reads ending).
export interface EscapeState {
  signalDays: number[];
  mirrorDay: number;
  milestones: MilestoneState[];
  omens: OmensState;
  ending: EndingState | null;
  over: boolean;
  // A refused raft launch stands until time passes (old raftNo):
  // same ask, same step, same answer, no re-roll farming.
  raftNo: { step: number; actorId: number; key: string; msg: string } | null;
}
export const startEscape = (): EscapeState => ({
  signalDays: [], mirrorDay: 0, milestones: [],
  omens: emptyOmens(), ending: null, over: false, raftNo: null,
});

