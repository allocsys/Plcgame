// Sneak approach (todos #2, #6, #7, #8): who counts as sneaking and how the
// shrunken flee radius applies. The boar charge sim test follows #295.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  HUNT_FAIL_SNEAK_XP, XP_FAILURE, skillLevelFromXp,
} from "../../src/rules/actions.ts";
import { SNEAK_LEVEL, sneakFleeShare } from "../../src/rules/animals.ts";
import { isSneaking } from "../../src/sim/sneak.ts";
import type { EntityState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";

const SKILLED = 1_000_000;

function animalOf(state: SimState, species: string): EntityState {
  const found = state.entities.find((e) => e.kind === "animal" && e.species === species);
  assert.ok(found, `seed 7 has a ${species}`);
  return found;
}

function order(state: SimState, target: EntityState, action?: string): void {
  const hero = state.actors[0];
  assert.ok(hero);
  hero.action = null;
  hero.order = action
    ? { kind: "interact", target: target.id, action, x: target.x, y: target.y }
    : { kind: "interact", target: target.id, x: target.x, y: target.y };
}

test("sneaking shrinks the flee radius and needs the sneaking level", () => {
  assert.ok(sneakFleeShare(SNEAK_LEVEL) < 1, "a sneaking hunter spooks prey from less");
  const state = createState(7);
  const deer = animalOf(state, "deer");
  const hero = state.actors[0];
  assert.ok(hero);
  hero.skillXp.sneaking = 0;
  order(state, deer);
  assert.equal(isSneaking(state, hero), false, "a novice runs up");
  hero.skillXp.sneaking = SKILLED;
  assert.equal(isSneaking(state, hero), true, "a skilled hunter creeps");
});

test("three failed hunts teach enough stealth to sneak (todo #16)", () => {
  const slowLearner = 0.65;
  const three = 3 * (XP_FAILURE + HUNT_FAIL_SNEAK_XP) * slowLearner;
  assert.ok(skillLevelFromXp(three) >= SNEAK_LEVEL, "even a slow learner sneaks after 3");
  assert.ok(skillLevelFromXp(XP_FAILURE * 3) < SNEAK_LEVEL, "the base xp alone never did");
  const state = createState(7);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.skillXp.sneaking = three;
  order(state, animalOf(state, "boar"));
  assert.equal(isSneaking(state, hero), true, "a boar tap now creeps");
});

test("only a hunt sneaks: foraging a nest or crabs does not", () => {
  const state = createState(7);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.skillXp.sneaking = SKILLED;
  const bird = animalOf(state, "bird");
  order(state, bird, "forage");
  assert.equal(isSneaking(state, hero), false, "an ordered forage of the nest");
  order(state, bird);
  assert.equal(isSneaking(state, hero), true, "a tap on a bird now hunts it");
  const crab = animalOf(state, "crab");
  order(state, crab);
  assert.equal(isSneaking(state, hero), false, "crabs are foraged, not stalked");
});
