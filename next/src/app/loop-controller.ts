// The frame-loop clock (S1-T7, plan.md 6.6 and 6.10): turns
// requestAnimationFrame timestamps into 0..5 fixed sim steps plus the
// render interpolation alpha, through the sim's pure accumulator. Hiding
// the app pauses the solo game; showing it resumes with no time jump,
// because the clock and accumulator reset on resume instead of catching
// up the hidden minutes. Pure logic over timestamps, so tests drive it
// without a browser.
import { STEP_MS } from "../sim/constants.ts";
import { advanceLoop } from "../sim/loop.ts";

export interface LoopState {
  accumulatorMs: number;
  lastMs: number | null;
  paused: boolean;
  alpha: number;
}

export interface FrameAdvance {
  steps: number;
  alpha: number;
}

export function createLoopState(): LoopState {
  return { accumulatorMs: 0, lastMs: null, paused: false, alpha: 0 };
}

// One animation frame at timestamp nowMs. While paused, or on the first
// frame after start/resume, no steps run and the timestamp only re-arms
// the clock, so a long hidden gap never becomes catch-up steps. scale
// is the all-asleep speed-up (plan.md 12.16): more steps per frame,
// catch-up cap scaled with it.
export function frameAdvance(state: LoopState, nowMs: number, scale = 1): FrameAdvance {
  if (state.paused || state.lastMs === null || !Number.isFinite(nowMs)) {
    state.lastMs = Number.isFinite(nowMs) ? nowMs : state.lastMs;
    return { steps: 0, alpha: state.alpha };
  }
  const elapsed = nowMs - state.lastMs;
  state.lastMs = nowMs;
  const advanced = advanceLoop(state.accumulatorMs, elapsed, scale);
  state.accumulatorMs = advanced.accumulatorMs;
  state.alpha = advanced.alpha;
  return { steps: advanced.steps, alpha: advanced.alpha };
}

export function pauseLoop(state: LoopState): void {
  state.paused = true;
  state.lastMs = null;
  state.accumulatorMs = 0;
  state.alpha = 0;
}

export function resumeLoop(state: LoopState): void {
  state.paused = false;
  state.lastMs = null;
  state.accumulatorMs = 0;
  state.alpha = 0;
}

// Alpha the renderer should use for a frame that ran `steps` steps: the
// accumulator leftover as a fraction of one step (kept for callers that
// track the accumulator themselves).
export function alphaFor(accumulatorMs: number): number {
  return Number.isFinite(accumulatorMs) ? Math.max(0, Math.min(1, accumulatorMs / STEP_MS)) : 0;
}
