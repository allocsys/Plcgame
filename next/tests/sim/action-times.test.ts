import assert from "node:assert/strict";
import { test } from "node:test";
import { DIRECT_SECONDS } from "../../src/rules/action-times.ts";
import { ACTION_DEFS } from "../../src/rules/actions.ts";
import { startAction } from "../../src/sim/actions.ts";
import { createIslandState } from "../helpers/island-state.ts";

const drinkSteps = (newPlay: boolean): number => {
  const state = createIslandState(7);
  state.newPlay = newPlay;
  const hero = state.actors[0]!;
  hero.water.clean = 2;
  const result = startAction(state, hero, "drink", undefined, []);
  assert.ok(result.ok, result.ok ? "" : result.reason);
  return result.action.totalSteps;
};

test("every direct time names a real action and is shorter than built", () => {
  for (const [id, seconds] of Object.entries(DIRECT_SECONDS)) {
    assert.ok(seconds < ACTION_DEFS[id]!.seconds, id);
  }
});

test("new play shortens the hero's work", () => {
  assert.ok(drinkSteps(true) < drinkSteps(false) / 3);
});
