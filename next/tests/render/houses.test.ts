// Home village houses (plan.md 19, HM-1): scenery read from the layout.
import assert from "node:assert/strict";
import { test } from "node:test";
import { homeHouses } from "../../src/render/houses.ts";
import { genVillage } from "../../src/rules/village-gen.ts";
import { createState } from "../../src/sim/state.ts";
import { createIslandState } from "../helpers/island-state.ts";

test("the home village shows every house of its layout", () => {
  const state = createState(7);
  const made = genVillage(state.seed, state.world.width, state.world.height);
  assert.deepEqual(homeHouses(state), made.layout.houses);
  assert.ok(homeHouses(state).length >= 5);
});

test("another map shows none", () => {
  assert.equal(homeHouses(createIslandState(7)).length, 0);
});
