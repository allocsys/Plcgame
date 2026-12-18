// Meals and spoilage (todo #22): a meal goes on until full, food that
// is going off is eaten before fresh stock or saved (cooked, dried,
// salted, stashed), and a hungry actor with an empty pack fetches
// stored food.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FULL_AT, SPOIL_SOON, ageShare, fitsMeal, keepSteps,
} from "../../src/rules/meals.ts";
import { ticksToSteps } from "../../src/rules/time-scale.ts";
import { mealJobs } from "../../src/sim/meal-jobs.ts";
import { mealNext, mealPick } from "../../src/sim/meals.ts";
import { ORDER_SCORE, updateCompanions } from "../../src/sim/party-decide.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState, makeActor, makeEntity } from "../../src/sim/state.ts";

function setup(): { state: SimState; hero: ActorState } {
  const state = createState(7);
  state.entities = state.entities.filter((e) =>
    e.kind !== "campfire" && e.kind !== "rack" && e.kind !== "storage");
  state.step = ticksToSteps(200);
  const hero = state.actors[0] as ActorState;
  hero.inv = {};
  hero.stacks = [];
  hero.needs.hunger = 55;
  return { state, hero };
}

// Put portions in the pack, stamped as gathered `ageTicks` ago.
function stock(state: SimState, actor: ActorState, item: string, n: number, ageTicks: number): void {
  actor.inv[item] = n;
  actor.stacks.push({ item, count: n, stockedStep: state.step - ticksToSteps(ageTicks) });
}

test("meals: age is the share of the keeping life, a bite must still fit", () => {
  assert.equal(keepSteps("berries"), ticksToSteps(72));
  assert.equal(keepSteps("fish"), ticksToSteps(24)); // risky before gone
  assert.equal(keepSteps("wood"), null);
  assert.equal(ageShare("wood", 999), 0);
  assert.ok(Math.abs(ageShare("berries", ticksToSteps(36)) - 0.5) < 1e-9);
  assert.ok(fitsMeal(40, "cooked"));
  assert.ok(!fitsMeal(FULL_AT, "berries"), "full is full");
  assert.ok(!fitsMeal(85, "stew"), "a big bowl would be wasted");
  assert.ok(fitsMeal(85, "berries"));
});

test("meals: the most aged food goes first, fresh stock keeps the usual order", () => {
  const { state, hero } = setup();
  hero.inv = { berries: 3, cooked: 2 };
  assert.equal(mealPick(state, hero, false), "cooked", "all fresh: eat-first order");
  hero.inv = {};
  stock(state, hero, "berries", 3, 60);
  stock(state, hero, "cooked", 2, 0);
  assert.equal(mealPick(state, hero, false), "berries", "berries are nearly gone");
});

test("meals: a meal goes on until full and stops before wasting a big bite", () => {
  const { state, hero } = setup();
  hero.inv = { cooked: 4 };
  hero.needs.hunger = 80;
  assert.equal(mealNext(state, hero), "cooked");
  hero.needs.hunger = FULL_AT;
  assert.equal(mealNext(state, hero), null, "full");
  hero.inv = { stew: 2 };
  hero.needs.hunger = 85;
  assert.equal(mealNext(state, hero), null, "a bowl of stew would overflow");
  hero.inv = { stew: 2, berries: 3 };
  assert.equal(mealNext(state, hero), "berries", "a small bite still fits");
});

test("meals: a companion keeps eating after a bite while hungry", () => {
  const { state } = setup();
  const mate = makeActor(allocateId(state), null, "companion", 3, 3, 1, "Mia");
  mate.inv = { cooked: 4 };
  mate.needs.hunger = 40;
  mate.task = {
    act: "eat", reason: "hungry", claim: null, target: null, x: null, y: null,
    phase: "work", ordered: false, atStep: state.step - 5,
  };
  state.actors.push(mate);
  updateCompanions(state, []);
  assert.equal(mate.task?.reason, "finishing the meal");
  assert.equal(mate.task?.act, "eat");
  assert.equal(mate.action?.actionId, "eat");
  assert.equal(mate.action?.item, "cooked");
  assert.ok(ORDER_SCORE > 0);
});

