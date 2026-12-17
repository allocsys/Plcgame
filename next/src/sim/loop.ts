import { MAX_CATCH_UP_STEPS, STEP_MS } from "./constants.ts";

// Fixed-step accumulator (plan.md 6.6), as a pure function: the caller owns
// the clock and the leftover accumulator, the sim never reads a clock.
// At most MAX_CATCH_UP_STEPS steps run per frame; excess time is dropped
// rather than spiralling. alpha in [0, 1) is the render interpolation factor.
export interface LoopAdvance {
  steps: number;
  alpha: number;
  accumulatorMs: number;
  droppedMs: number;
}

export function advanceLoop(accumulatorMs: number, elapsedMs: number): LoopAdvance {
  const safeAccumulator = Number.isFinite(accumulatorMs) && accumulatorMs > 0 ? accumulatorMs : 0;
  const safeElapsed = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  let total = safeAccumulator + safeElapsed;
  let steps = Math.floor(total / STEP_MS);
  let droppedMs = 0;
  if (steps > MAX_CATCH_UP_STEPS) {
    droppedMs = total - MAX_CATCH_UP_STEPS * STEP_MS;
    steps = MAX_CATCH_UP_STEPS;
    total = MAX_CATCH_UP_STEPS * STEP_MS;
  }
  const leftover = total - steps * STEP_MS;
  return { steps, alpha: leftover / STEP_MS, accumulatorMs: leftover, droppedMs };
}
