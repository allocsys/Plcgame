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

// Movement (plan.md 12.4). Speeds are tiles per second on cost-1 ground;
// slow terrain scales them through the terrain speed multiplier.
export const HERO_SPEED = 2.0;
export const COMPANION_SPEED = 1.9;
// Close enough to a move target to count as arrived.
export const ARRIVAL_TOLERANCE = 0.1;
// How close an actor must be to a thing to act on it (used from Slice 2).
export const INTERACT_REACH = 0.9;
// Pathfinding budget: at most this many A* node expansions per sim step,
// shared by all actors; longer searches continue on the next step.
export const PATH_EXPANSION_BUDGET = 2000;
