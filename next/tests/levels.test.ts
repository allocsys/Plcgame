import test from "node:test";
import assert from "node:assert/strict";
import { chopShare, levelFor, perkOffer, xpForLevel } from "../src/rules/levels.ts";
import { STEPS_PER_DAY } from "../src/rules/time-scale.ts";
import type { SimEvent } from "../src/sim/events.ts";
import { applyPerk, cleanGrowth, updateLevels } from "../src/sim/levels.ts";
import { createState } from "../src/sim/state.ts";

function game() {
  const state = createState(1);
  state.newPlay = true;
  state.step = 1;
  return { state, hero: state.actors[0]! };
}

test("levels cap at 10", () => {
  assert.equal(levelFor(0), 1);
  assert.equal(levelFor(xpForLevel(2)), 2);
  assert.equal(levelFor(100_000), 10);
});

test("a new craft counts once, a build and a new day each time", () => {
  const { state, hero } = game();
  const done = (action: string, item?: string): SimEvent =>
    ({ type: "actionCompleted", actor: hero.id, action, target: null, ...(item ? { item } : {}) });
  updateLevels(state, [done("make", "torch")]);
  updateLevels(state, [done("make", "torch")]);
  assert.equal(hero.growth!.xp, 10);
  updateLevels(state, [done("chest")]);
  state.step = STEPS_PER_DAY;
  updateLevels(state, []);
  assert.equal(hero.growth!.xp, 45);
});

test("a level owes one pick of two", () => {
  const { state, hero } = game();
  assert.ok(applyPerk(state, hero, "chop", []));
  hero.growth = { xp: xpForLevel(2), perks: [], made: [] };
  assert.deepEqual(perkOffer(hero.growth), ["chop", "slot"]);
  assert.equal(applyPerk(state, hero, "chop", []), null);
  assert.equal(perkOffer(hero.growth), null);
  assert.ok(chopShare(hero.growth, "chop") < 1);
  assert.deepEqual(cleanGrowth({ xp: 5, perks: ["chop", "junk"], made: 3 }), { xp: 5, perks: ["chop"], made: [] });
});
