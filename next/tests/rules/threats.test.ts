// Threat rules (FLOW-5): who guards, who fetches herbs, how much to lay in.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FOOD_TARGET, WOOD_TARGET } from "../../src/rules/camp-goals.ts";
import {
  WINTER_STOCK, bestFighter, bestHealer, foodWanted, isStormCode, stockFactor, woodWanted,
} from "../../src/rules/threats.ts";

const fighter = (id: number, over: Partial<Parameters<typeof bestFighter>[0][number]> = {}) =>
  ({ id, fightLevel: 0, spear: false, bow: false, injury: 0, ...over });

test("the spear-bearer guards; skill breaks the rest", () => {
  assert.equal(bestFighter([fighter(1), fighter(2, { spear: true })]), 2);
  assert.equal(bestFighter([fighter(1, { fightLevel: 2 }), fighter(2, { fightLevel: 4 })]), 2);
  assert.equal(bestFighter([fighter(1, { bow: true }), fighter(2, { spear: true })]), 2);
});

test("equals go to the lower id; the badly hurt never guard", () => {
  assert.equal(bestFighter([fighter(5), fighter(3)]), 3);
  assert.equal(bestFighter([fighter(1, { spear: true, injury: 2 }), fighter(2)]), 2);
  assert.equal(bestFighter([fighter(1, { injury: 3 })]), null);
  assert.equal(bestFighter([]), null);
});

test("the best medic fetches herbs, then a forager, then the lower id", () => {
  const h = (id: number, medicine: number, foraging: number, role: string) =>
    ({ id, medicine, foraging, role });
  assert.equal(bestHealer([h(1, 0, 3, "forager"), h(2, 2, 0, "medic")]), 2);
  assert.equal(bestHealer([h(1, 0, 2, "fisher"), h(2, 0, 2, "forager")]), 2);
  assert.equal(bestHealer([h(4, 1, 1, "fisher"), h(3, 1, 1, "fisher")]), 3);
  assert.equal(bestHealer([]), null);
});

test("autumn and winter lay in half as much again", () => {
  assert.equal(stockFactor("spring"), 1);
  assert.equal(stockFactor("summer"), 1);
  assert.equal(stockFactor("autumn"), WINTER_STOCK);
  assert.equal(stockFactor("winter"), WINTER_STOCK);
  assert.equal(foodWanted("spring", 3), FOOD_TARGET * 3);
  assert.equal(woodWanted("winter", 2), WOOD_TARGET * WINTER_STOCK * 2);
  assert.equal(woodWanted("winter", 0), WOOD_TARGET * WINTER_STOCK, "at least one head");
});

test("only storm and thunder count as a storm", () => {
  assert.ok(isStormCode("storm") && isStormCode("thunder"));
  for (const code of ["clear", "calm", "overcast", "fog", "drizzle", "rain", "heat", "cold"] as const) {
    assert.ok(!isStormCode(code), code);
  }
});
