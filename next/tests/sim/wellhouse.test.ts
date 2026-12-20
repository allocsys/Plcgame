// Village technology ladder rung 6 (plan.md 16): the well-house. It stands
// beside the well, and food carried near it ages a third slower.
import assert from "node:assert/strict";
import { test } from "node:test";
import { COOL_AGE_SHARE, COOL_RANGE, BUILDINGS } from "../../src/rules/buildings.ts";
import { GATED, discoversUnaided, plantable } from "../../src/rules/hunch.ts";
import { ticksToSteps } from "../../src/rules/time-scale.ts";
import { coolShare, nearWell } from "../../src/sim/cool-store.ts";
import { updateSpoilage } from "../../src/sim/inventory.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createVillageState, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function hero(state: SimState): ActorState {
  const actor = state.actors[0] as ActorState;
  actor.needs.hunger = actor.needs.thirst = actor.needs.warmth = actor.needs.energy = 95;
  return actor;
}
const well = (state: SimState) =>
  state.entities.find((e) => e.kind === "site" && e.species === "well");

test("well-house: a late gated recipe that waits on nothing", () => {
  assert.ok(GATED.wellhouse);
  assert.equal(GATED.wellhouse?.after, undefined);
  assert.ok(plantable([]).includes("wellhouse"));
  assert.ok(!discoversUnaided("wellhouse", 0.2, 19));
  assert.ok(discoversUnaided("wellhouse", 0.2, GATED.wellhouse?.day ?? 20));
  assert.equal(BUILDINGS.wellhouse?.max, 1);
});

test("well-house: only beside the well, and then it is built", () => {
  const state = createVillageState(5);
  const actor = hero(state);
  const spot = well(state);
  assert.ok(spot);
  actor.inv.stones = 10;
  actor.inv.planks = 4;
  actor.x = spot.x + 15;
  assert.ok(!nearWell(state, actor));
  step(state, [{ kind: "craft", actor: actor.id, recipe: "wellhouse" }]);
  for (let n = 0; n < 1500; n++) step(state, []);
  assert.ok(!state.entities.some((e) => e.kind === "wellhouse"), "not away from the well");
  actor.x = spot.x + 1;
  actor.y = spot.y;
  assert.ok(nearWell(state, actor));
  step(state, [{ kind: "craft", actor: actor.id, recipe: "wellhouse" }]);
  for (let n = 0; n < 2500; n++) step(state, []);
  assert.equal(state.entities.filter((e) => e.kind === "wellhouse").length, 1, "built beside the well");
});

test("well-house: food near it counts as younger and keeps longer", () => {
  const state = createVillageState(5);
  const actor = hero(state);
  assert.equal(coolShare(state, actor), 1);
  const gone = ticksToSteps(72); // berries rot at this age
  const rotAt = (cool: boolean): number => {
    const s = createVillageState(5);
    const a = hero(s);
    if (cool) s.entities.push(makeEntity(allocateId(s), "wellhouse", a.x, a.y));
    a.inv.berries = 2;
    a.stacks = [{ item: "berries", count: 2, stockedStep: 0 }];
    s.step = Math.ceil(gone * 1.2); // past rotting at full pace, short of it when cooled
    const events: SimEvent[] = [];
    updateSpoilage(s, events);
    return events.filter((e) => e.type === "foodRotted").length;
  };
  assert.equal(rotAt(false), 1, "rots without a well-house");
  assert.equal(rotAt(true), 0, "kept by the cool cellar");
  assert.ok(Math.abs(COOL_AGE_SHARE - 2 / 3) < 1e-9);
  assert.ok(COOL_RANGE >= 8);
});

test("well-house: food carried far from it ages at the usual pace", () => {
  const state = createVillageState(5);
  const actor = hero(state);
  state.entities.push(makeEntity(allocateId(state), "wellhouse", actor.x + COOL_RANGE + 5, actor.y));
  assert.equal(coolShare(state, actor), 1);
});
