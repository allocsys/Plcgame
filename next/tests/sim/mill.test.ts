// Village technology ladder rung 5 (plan.md 16): the mill. It waits on the hoe,
// grinds grain to flour (twice as much), flour bakes to bread, and a mill lets a
// hoe-holder with seed grain sow grain in the garden plots.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BUILDINGS, GRAIN_YIELD_SHARE, HOE_BONUS, PLANT_GRAIN, gardenYield } from "../../src/rules/buildings.ts";
import { GATED, discoversUnaided, gatedDef } from "../../src/rules/hunch.ts";
import { ITEMS, RECIPES, isFood } from "../../src/rules/items.ts";
import { TOOLS } from "../../src/rules/tools.ts";
import { seasonAtStep } from "../../src/rules/weather.ts";
import { START_PACK } from "../../src/rules/household.ts";
import { cropOf, sowsGrain } from "../../src/sim/grain.ts";
import { notThoughtOf } from "../../src/sim/hunch.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { startColony } from "../../src/sim/colony.ts";
import { allocateId, createVillageState, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function hero(state: SimState): ActorState {
  const actor = state.actors[0] as ActorState;
  actor.needs.hunger = actor.needs.thirst = actor.needs.warmth = actor.needs.energy = 95;
  return actor;
}
function run(state: SimState, actor: ActorState, recipe: string): void {
  step(state, [{ kind: "craft", actor: actor.id, recipe }]);
  for (let guard = 0; actor.action && guard < 6000; guard++) step(state, []);
}
function withPlot(state: SimState, actor: ActorState) {
  const plot = makeEntity(allocateId(state), "garden", actor.x + 0.2, actor.y);
  state.entities.push(plot);
  return plot;
}
function withMill(state: SimState, actor: ActorState): void {
  state.entities.push(makeEntity(allocateId(state), "mill", actor.x, actor.y));
}

test("mill: gated after the hoe, late, one allowed", () => {
  assert.equal(gatedDef("mill")?.after, "hoe");
  assert.ok(!discoversUnaided("mill", 0.2, 15));
  assert.ok(discoversUnaided("mill", 0.2, (GATED.mill as { day: number }).day));
  assert.equal(BUILDINGS.mill?.max, 1);
  const state = createVillageState(3);
  startColony(state);
  const actor = hero(state);
  assert.ok(notThoughtOf(state, actor, "mill"), "gated for the voice's host");
});

test("mill: item chain grain to flour to bread, only bread and not grain is food", () => {
  assert.ok(!isFood("grain"));
  assert.ok(!isFood("flour"));
  assert.ok(isFood("bread"));
  assert.equal(ITEMS.flour?.mill, true);
  assert.ok(RECIPES.bread?.needs?.flour);
  const bread = ITEMS.bread?.eat;
  assert.ok((bread?.gain ?? 0) > (ITEMS.cooked?.eat?.gain ?? 99), "bread beats cooked food");
  assert.ok((bread?.wellFed ?? 0) > 0);
  assert.ok((START_PACK.grain ?? 0) >= PLANT_GRAIN, "a household has one sowing of seed grain");
});

test("mill: building it needs a place to stand and the stones and planks", () => {
  const state = createVillageState(5);
  const actor = hero(state);
  actor.inv.stones = 8;
  actor.inv.planks = 2;
  run(state, actor, "mill");
  assert.equal(state.entities.filter((e) => e.kind === "mill").length, 1);
  assert.equal(actor.inv.stones ?? 0, 0);
  assert.equal(actor.inv.planks ?? 0, 0);
});

test("mill: flour is only ground at a mill, and twice as much as the grain taken", () => {
  const state = createVillageState(5);
  const actor = hero(state);
  actor.inv.grain = 4;
  run(state, actor, "flour");
  assert.equal(actor.inv.flour ?? 0, 0, "no mill, no flour");
  assert.equal(actor.inv.grain, 4);
  withMill(state, actor);
  run(state, actor, "flour");
  assert.equal(actor.inv.flour, 2);
  assert.equal(actor.inv.grain, 2);
});

test("mill: bread bakes from two flour at a fire", () => {
  const state = createVillageState(5);
  const actor = hero(state);
  actor.inv.flour = 2;
  const fire = makeEntity(allocateId(state), "campfire", actor.x + 0.3, actor.y);
  fire.lit = true;
  fire.fuelSteps = 9000;
  state.entities.push(fire);
  run(state, actor, "bread");
  assert.equal(actor.inv.flour ?? 0, 0);
  assert.equal(actor.inv.bread, 1);
});

test("mill: grain is sown only with a mill, a hoe and seed, else berries as before", () => {
  const state = createVillageState(5);
  const actor = hero(state);
  actor.inv.grain = PLANT_GRAIN;
  actor.inv.berries = 2;
  assert.ok(!sowsGrain(state, actor), "no mill, no hoe");
  withMill(state, actor);
  assert.ok(!sowsGrain(state, actor), "no hoe");
  actor.tools.hoe = TOOLS.hoe?.uses ?? 1;
  assert.ok(sowsGrain(state, actor));
  const plot = withPlot(state, actor);
  run(state, actor, "plant");
  assert.equal(cropOf(plot), "grain");
  assert.equal(actor.inv.grain ?? 0, 0);
  assert.equal(actor.inv.berries, 2, "berries untouched");
  assert.ok(plot.plantedStep >= 0);
  const days = (plot.doneStep - plot.plantedStep) / 18000;
  assert.ok(days > 3.5 && days < 4.5, "about four days");
});

test("mill: a ripe grain plot reaps grain, plot returns to bare, berries still work", () => {
  const state = createVillageState(5);
  const actor = hero(state);
  actor.tools.hoe = TOOLS.hoe?.uses ?? 1;
  const plot = withPlot(state, actor);
  plot.item = "grain";
  plot.plantedStep = state.step;
  plot.doneStep = state.step;
  run(state, actor, "harvest");
  const expect = Math.max(1, Math.round(gardenYield(seasonAtStep(0)) * GRAIN_YIELD_SHARE)) + HOE_BONUS;
  assert.equal(actor.inv.grain, expect);
  assert.equal(plot.plantedStep, -1);
  assert.equal(plot.item, null);
  actor.inv.berries = 2;
  const noMill = createVillageState(5);
  const other = hero(noMill);
  other.inv.berries = 2;
  other.inv.grain = 2;
  other.tools.hoe = 10;
  const bare = withPlot(noMill, other);
  run(noMill, other, "plant");
  assert.equal(cropOf(bare), "berries", "no mill, so berries");
});
