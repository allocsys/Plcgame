import assert from "node:assert/strict";
import { test } from "node:test";
import { HOST_SECONDS } from "../../src/rules/action-times.ts";
import { ACTION_DEFS } from "../../src/rules/actions.ts";
import { startAction } from "../../src/sim/actions.ts";
import { startColony } from "../../src/sim/colony.ts";
import { createIslandState } from "../helpers/island-state.ts";

const drinkSteps = (host: boolean): number => {
  const state = createIslandState(7);
  if (host) startColony(state);
  const hero = host ? state.actors[0]! : { ...state.actors[0]!, id: 999 };
  hero.water.clean = 2;
  const result = startAction(state, hero, "drink", undefined, []);
  assert.ok(result.ok, result.ok ? "" : result.reason);
  return result.action.totalSteps;
};

test("every host time names a real action and is shorter than built", () => {
  for (const [id, seconds] of Object.entries(HOST_SECONDS)) {
    assert.ok(seconds < ACTION_DEFS[id]!.seconds, id);
  }
});

test("the host works at host pace, companions at theirs", () => {
  assert.ok(drinkSteps(true) < drinkSteps(false) / 3);
});
