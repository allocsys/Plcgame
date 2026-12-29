// Village technology ladder rung 1 (plan.md 16): the hoe. A recipe the
// voice can plant (Hunch), reached unaided only late, and a garden gives
// more with one in hand.
import { createIslandState } from "../helpers/island-state.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { HOE_BONUS, gardenYield } from "../../src/rules/buildings.ts";
import { GATED, discoversUnaided, gatedDef } from "../../src/rules/hunch.ts";
import { TOOLS, hasTool } from "../../src/rules/tools.ts";
import { seasonAtStep } from "../../src/rules/weather.ts";
import { notThoughtOf } from "../../src/sim/hunch.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { startColony } from "../../src/sim/colony.ts";
import { allocateId, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function hero(state: SimState): ActorState {
  const actor = state.actors[0];
  assert.ok(actor);
  for (const need of ["hunger", "thirst", "warmth", "energy"] as const) actor.needs[need] = 95;
  return actor;
}

function harvested(withHoe: boolean): { berries: number; hoe: number | undefined } {
  const state = createIslandState(15);
  const actor = hero(state);
  const plot = makeEntity(allocateId(state), "garden", actor.x + 0.2, actor.y);
  plot.plantedStep = state.step;
  plot.doneStep = state.step;
  state.entities.push(plot);
  if (withHoe) actor.tools.hoe = TOOLS.hoe?.uses ?? 1;
  step(state, [{ kind: "craft", actor: actor.id, recipe: "harvest" }]);
  for (let guard = 0; actor.action && guard < 6000; guard++) step(state, []);
  return { berries: actor.inv.berries ?? 0, hoe: actor.tools.hoe };
}

test("hoe: a late gated recipe the host thinks of unaided only after about twelve days", () => {
  assert.ok(gatedDef("hoe"));
  assert.ok(!discoversUnaided("hoe", 0.2, 11));
  assert.ok(discoversUnaided("hoe", 0.2, (GATED.hoe as { day: number }).day));
  const state = createIslandState(3);
  startColony(state);
  const actor = hero(state);
  assert.ok(notThoughtOf(state, actor, "hoe"), "gated for the voice's host");
  actor.mind.known.push("hoe");
  assert.equal(notThoughtOf(state, actor, "hoe"), null);
});

test("hoe: a garden gives HOE_BONUS more portions with one in hand, and it wears", () => {
  const base = harvested(false);
  const better = harvested(true);
  assert.equal(base.berries, gardenYield(seasonAtStep(0)));
  assert.equal(better.berries, base.berries + HOE_BONUS);
  assert.equal(better.hoe, (TOOLS.hoe?.uses ?? 0) - 1, "one use spent");
  assert.ok(hasTool({ hoe: better.hoe as number }, "hoe"));
});
