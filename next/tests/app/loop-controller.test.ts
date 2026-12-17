// Frame-loop clock and lifecycle pause (S1-T7, plan.md 6.10): hidden
// pauses the solo game, showing resumes with no time jump.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alphaFor, createLoopState, frameAdvance, pauseLoop, resumeLoop,
} from "../../src/app/loop-controller.ts";

test("steady 50ms frames run one step each with alpha near zero", () => {
  const loop = createLoopState();
  assert.deepEqual(frameAdvance(loop, 1000), { steps: 0, alpha: 0 }); // first frame arms the clock
  for (let n = 1; n <= 10; n++) {
    const frame = frameAdvance(loop, 1000 + n * 50);
    assert.equal(frame.steps, 1);
    assert.ok(frame.alpha < 0.01);
  }
});

test("a fast display runs 0 or 1 steps and alpha grows between steps", () => {
  const loop = createLoopState();
  frameAdvance(loop, 0);
  const a = frameAdvance(loop, 16);
  assert.equal(a.steps, 0);
  assert.ok(Math.abs(a.alpha - 16 / 50) < 1e-9);
  const b = frameAdvance(loop, 33);
  assert.equal(b.steps, 0);
  const c = frameAdvance(loop, 50);
  assert.equal(c.steps, 1);
  assert.ok(c.alpha < 0.01);
});

test("a long frame is capped at 5 catch-up steps, excess time dropped", () => {
  const loop = createLoopState();
  frameAdvance(loop, 0);
  const frame = frameAdvance(loop, 60_000);
  assert.equal(frame.steps, 5);
  const next = frameAdvance(loop, 60_050);
  assert.equal(next.steps, 1, "no spiral after the cap");
});

test("hidden pauses and showing resumes with no time jump", () => {
  const loop = createLoopState();
  frameAdvance(loop, 0);
  frameAdvance(loop, 50);
  pauseLoop(loop);
  // Frames while hidden (or no frames at all) advance nothing.
  assert.equal(frameAdvance(loop, 10_000).steps, 0);
  resumeLoop(loop);
  // The first frame back only re-arms the clock: the hidden minutes do
  // not become catch-up steps, and the accumulator was reset.
  assert.deepEqual(frameAdvance(loop, 600_000), { steps: 0, alpha: 0 });
  assert.equal(frameAdvance(loop, 600_050).steps, 1);
  assert.equal(loop.accumulatorMs, 0);
});

test("pausing mid-step drops the partial step instead of banking it", () => {
  const loop = createLoopState();
  frameAdvance(loop, 0);
  frameAdvance(loop, 40); // 40ms banked, no step yet
  pauseLoop(loop);
  resumeLoop(loop);
  frameAdvance(loop, 1000);
  const frame = frameAdvance(loop, 1016);
  assert.equal(frame.steps, 0, "the pre-pause 40ms is gone");
  assert.ok(Math.abs(frame.alpha - 16 / 50) < 1e-9);
});

test("alphaFor clamps the accumulator fraction", () => {
  assert.equal(alphaFor(0), 0);
  assert.equal(alphaFor(25), 0.5);
  assert.equal(alphaFor(500), 1);
  assert.equal(alphaFor(Number.NaN), 0);
});
