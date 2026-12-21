// Village technology ladder rung 3 (plan.md 16): ore from the mine, iron
// smelted at a kiln, and the recipe waits on the kiln being known.
import { createIslandState } from "../helpers/island-state.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { GATED_RECIPES, plantable, prerequisiteKnown } from "../../src/rules/hunch.ts";
import { itemDef } from "../../src/rules/items.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { applyHunch } from "../../src/sim/revelation.ts";
import { discoverDaily } from "../../src/sim/hunch.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function hero(state: SimState): ActorState {
  const actor = state.actors[0];
  assert.ok(actor);
  for (const need of ["hunger", "thirst", "warmth", "energy"] as const) actor.needs[need] = 95;
  return actor;
}

function smelt(station: "kiln" | "forge" | null): number {
  const state = createIslandState(15);
  const actor = hero(state);
  actor.inv.ore = 2;
  actor.inv.wood = 2;
  if (station) {
    const built = makeEntity(allocateId(state), station === "kiln" ? "kiln" : "shelter", actor.x + 0.2, actor.y);
    if (station === "forge") built.species = "forge";
    state.entities.push(built);
  }
  step(state, [{ kind: "craft", actor: actor.id, recipe: "iron" }]);
  for (let guard = 0; actor.action && guard < 6000; guard++) step(state, []);
  return actor.inv.iron ?? 0;
}

test("iron: gated behind the kiln, so the voice cannot plant it first", () => {
  assert.ok(GATED_RECIPES.includes("iron"));
  assert.ok(!prerequisiteKnown("iron", []));
  assert.ok(prerequisiteKnown("iron", ["kiln"]));
  assert.ok(!plantable([]).includes("iron"));
  assert.ok(plantable(["kiln"]).includes("iron"));
  assert.ok(prerequisiteKnown("kiln", []), "kiln waits on nothing");
});

test("iron: a Hunch for it is refused until the kiln is known; the daily check follows the ladder", () => {
  const state = createIslandState(3);
  state.heroAuto = true;
  const actor = hero(state);
  const events: SimEvent[] = [];
  applyHunch(state, actor, "iron", events);
  assert.ok(!actor.mind.known.includes("iron"), "no kiln, no iron");
  state.step = 16 * STEPS_PER_DAY;
  discoverDaily(state, actor, events);
  assert.ok(actor.mind.known.includes("kiln"), "the kiln comes first, unaided from day 14");
  assert.ok(!actor.mind.known.includes("iron"), "iron waits for its own day");
  state.step = 18 * STEPS_PER_DAY;
  discoverDaily(state, actor, events);
  assert.ok(actor.mind.known.includes("iron"));
});

test("iron: smelted from ore and wood, only beside the smithy", () => {
  assert.equal(itemDef("iron")?.kiln, true);
  assert.equal(smelt(null), 0);
  assert.equal(smelt("kiln"), 0, "a home kiln is not enough");
  assert.equal(smelt("forge"), 1);
});
