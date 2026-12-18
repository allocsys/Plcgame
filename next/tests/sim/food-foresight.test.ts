// Food-source foresight (todo #23): when the berries and trees near
// camp run low, a far-sighted person turns to the source that suits
// them (skills, gear, traits, background) before hunger bites; a
// low-wisdom one waits and reacts late as before.
import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultStats } from "../../src/rules/bonds.ts";
import {
  SOURCES, sourceFit,
} from "../../src/rules/food-sources.ts";
import type { SourceMind } from "../../src/rules/food-sources.ts";
import { ticksToSteps } from "../../src/rules/time-scale.ts";
import {
  foodRunningLow, foodSourceJobs, localForage, partyFoodPortions,
} from "../../src/sim/food-foresight.ts";
import type { ForeContext } from "../../src/sim/foresight.ts";
import { foresightJobs } from "../../src/sim/foresight.ts";
import { campCentre } from "../../src/sim/party-ai.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState, makeEntity } from "../../src/sim/state.ts";
import { fullStock } from "../../src/rules/entities.ts";

function setup(int: number, intuition: number, traits: string[] = []): { state: SimState; hero: ActorState } {
  const state = createState(7);
  state.step = ticksToSteps(200);
  state.entities = state.entities.filter((e) =>
    e.kind !== "bench" && e.kind !== "shelter" && e.kind !== "garden");
  const hero = state.actors[0] as ActorState;
  hero.stats = { ...defaultStats(), int, intuition };
  hero.traits = traits;
  hero.tools = {};
  hero.inv = {};
  hero.skillXp = {};
  hero.background = "castaway";
  return { state, hero };
}

// Every berry bush, tree and swamp is picked clean right now.
function pickClean(state: SimState): void {
  for (const e of state.entities) {
    if (e.stocks.forage) e.stocks.forage = { left: 0, atStep: state.step };
  }
}

// A fresh bush well outside the camp's reach.
function farBush(state: SimState, hero: ActorState): void {
  const bush = makeEntity(allocateId(state), "bush", hero.x + 40, hero.y, "G", { forage: fullStock("forage") });
  state.entities.push(bush);
}

const ctx: ForeContext = { foodShort: false, partySize: 1, partyWood: 99, leash: {} };
const lowFood = (jobs: { reason: string }[]): { reason: string }[] =>
  jobs.filter((j) => j.reason.includes("food is running low"));

test("food sources: local forage is read from the stocks, regrowth included", () => {
  const { state, hero } = setup(5, 5);
  const centre = campCentre(state, hero);
  const full = localForage(state, centre);
  assert.ok(full.cap > 0 && full.avail === full.cap, "a fresh island is full");
  assert.ok(!foodRunningLow(state, centre, 1));
  pickClean(state);
  assert.ok(foodRunningLow(state, centre, 1), "picked clean: running low");
  // Well fed packs: nothing pressing even with bare bushes.
  hero.inv = { cooked: 8 };
  assert.equal(partyFoodPortions(state), 8);
  assert.ok(!foodRunningLow(state, centre, 1));
  hero.inv = {};
  // Four days on every patch has grown back: no state kept, nothing low.
  state.step += ticksToSteps(24 * 4);
  assert.ok(!foodRunningLow(state, centre, 1), "regrown");
});

test("food sources: the fit reads skill, gear, trade and temperament", () => {
  const base: SourceMind = {
    foraging: 0, fishing: 0, hunting: 0, building: 0, crafting: 0, foresight: 4,
    bow: false, rod: false, cautious: false, reckless: false, background: "castaway",
  };
  const best = (m: SourceMind): string =>
    [...SOURCES].sort((a, b) => sourceFit(b, m) - sourceFit(a, m))[0] as string;
  assert.equal(best(base), "farther", "anyone can look farther out");
  assert.equal(best({ ...base, fishing: 3, rod: true }), "fish");
  assert.equal(best({ ...base, hunting: 3, bow: true }), "hunt");
  assert.equal(best({ ...base, foresight: 5.4, cautious: true }), "garden");
  assert.ok(sourceFit("hunt", { ...base, reckless: true }) > sourceFit("hunt", { ...base, cautious: true }));
  assert.ok(sourceFit("fish", { ...base, background: "fisher" }) > sourceFit("fish", base));
});

test("food sources: with the berries gone a fisher fishes and a hunter hunts", () => {
  const fisher = setup(5, 5);
  pickClean(fisher.state);
  fisher.hero.skillXp = { fishing: 90 };
  fisher.hero.background = "fisher";
  const fishJobs = foodSourceJobs(fisher.state, fisher.hero, 1, 5);
  assert.equal(fishJobs.length, 1);
  assert.equal(fishJobs[0]?.act, "fish");

  const hunter = setup(5, 5);
  pickClean(hunter.state);
  hunter.hero.skillXp = { hunting: 90 };
  hunter.hero.background = "hunter";
  hunter.hero.tools = { bow: 25 };
  hunter.hero.inv = { arrows: 3 };
  const huntJobs = foodSourceJobs(hunter.state, hunter.hero, 1, 5);
  assert.equal(huntJobs.length, 1);
  assert.equal(huntJobs[0]?.act, "hunt");
  assert.notEqual(fishJobs[0]?.act, huntJobs[0]?.act, "different people, different sources");
});

test("food sources: a plain castaway looks farther out, a cautious wise one plants", () => {
  const plain = setup(5, 5);
  pickClean(plain.state);
  farBush(plain.state, plain.hero);
  plain.hero.inv = { berries: 2 };
  const plot = makeEntity(allocateId(plain.state), "garden", plain.hero.x + 2, plain.hero.y);
  plain.state.entities.push(plot);
  const far = foodSourceJobs(plain.state, plain.hero, 1, 5);
  assert.equal(far[0]?.act, "forage", "foresight 5 is not enough to prefer the garden");

  const careful = setup(5, 5, ["cautious"]);
  pickClean(careful.state);
  farBush(careful.state, careful.hero);
  careful.hero.inv = { berries: 2 };
  const bed = makeEntity(allocateId(careful.state), "garden", careful.hero.x + 2, careful.hero.y);
  careful.state.entities.push(bed);
  const sow = foodSourceJobs(careful.state, careful.hero, 1, 5.4);
  assert.equal(sow[0]?.act, "plant");
  assert.equal(sow[0]?.target, bed.id);
});

test("food sources: low wisdom waits for hunger, a wise mind plans while food lasts", () => {
  const dim = setup(2, 2);
  pickClean(dim.state);
  dim.hero.skillXp = { fishing: 90 };
  assert.deepEqual(lowFood(foresightJobs(dim.state, dim.hero, ctx)), [], "reacts late");

  const wise = setup(5, 5);
  pickClean(wise.state);
  wise.hero.skillXp = { fishing: 90 };
  const planned = lowFood(foresightJobs(wise.state, wise.hero, ctx));
  assert.equal(planned.length, 1, "one new source");

  // Nothing is low on a fresh island.
  const fresh = setup(5, 5);
  assert.deepEqual(lowFood(foresightJobs(fresh.state, fresh.hero, ctx)), []);
});
