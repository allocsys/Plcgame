// Foresight (todo #21): wiser minds plan ahead. Gear for hunting and
// fishing is made before it is needed, a cold night is seen coming
// and prepared for, and low wisdom reacts late as before.
import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultStats } from "../../src/rules/bonds.ts";
import {
  COLD_CHILL, PLAN_MIN, coldNightAhead, foresightOf, lookAheadTicks, plans, ticksToNight,
} from "../../src/rules/foresight.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import type { ForeContext } from "../../src/sim/foresight.ts";
import { foresightJobs } from "../../src/sim/foresight.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState, makeEntity } from "../../src/sim/state.ts";

const mind = (int: number, intuition: number, traits: string[] = []) =>
  ({ stats: { ...defaultStats(), int, intuition }, traits });

// Step at hour h (old ticks since 06:00) of day d (1 first).
const stepAt = (day: number, h: number): number =>
  Math.round(((day - 1) * 24 + h) * STEPS_PER_OLD_TICK);
const WINTER = 91; // day 91 opens winter

test("foresight: int and intuition set it, cautious looks further", () => {
  assert.equal(foresightOf(mind(5, 5)), 5);
  assert.equal(foresightOf(mind(2, 2)), 2);
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;
  assert.ok(near(foresightOf(mind(3, 3, ["cautious"])), 3.4));
  assert.ok(near(foresightOf(mind(3, 3, ["reckless"])), 2.6));
  assert.ok(plans(PLAN_MIN) && !plans(PLAN_MIN - 0.1));
  assert.ok(lookAheadTicks(5) > lookAheadTicks(4) && lookAheadTicks(4) > lookAheadTicks(3.5));
});

test("foresight: a cold night is seen only within the look-ahead", () => {
  const seed = 7;
  // Winter is always cold; three ticks out, the wise see it.
  assert.ok(coldNightAhead(seed, stepAt(WINTER, 11), 4));
  // The same hour for a mind that does not plan: nothing.
  assert.ok(!coldNightAhead(seed, stepAt(WINTER, 11), 3));
  // Too early in the day for the look-ahead.
  assert.ok(!coldNightAhead(seed, stepAt(WINTER, 2), 4));
  // Already dark: the usual night rules apply, not foresight.
  assert.equal(ticksToNight(stepAt(WINTER, 20)), 0);
  assert.ok(!coldNightAhead(seed, stepAt(WINTER, 20), 5));
  // A clear spring dusk (day 1 is always clear) is not cold.
  assert.ok(!coldNightAhead(seed, stepAt(1, 13.5), 3.6));
  assert.ok(COLD_CHILL < 0);
});

function setup(int: number, intuition: number): { state: SimState; hero: ActorState; ctx: ForeContext } {
  const state = createState(7);
  state.entities = state.entities.filter((e) => e.kind !== "bench" && e.kind !== "shelter");
  const hero = state.actors[0] as ActorState;
  hero.stats = { ...hero.stats, int, intuition };
  hero.traits = [];
  hero.tools = {};
  hero.inv = {};
  const ctx: ForeContext = { foodShort: false, partySize: 1, partyWood: 99, leash: {} };
  return { state, hero, ctx };
}
const benchAt = (state: SimState, x: number, y: number): void => {
  state.entities.push(makeEntity(allocateId(state), "bench", x, y));
};

test("foresight: a wise hero makes the bow, arrows and rod at the workbench", () => {
  const { state, hero, ctx } = setup(5, 5);
  benchAt(state, hero.x, hero.y);
  hero.inv = { wood: 6, leaves: 4, feathers: 2 };
  let jobs = foresightJobs(state, hero, ctx);
  assert.ok(jobs.some((j) => j.act === "make" && j.item === "bow"), "bow");
  assert.ok(jobs.some((j) => j.act === "make" && j.item === "rod"), "rod");
  // With the bow in hand the arrows come next.
  hero.tools = { bow: 25 };
  jobs = foresightJobs(state, hero, ctx);
  assert.ok(jobs.some((j) => j.act === "make" && j.item === "arrows"), "arrows");
  assert.ok(!jobs.some((j) => j.act === "make" && j.item === "bow"), "no second bow");
  // Enough arrows, nothing more to plan.
  hero.inv.arrows = 3;
  jobs = foresightJobs(state, hero, ctx);
  assert.ok(!jobs.some((j) => j.item === "arrows"));
});

test("foresight: away from the bench the wise walk to it first", () => {
  const { state, hero, ctx } = setup(5, 5);
  benchAt(state, hero.x + 5, hero.y);
  hero.inv = { wood: 6, leaves: 4 };
  const jobs = foresightJobs(state, hero, ctx);
  const walk = jobs.find((j) => j.act === "goto");
  assert.ok(walk, "a walk to the bench");
  assert.equal(walk.x, hero.x + 5);
  assert.ok(!jobs.some((j) => j.act === "make"), "not yet making");
});

test("foresight: nothing to make it from, nothing planned", () => {
  const { state, hero, ctx } = setup(5, 5);
  benchAt(state, hero.x, hero.y);
  hero.inv = { wood: 1 };
  assert.deepEqual(foresightJobs(state, hero, ctx), []);
});

test("foresight: low wisdom plans nothing, however well supplied", () => {
  const { state, hero, ctx } = setup(2, 2);
  benchAt(state, hero.x, hero.y);
  hero.inv = { wood: 10, leaves: 6, feathers: 3, stones: 4 };
  state.step = stepAt(WINTER, 11);
  assert.deepEqual(foresightJobs(state, hero, ctx), []);
});

test("foresight: a cold night ahead brings firewood, then the fire before dark", () => {
  const { state, hero, ctx } = setup(5, 5);
  hero.tools = { bow: 25, rod: 20 }; // gear is not the question here
  hero.inv = { arrows: 3 };
  state.step = stepAt(WINTER, 12.5); // winter night falls at 14
  const short = foresightJobs(state, hero, { ...ctx, partyWood: 0 });
  assert.ok(short.some((j) => j.act === "chop" && j.reason.includes("cold night")), "firewood");
  hero.inv = { arrows: 3, wood: 10 };
  const stocked = foresightJobs(state, hero, ctx);
  assert.ok(!stocked.some((j) => j.act === "chop"), "wood is laid in already");
  assert.ok(stocked.some((j) => j.act === "fire" && j.reason.includes("cold night")), "fire");
  // Far from dark the fire waits.
  state.step = stepAt(WINTER, 9.5);
  assert.ok(!foresightJobs(state, hero, ctx).some((j) => j.act === "fire"));
});

test("foresight: a mild night ahead plans no cold-night work", () => {
  // 3.6 reads the dusk only (the evening turn needs 4), and day 1 is clear.
  const { state, hero, ctx } = setup(3.6, 3.6);
  hero.tools = { bow: 25, rod: 20 };
  hero.inv = { arrows: 3, wood: 10 };
  state.step = stepAt(1, 13.5);
  const jobs = foresightJobs(state, hero, { ...ctx, partyWood: 0 });
  assert.ok(!jobs.some((j) => j.reason.includes("cold night")));
});
