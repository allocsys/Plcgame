// First-day pacing and the tutorial nudge (plan.md section 12 Q5,
// roadmap P8). Only a fresh game the app starts is "guided": for its
// first game day suspicion and strain build slowly, easing back to
// normal, and the first thought the player plants is always taken
// (no strain, no suspicion) so nudging is learned without a penalty.
// Saves, scenarios and tests are unguided. A leaf: numbers and pure
// formulas only, no RNG.
import { STEPS_PER_DAY, ticksToSteps } from "./time-scale.ts";

export const GRACE_STEPS = STEPS_PER_DAY; // the easing lasts the first game day
export const GRACE_FLOOR = 0.5; // what suspicion and strain cost at the very start

// The steps (from the start of the run) a still-untaught player is
// reminded that thoughts can be planted: an hour in, and five hours in.
export const HINT_STEPS: readonly number[] = [ticksToSteps(1), ticksToSteps(5)];
export const HINT_TEXT: readonly string[] = [
  "A thought stirs in the back of his mind. Tap something, and he may take it for his own.",
  "Nothing yet. Tap a place or a thing to put a thought in his head.",
];
export const LESSON_DONE = "That one landed. Every thought costs him a little: watch his head, and be sparing.";

// How much of the normal suspicion and strain a nudge costs now: half
// at the start, rising evenly to full by the end of the first day.
// An unguided run always pays in full.
export function paceFactor(guided: boolean, step: number): number {
  if (!guided || !Number.isFinite(step) || step >= GRACE_STEPS) return 1;
  return GRACE_FLOOR + (1 - GRACE_FLOOR) * (Math.max(0, step) / GRACE_STEPS);
}

// The tutorial nudge is waiting: a guided run whose player has not yet
// planted a thought that landed.
export const lessonPending = (guided: boolean, taught: boolean): boolean => guided && !taught;
