import { MAX_CATCH_UP_STEPS, STEP_MS } from "./constants.ts";

// Fixed-step accumulator (plan.md 6.6), as a pure function: the caller owns
// the clock and the leftover accumulator, the sim never reads a clock.
// At most MAX_CATCH_UP_STEPS steps run per frame; excess time is dropped
// rather than spiralling. alpha in [0, 1) is the render interpolation factor.
//
// scale is the sleep speed-up (plan.md 12.16): elapsed real time counts
// scale times, so more fixed steps run per real second, and the
// catch-up cap scales with it. The step itself never changes.
export interface LoopAdvance {
  steps: number;
  alpha: number;
  accumulatorMs: number;
  droppedMs: number;
}

export function advanceLoop(accumulatorMs: number, elapsedMs: number, scale = 1): LoopAdvance {
  const safeAccumulator = Number.isFinite(accumulatorMs) && accumulatorMs > 0 ? accumulatorMs : 0;
  const safeElapsed = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const capSteps = MAX_CATCH_UP_STEPS * safeScale;
  let total = safeAccumulator + safeElapsed * safeScale;
  let steps = Math.floor(total / STEP_MS);
  let droppedMs = 0;
  if (steps > capSteps) {
    droppedMs = total - capSteps * STEP_MS;
    steps = capSteps;
    total = capSteps * STEP_MS;
  }
  const leftover = total - steps * STEP_MS;
  return { steps, alpha: leftover / STEP_MS, accumulatorMs: leftover, droppedMs };
}
