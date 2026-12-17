import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DAY_SECONDS,
  OLD_TICKS_PER_DAY,
  OLD_TICK_SECONDS,
  STEP_HZ,
  STEP_MS,
  STEPS_PER_DAY,
  STEPS_PER_OLD_TICK,
  dayAtStep,
  perStep,
  secondsToSteps,
  stepsToSeconds,
  tickOfDayAtStep,
  ticksToSteps,
} from "../../src/rules/time-scale.ts";

test("time constants match plan.md 12.1", () => {
  assert.equal(STEP_HZ, 20);
  assert.equal(STEP_MS, 50);
  assert.equal(DAY_SECONDS, 900);
  assert.equal(STEPS_PER_DAY, 18000);
  assert.equal(STEPS_PER_DAY, DAY_SECONDS * STEP_HZ);
  assert.equal(OLD_TICKS_PER_DAY, 24);
  assert.equal(STEPS_PER_OLD_TICK, 750);
  assert.equal(OLD_TICK_SECONDS, 37.5);
});

test("per-tick rates rescale per step (plan.md 12.2)", () => {
  assert.equal(perStep(750), 1);
  assert.equal(perStep(1.2), 1.2 / 750);
  // A full old tick of steps applies the whole per-tick rate.
  assert.ok(Math.abs(perStep(1.5) * STEPS_PER_OLD_TICK - 1.5) < 1e-12);
  assert.equal(perStep(0), 0);
});

test("durations in old ticks become durations in steps", () => {
  assert.equal(ticksToSteps(1), 750);
  assert.equal(ticksToSteps(24), STEPS_PER_DAY);
  assert.equal(ticksToSteps(6), 4500); // collapse sleep
});

test("real seconds become steps at 20 Hz", () => {
  assert.equal(secondsToSteps(3), 60);
  assert.equal(secondsToSteps(18), 360);
  assert.equal(stepsToSeconds(60), 3);
  assert.equal(stepsToSeconds(STEPS_PER_DAY), DAY_SECONDS);
});

test("day and tick-of-day derive from the step count", () => {
  assert.equal(dayAtStep(0), 1);
  assert.equal(dayAtStep(STEPS_PER_DAY - 1), 1);
  assert.equal(dayAtStep(STEPS_PER_DAY), 2);
  assert.equal(tickOfDayAtStep(0), 0);
  assert.equal(tickOfDayAtStep(STEPS_PER_OLD_TICK), 1);
  assert.equal(tickOfDayAtStep(STEPS_PER_DAY + STEPS_PER_OLD_TICK * 3), 3);
  assert.equal(tickOfDayAtStep(-STEPS_PER_OLD_TICK), 23);
});
