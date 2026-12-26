// The first day's asks and its saved state (plan.md section 9). Pure data.
export const FIRST_ASKS = ["move", "chop", "fire", "eat", "sleep"] as const;
export type FirstAsk = (typeof FIRST_ASKS)[number];

export interface FirstDay {
  ask: number; // index into FIRST_ASKS; past the end once all are done
  said: number; // the last ask spoken aloud, -1 before the first
  x: number; // where he stood when it began
  y: number;
  wood: number; // what he carried then
  hunger: number; // last step's, to see a meal
  spoke: boolean; // the daimon has said its first words
}
