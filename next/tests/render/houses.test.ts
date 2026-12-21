// Home village houses (plan.md 19, HM-1): scenery read from the layout.
import assert from "node:assert/strict";
import { test } from "node:test";
import { homeHouses, paintHouse, paintTimberHouse } from "../../src/render/houses.ts";
import { genVillage } from "../../src/rules/village-gen.ts";
import { createState } from "../../src/sim/state.ts";
import type { Ctx } from "../../src/render/paint.ts";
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

test("both era looks paint", () => {
  const noop = new Proxy({} as Record<string, unknown>, {
    get: (target, prop) => (prop in target ? target[prop as string] : () => undefined),
    set: () => true,
  }) as unknown as Ctx;
  paintHouse(noop, { x: 0, y: 0 }, 1);
  paintTimberHouse(noop, { x: 0, y: 0 }, 1);
});
