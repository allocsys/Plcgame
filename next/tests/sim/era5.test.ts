// ERA-5 (plan.md 17): what the second era changes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PARTY_CAP, arrivalChance } from "../../src/rules/companions.ts";
import { eraArrivalShare, fadedTaint } from "../../src/rules/era.ts";
import { GATED, eraReached, plantable } from "../../src/rules/hunch.ts";
import { HOE_BONUS, PLOUGH_BONUS } from "../../src/rules/buildings.ts";
import { TOOLS } from "../../src/rules/tools.ts";
import { countGeneration } from "../../src/sim/era.ts";
import { discoverDaily } from "../../src/sim/hunch.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";

test("the plough is a late-Roman idea: it waits on iron and on the era", () => {
  assert.equal(GATED.plough?.era, 1);
  assert.equal(eraReached("plough", 0), false);
  assert.equal(eraReached("plough", 1), true);
  assert.equal(eraReached("hoe", 0), true, "old recipes carry no era");
  assert.ok(!plantable(["iron"], 0).includes("plough"));
  assert.ok(plantable(["iron"], 1).includes("plough"));
  assert.ok(!plantable([], 1).includes("plough"), "iron first");
  assert.ok(PLOUGH_BONUS > HOE_BONUS);
  assert.ok((TOOLS.plough?.uses ?? 0) > 0);
});

test("he does not think of the plough unaided before the era", () => {
  const state = createState(3);
  const hero = state.actors[0] as ActorState;
  hero.mind.known = ["iron"];
  state.step = 200 * STEPS_PER_DAY;
  discoverDaily(state, hero, []);
  assert.ok(!hero.mind.known.includes("plough"));
  state.parasite.era.index = 1;
  discoverDaily(state, hero, []);
  assert.ok(hero.mind.known.includes("plough"));
});

test("more neighbours come in the second era", () => {
  assert.equal(eraArrivalShare(0), 1);
  assert.ok(eraArrivalShare(1) > 1);
  assert.equal(arrivalChance("neighbour", 1, false, 1), arrivalChance("neighbour", 1, false) * eraArrivalShare(1));
  assert.equal(arrivalChance("neighbour", PARTY_CAP, false, 1), arrivalChance("neighbour", PARTY_CAP, false) * eraArrivalShare(1));
  assert.equal(arrivalChance("neighbour", 1, true, 1), 0);
});

test("a new era halves the taint the voice carries", () => {
  assert.equal(fadedTaint(41), 20);
  const state = createState(5);
  const hero = state.actors[0] as ActorState;
  hero.dead = true;
  state.parasite.taint = { corruption: 60, resentment: 21 };
  state.parasite.era.length = 3;
  state.parasite.era.generation = 2;
  countGeneration(state, hero, []);
  assert.equal(state.parasite.era.index, 1);
  assert.deepEqual(state.parasite.taint, { corruption: 30, resentment: 10 });
});
