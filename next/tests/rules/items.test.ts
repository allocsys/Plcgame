import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FIRE_BURN_STEPS,
  FIRE_LEVELS,
  FIRE_TICKS,
  STOKE_STEPS,
  TORCH_STEPS,
  WOOD,
  canStokeFuel,
  stokedFuelSteps,
} from "../../src/rules/fire.ts";
import {
  FOOD,
  ITEMS,
  PERISH,
  POLLUTION,
  RAW,
  RECIPES,
  canBoil,
  canRecipe,
  costMissing,
  foodSickRisk,
  isRottedAge,
  isSpoiledAge,
  recipeMissing,
  recipeNeeds,
  sickRisk,
  waterCap,
} from "../../src/rules/items.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";

test("item table: food gains retuned S3-T6; lifetimes, containers, make costs ported", () => {
  assert.equal(ITEMS.berries?.eat?.gain, 5); // old 10, retuned S3-T6
  assert.equal(ITEMS.cooked?.eat?.gain, 18); // old 40, retuned S3-T6
  assert.equal(ITEMS.stew?.eat?.gain, 28); // old 62, retuned S3-T6
  assert.equal(ITEMS.fish?.eat?.cooksTo, "cooked");
  assert.equal(ITEMS.crab?.eat?.risk, 0.45);
  assert.equal(ITEMS.eggs?.eat?.risk, 0.2);
  assert.deepEqual(ITEMS.fish?.life, { risky: 24, gone: 72 });
  assert.deepEqual(ITEMS.cooked?.life, { risky: 48, gone: 96 });
  assert.equal(ITEMS.dried?.life?.gone, 240);
  assert.equal(ITEMS.flask?.holds, 2);
  assert.equal(ITEMS.pot?.holds, 4);
  assert.equal(ITEMS.shell?.holds, 1);
  assert.equal(ITEMS.shell?.boils, undefined); // a shell cannot boil
  assert.deepEqual(ITEMS.flask?.make, { bamboo: 1, leaves: 1 });
  assert.deepEqual(ITEMS.pot?.make, { stones: 3 });
  assert.equal(ITEMS.bricks?.yields, 2);
  assert.equal(ITEMS.arrows?.bench, true);
  assert.equal(ITEMS.medicine?.mortar, true);
});

test("food lists: eat-first order, raw cooks to cooked, perishables rot", () => {
  assert.equal(FOOD[0], "stew"); // order 0, a proper meal first
  assert.ok(FOOD.indexOf("cooked") < FOOD.indexOf("berries"));
  assert.ok(FOOD.indexOf("berries") < FOOD.indexOf("fish"));
  assert.deepEqual([...RAW].sort(), ["crab", "eggs", "fish", "meat"]);
  assert.ok(PERISH.includes("berries") && PERISH.includes("cooked"));
  assert.ok(!PERISH.includes("wood") && !PERISH.includes("herbs"));
});

test("recipes port the old combined meals and their checks", () => {
  assert.deepEqual(RECIPES.stew?.needs, { meat: 1, berries: 1 });
  assert.equal(RECIPES.trailmix?.fire, false);
  assert.equal(RECIPES.soup?.vessel, true);
  assert.equal(canRecipe({ meat: 1, berries: 1 }, "stew"), true);
  assert.equal(canRecipe({ meat: 1 }, "stew"), false);
  assert.deepEqual(recipeMissing({ meat: 1 }, "stew"), [{ item: "berries", n: 1 }]);
  // Alt recipes pick a set that can be made, else the closest.
  assert.deepEqual(recipeNeeds({ crab: 1, herbs: 1 }, "soup"), { crab: 1, herbs: 1 });
  assert.deepEqual(recipeNeeds({ herbs: 1 }, "soup"), { fish: 1, herbs: 1 });
  assert.equal(recipeNeeds({}, "nope"), null);
  assert.deepEqual(costMissing({ wood: 1 }, { wood: 2, leaves: 2 }), [
    { item: "wood", n: 1 },
    { item: "leaves", n: 2 },
  ]);
});

