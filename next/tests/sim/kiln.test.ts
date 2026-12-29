// Village technology ladder rung 2 (plan.md 16): the kiln. A gated
// building the voice can plant, reached unaided only late, and clay
// fired standing at it gives twice the bricks.
import { startColony } from "../../src/sim/colony.ts";
import { createIslandState } from "../helpers/island-state.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { BUILDINGS, BUILDING_KINDS, KILN_BRICK_MULT } from "../../src/rules/buildings.ts";
import { GATED, discoversUnaided, gatedDef } from "../../src/rules/hunch.ts";
import { itemDef } from "../../src/rules/items.ts";
import { notThoughtOf } from "../../src/sim/hunch.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function hero(state: SimState): ActorState {
  const actor = state.actors[0];
  assert.ok(actor);
  for (const need of ["hunger", "thirst", "warmth", "energy"] as const) actor.needs[need] = 95;
  return actor;
}

function fired(withKiln: boolean): number {
  const state = createIslandState(15);
  const actor = hero(state);
  actor.inv.clay = 2;
  if (withKiln) state.entities.push(makeEntity(allocateId(state), "kiln", actor.x + 0.2, actor.y));
  step(state, [{ kind: "craft", actor: actor.id, recipe: "bricks" }]);
  for (let guard = 0; actor.action && guard < 6000; guard++) step(state, []);
  return actor.inv.bricks ?? 0;
}

test("kiln: a building with a recipe, a kind and a late unaided day", () => {
  assert.ok(BUILDINGS.kiln);
  assert.ok(BUILDING_KINDS.includes("kiln"));
  assert.ok(gatedDef("kiln"));
  assert.ok(!discoversUnaided("kiln", 0.2, 13));
  assert.ok(discoversUnaided("kiln", 0.2, (GATED.kiln as { day: number }).day));
});

test("kiln: gated for the voice's host until he thinks of it", () => {
  const state = createIslandState(3);
  startColony(state);
  const actor = hero(state);
  assert.ok(notThoughtOf(state, actor, "kiln"));
  actor.mind.known.push("kiln");
  assert.equal(notThoughtOf(state, actor, "kiln"), null);
});

test("kiln: bricks made at one come out KILN_BRICK_MULT times over", () => {
  const plain = fired(false);
  assert.equal(plain, itemDef("bricks")?.yields ?? 1);
  assert.equal(fired(true), plain * KILN_BRICK_MULT);
});
