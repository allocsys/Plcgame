// The season's ambition (plan.md 21, FEEL-GOAL).
import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { GOAL_DAYS, GOAL_WOOD, updateGoal } from "../../src/sim/goal.ts";
import { startColony } from "../../src/sim/colony.ts";
import { createState } from "../../src/sim/state.ts";

function started(): ReturnType<typeof createState> {
  const state = createState(7);
  startColony(state);
  updateGoal(state, []);
  return state;
}

test("a real game gets a deadline, a bare sim does not", () => {
  const bare = createState(7);
  updateGoal(bare, []);
  assert.equal(bare.goal, undefined);
  assert.equal(started().goal?.due, GOAL_DAYS * STEPS_PER_DAY);
});

test("enough wood meets it, an empty pile misses it", () => {
  const met = started();
  met.actors[0]!.inv.wood = GOAL_WOOD;
  updateGoal(met, []);
  assert.equal(met.goal?.result, "met");

  const missed = started();
  const mood = missed.actors[0]!.mood;
  missed.step = missed.goal!.due;
  updateGoal(missed, []);
  assert.equal(missed.goal?.result, "missed");
  assert.ok(missed.actors[0]!.mood < mood);
});