test("meal jobs: food going off is eaten even when only half empty", () => {
  const { state, hero } = setup();
  stock(state, hero, "berries", 4, 60);
  const jobs = mealJobs(state, hero);
  const eat = jobs.find((j) => j.act === "eat");
  assert.ok(eat, "an eat job");
  assert.equal(eat.item, "berries");
  assert.ok(eat.reason.includes("spoils"));
  // Fresh berries are not urgent, a full belly eats nothing more.
  hero.inv = {};
  hero.stacks = [];
  stock(state, hero, "berries", 4, 10);
  assert.ok(!mealJobs(state, hero).some((j) => j.act === "eat"));
  hero.inv = {};
  hero.stacks = [];
  stock(state, hero, "berries", 4, 60);
  hero.needs.hunger = 95;
  assert.ok(!mealJobs(state, hero).some((j) => j.act === "eat"));
  assert.ok(ageShare("berries", ticksToSteps(60)) >= SPOIL_SOON);
});

test("meal jobs: raw food going off is cooked, else dried, else salted", () => {
  const { state, hero } = setup();
  stock(state, hero, "fish", 2, 16); // risky at 24
  hero.needs.hunger = 95; // nothing to eat now, only to save
  assert.deepEqual(mealJobs(state, hero), [], "nothing to cook it on, nowhere to hang it");

  hero.inv.salt = 10;
  assert.ok(mealJobs(state, hero).some((j) => j.act === "cure"), "salted");

  const rack = makeEntity(allocateId(state), "rack", hero.x + 3, hero.y);
  state.entities.push(rack);
  const dry = mealJobs(state, hero).find((j) => j.act === "dry");
  assert.ok(dry, "dried");
  assert.equal(dry.target, rack.id);

  const fire = makeEntity(allocateId(state), "campfire", hero.x + 1, hero.y);
  fire.lit = true;
  fire.fuelSteps = ticksToSteps(10);
  state.entities.push(fire);
  const jobs = mealJobs(state, hero);
  const cook = jobs.find((j) => j.act === "cook");
  assert.ok(cook, "cooked");
  assert.equal(cook.target, fire.id);
  assert.ok(jobs.every((j) => j.act === "cook" || cook.score > j.score), "cooking ranks first");
});

test("meal jobs: a surplus going off is stashed, dried food is collected", () => {
  const { state, hero } = setup();
  stock(state, hero, "cooked", 4, 30); // risky at 48
  hero.needs.hunger = 95;
  assert.ok(!mealJobs(state, hero).some((j) => j.act === "stash"), "no pit yet");
  const pit = makeEntity(allocateId(state), "storage", hero.x + 2, hero.y);
  state.entities.push(pit);
  const stash = mealJobs(state, hero).find((j) => j.act === "stash");
  assert.ok(stash, "stash");
  assert.equal(stash.target, pit.id);
  // Eating what is going off comes before stashing it.
  hero.needs.hunger = 60;
  const jobs = mealJobs(state, hero);
  assert.ok(jobs.some((j) => j.act === "eat"));
  assert.ok(!jobs.some((j) => j.act === "stash"));

  const rack = makeEntity(allocateId(state), "rack", hero.x, hero.y + 2);
  rack.drying = [{ kind: "fish", count: 2, doneStep: state.step - 1 }];
  state.entities.push(rack);
  const collect = mealJobs(state, hero).find((j) => j.act === "collect");
  assert.ok(collect, "collect");
  assert.equal(collect.target, rack.id);
});

test("meal jobs: hungry with an empty pack, the pit comes before the bushes", () => {
  const { state, hero } = setup();
  const pit = makeEntity(allocateId(state), "storage", hero.x + 4, hero.y);
  pit.stored = [{ item: "cooked", count: 3, stockedStep: 0, storedStep: 0 }];
  state.entities.push(pit);
  hero.needs.hunger = 30;
  const fetch = mealJobs(state, hero).find((j) => j.act === "retrieve");
  assert.ok(fetch, "retrieve");
  assert.equal(fetch.target, pit.id);
  assert.ok(fetch.score > 100 - 30, "above foraging at the same hunger");
  // Food in the pack: eat that, no trip.
  hero.inv = { cooked: 1 };
  assert.ok(!mealJobs(state, hero).some((j) => j.act === "retrieve"));
  // Not hungry yet: no trip.
  hero.inv = {};
  hero.needs.hunger = 80;
  assert.ok(!mealJobs(state, hero).some((j) => j.act === "retrieve"));
});