test("water: pollution table, container capacity, boiling vessels", () => {
  assert.deepEqual({ ...POLLUTION }, { spring: 0, rain: 0.08, lake: 0.25, swamp: 0.55 });
  assert.equal(waterCap({}), 0);
  assert.equal(waterCap({ flask: 1 }), 2);
  assert.equal(waterCap({ flask: 1, pot: 1, shell: 1 }), 7);
  assert.equal(canBoil({ shell: 1 }), false);
  assert.equal(canBoil({ flask: 1 }), true);
  assert.equal(canBoil({ pot: 1 }), true);
});

test("sickness risk: raw base, spoilage adds, cooking skill and health bend it", () => {
  const fresh = 0;
  const old = 24 * STEPS_PER_OLD_TICK; // fish risky age
  assert.equal(foodSickRisk("cooked", fresh, 0, 1), 0);
  assert.equal(foodSickRisk("fish", fresh, 0, 1), 0.4); // RAW_RISK
  assert.equal(foodSickRisk("crab", fresh, 0, 1), 0.45);
  assert.equal(foodSickRisk("eggs", fresh, 0, 1), 0.2);
  // Past the risky age, SPOIL_RISK rides on top.
  assert.ok(Math.abs(foodSickRisk("fish", old, 0, 1) - 0.65) < 1e-9);
  assert.ok(Math.abs(foodSickRisk("cooked", 48 * STEPS_PER_OLD_TICK, 0, 1) - 0.25) < 1e-9);
  // Cooking skill cleans it up, floored at 40% of base.
  assert.ok(foodSickRisk("fish", fresh, 5, 1) < 0.4);
  assert.ok(Math.abs(foodSickRisk("fish", fresh, 10, 1) - 0.16) < 1e-9);
  // Run down (hp under half) is worse; never above MAX_SICK.
  assert.ok(foodSickRisk("fish", fresh, 0, 0.4) > 0.4);
  assert.equal(sickRisk(2, 0.4), 0.9);
});

test("spoilage ages rescale from old ticks: risky and gone boundaries", () => {
  const day = 24 * STEPS_PER_OLD_TICK;
  assert.equal(isSpoiledAge("fish", day - 1), false);
  assert.equal(isSpoiledAge("fish", day), true);
  assert.equal(isSpoiledAge("berries", 100 * day), false); // no risky age
  assert.equal(isRottedAge("berries", 3 * day - 1), false);
  assert.equal(isRottedAge("berries", 3 * day), true);
  assert.equal(isRottedAge("cooked", 4 * day), true);
  assert.equal(isRottedAge("dried", 10 * day), true);
  assert.equal(isRottedAge("wood", 1000 * day), false);
});

test("fire numbers: costs ported, burn/stoke retuned S3-T6, rescaled", () => {
  assert.deepEqual({ ...WOOD }, { fire: 2, shelter: 4, signal: 10, spear: 1, stoke: 1, rack: 4 });
  assert.equal(FIRE_TICKS, 8); // old 20, retuned S3-T6
  assert.equal(FIRE_BURN_STEPS, FIRE_TICKS * STEPS_PER_OLD_TICK);
  assert.equal(STOKE_STEPS, 4 * STEPS_PER_OLD_TICK); // old 10, retuned S3-T6
  assert.equal(TORCH_STEPS, 10 * STEPS_PER_OLD_TICK);
  assert.equal(FIRE_LEVELS[0]?.ticks, FIRE_TICKS);
  assert.equal(FIRE_LEVELS[1]?.ticks, 12); // stone firepit, with buildings
  // Stoke adds STOKE_TICKS, never past a full fire; a fire with fewer
  // than cap - STOKE_SPILL_TICKS left is worth a log, a fuller one is not.
  assert.equal(stokedFuelSteps(0), STOKE_STEPS);
  assert.equal(stokedFuelSteps(FIRE_BURN_STEPS - 1), FIRE_BURN_STEPS);
  assert.equal(canStokeFuel(FIRE_BURN_STEPS), false);
  assert.equal(canStokeFuel((FIRE_TICKS - 2) * STEPS_PER_OLD_TICK), false);
  assert.equal(canStokeFuel((FIRE_TICKS - 3) * STEPS_PER_OLD_TICK), true);
});
