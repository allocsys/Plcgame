// Time scale (plan.md 12.1, 12.2): the one place old-game ticks convert to
// real-time sim steps. The old game has 24 ticks a day and one old tick is
// one game hour; a game day is 15 real minutes, so one old tick spans 750
// steps at 20 steps a second.
//
// Anything the old code expresses per tick as a game-hour rate (need drain,
// regrowth, spoilage life, fire burn time, wetness, weather change,
// conditions) converts as perStep = perTick / STEPS_PER_OLD_TICK, and
// durations in steps as ticks * STEPS_PER_OLD_TICK. Action durations (how
// long an actor spends working) are NOT converted this way; they are set for
// the new game in rules/actions.ts (plan.md 12.5).

export const STEP_HZ = 20;
export const STEP_MS = 50;
export const DAY_SECONDS = 900;
export const STEPS_PER_DAY = DAY_SECONDS * STEP_HZ; // 18000

export const OLD_TICKS_PER_DAY = 24;
export const STEPS_PER_OLD_TICK = STEPS_PER_DAY / OLD_TICKS_PER_DAY; // 750
// One game hour in real seconds: 900 / 24 = 37.5.
export const OLD_TICK_SECONDS = DAY_SECONDS / OLD_TICKS_PER_DAY;

// A per-old-tick rate (per game hour) as a per-step rate.
export function perStep(perTick: number): number {
  return perTick / STEPS_PER_OLD_TICK;
}

// A duration in old ticks as a duration in steps.
export function ticksToSteps(ticks: number): number {
  return ticks * STEPS_PER_OLD_TICK;
}

// A duration in real seconds as a duration in steps (action durations).
export function secondsToSteps(seconds: number): number {
  return Math.round(seconds * STEP_HZ);
}

// Steps as real seconds.
export function stepsToSeconds(steps: number): number {
  return steps / STEP_HZ;
}

// Whole game days elapsed at a step count, day 1 first (old dayNum).
export function dayAtStep(step: number): number {
  return Math.floor(Math.max(0, step) / STEPS_PER_DAY) + 1;
}

// Position in the game day in old ticks (game hours since dawn), fractional.
export function tickOfDayAtStep(step: number): number {
  const inDay = ((step % STEPS_PER_DAY) + STEPS_PER_DAY) % STEPS_PER_DAY;
  return inDay / STEPS_PER_OLD_TICK;
}

// Sleep speed-up (plan.md 12.16): while every living character is
// asleep, time runs this many times faster -- more sim steps per real
// second, never longer steps, so the sim stays deterministic.
export const SLEEP_TIME_SCALE = 8;
