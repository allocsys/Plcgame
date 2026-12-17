// Fixed time constants (plan.md 12.1). One game day is 15 real minutes.
export const STEP_HZ = 20;
export const STEP_MS = 50;
export const DAY_SECONDS = 900;
export const STEPS_PER_DAY = 18000;
// One old-game tick is one game hour (24 ticks a day), so it spans this many steps.
export const STEPS_PER_OLD_TICK = 750;
// Catch-up cap for the frame loop (plan.md 6.6): beyond this, time is dropped.
export const MAX_CATCH_UP_STEPS = 5;
export const STATE_VERSION = 1;
