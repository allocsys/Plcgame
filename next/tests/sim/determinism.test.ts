import assert from "node:assert/strict";
import { test } from "node:test";
import type { Command } from "../../src/sim/commands.ts";
import { hashState } from "../../src/sim/hash.ts";
import { advanceLoop } from "../../src/sim/loop.ts";
import type { SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const TOTAL_STEPS = 400;
const SEED = 123456789;

// Commands keyed by the step they apply at, so frame schedule cannot change
// which step a command lands on.
function commandsAt(state: SimState, stepIndex: number): Command[] {
  const hero = state.players[0]?.actorId ?? 0;
  switch (stepIndex) {
    case 0:
      return [{ kind: "moveTo", actor: hero, x: 10.5, y: 4.25 }];
    case 50:
      return [{ kind: "say", actor: hero, text: "land" }];
    case 120:
      return [{ kind: "moveTo", actor: hero, x: -3, y: 8 }];
    case 200:
      return [{ kind: "craft", actor: hero, recipe: "campfire" }];
    case 300:
      return [{ kind: "stop", actor: hero }];
    default:
      return [];
  }
}

// Runs frames of the given durations (cycling) until TOTAL_STEPS sim steps
// have run. Long frames hit the catch-up cap and drop time, so an irregular
// schedule needs more frames to reach the same step count.
function runSchedule(frameMs: number[], reloadAtStep: number | null): SimState {
  let state = createState(SEED);
  let accumulatorMs = 0;
  let frame = 0;
  while (state.step < TOTAL_STEPS) {
    const elapsed = frameMs[frame % frameMs.length] ?? 50;
    frame += 1;
    const advance = advanceLoop(accumulatorMs, elapsed);
    accumulatorMs = advance.accumulatorMs;
    for (let i = 0; i < advance.steps && state.step < TOTAL_STEPS; i++) {
      step(state, commandsAt(state, state.step));
      if (reloadAtStep !== null && state.step === reloadAtStep) {
        state = JSON.parse(JSON.stringify(state)) as SimState;
      }
    }
    if (frame > 100000) throw new Error("schedule never reached the step target");
  }
  return state;
}

test("same seed and commands give equal hashes on steady and irregular schedules", () => {
  const steady = runSchedule([50], null);
  const irregular = runSchedule([16, 17, 33, 7, 100, 250, 1000, 41], null);
  assert.equal(steady.step, TOTAL_STEPS);
  assert.equal(irregular.step, TOTAL_STEPS);
  assert.equal(hashState(irregular), hashState(steady));
  assert.deepEqual(irregular, steady);
});

test("save and reload in the middle does not change the end state", () => {
  const plain = runSchedule([50], null);
  const reloaded = runSchedule([16, 33, 100], 200);
  assert.equal(hashState(reloaded), hashState(plain));
});

test("a different seed or command stream gives a different hash", () => {
  const base = createState(SEED);
  const otherSeed = createState(SEED + 1);
  assert.notEqual(hashState(otherSeed), hashState(base));
  const hero = base.players[0]?.actorId ?? 0;
  step(base, [{ kind: "moveTo", actor: hero, x: 1, y: 2 }]);
  step(otherSeed, []);
  assert.notEqual(hashState(otherSeed), hashState(base));
});
