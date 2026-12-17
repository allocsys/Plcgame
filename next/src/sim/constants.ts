// Sim constants. Fixed time constants live in rules/time-scale.ts (plan.md
// 12.1, 12.2) and are re-exported here so sim code has one import site.
export {
  DAY_SECONDS,
  OLD_TICKS_PER_DAY,
  OLD_TICK_SECONDS,
  STEP_HZ,
  STEP_MS,
  STEPS_PER_DAY,
  STEPS_PER_OLD_TICK,
} from "../rules/time-scale.ts";

// Catch-up cap for the frame loop (plan.md 6.6): beyond this, time is dropped.
export const MAX_CATCH_UP_STEPS = 5;
export const STATE_VERSION = 1;

// Movement (plan.md 12.4). Speeds are tiles per second on cost-1 ground;
// slow terrain scales them through the terrain speed multiplier.
export const HERO_SPEED = 2.0;
export const COMPANION_SPEED = 1.9;
// Close enough to a move target to count as arrived.
export const ARRIVAL_TOLERANCE = 0.1;
// How close an actor must be to a thing to act on it (per kind in
// rules/entities.ts; shore water is acted on from the bank).
export { INTERACT_REACH, WATER_REACH } from "../rules/entities.ts";
// Pathfinding budget: at most this many A* node expansions per sim step,
// shared by all actors; longer searches continue on the next step.
export const PATH_EXPANSION_BUDGET = 2000;
