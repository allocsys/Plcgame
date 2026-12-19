// Camp goals (FLOW-1): supply-then-build, claims, determinism, and a
// hero left alone growing a camp instead of chopping forever.
import assert from "node:assert/strict";
import { test } from "node:test";
import { goalJobs } from "../../src/sim/camp-goals.ts";
import { HERO_IDLE_STEPS } from "../../src/rules/companions.ts";
import { daylightAtStep } from "../../src/rules/weather.ts";
import { buildingsOf } from "../../src/sim/camp.ts";
import { startHeroAutonomy } from "../../src/sim/party-decide.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { party } from "./purger-helpers.ts";

function fresh(seed = 7): { state: SimState; hero: ActorState } {
  const state = createState(seed);
  const hero = state.actors[0] as ActorState;
  hero.mind.known.push("shelter", "bench");
  // Daylight, so day-only goals are on offer.
  while (daylightAtStep(state.step) < 0.7) state.step += 200;
  return { state, hero };
}

test("camp goals: short of wood, the roof starts with chopping", () => {
  const { state, hero } = fresh();
  hero.inv.wood = 0;
  const jobs = goalJobs(state, hero, {});
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.act, "chop");
  assert.match(jobs[0]?.reason ?? "", /wood for/);
});

test("camp goals: with the wood in the pack the roof goes up at camp", () => {
  const { state, hero } = fresh();
  hero.inv.wood = 40;
  const jobs = goalJobs(state, hero, {});
  const build = jobs.find((j) => j.act === "shelter");
  assert.ok(build, "a shelter job");
  assert.equal(build?.claim, "goal:shelter");
});

test("camp goals: no double claim, a second builder is not offered the goal", () => {
  const { state, host, crew } = (() => {
    const p = party(7);
    return { state: p.state, host: p.host, crew: p.crew };
  })();
  while (daylightAtStep(state.step) < 0.7) state.step += 200;
  for (const a of [host, ...crew]) { a.inv.wood = 40; a.mind.known.push("shelter", "bench"); }
  const first = goalJobs(state, host, {}).find((j) => j.act === "shelter");
  assert.ok(first);
  host.task = {
    act: "shelter", reason: "x", claim: first?.claim ?? null, target: null, x: null, y: null,
    phase: "work", ordered: false, atStep: state.step,
  };
  assert.deepEqual(goalJobs(state, crew[0] as ActorState, {}), [], "claimed by the host");
  host.task = null;
  assert.ok(goalJobs(state, crew[0] as ActorState, {}).length > 0, "free again");
});

test("camp goals: same state gives the same list", () => {
  const { state, hero } = fresh();
  hero.inv.wood = 40;
  assert.deepEqual(goalJobs(state, hero, {}), goalJobs(state, hero, {}));
  // With a roof standing the next goal is day-only: none at night.
  const roof = goalJobs(state, hero, {}).find((j) => j.act === "shelter");
  assert.ok(roof);
});

test("camp goals: a hero left alone grows a camp", () => {
  const { state, hero } = fresh();
  startHeroAutonomy(state);
  hero.decideStep = state.step + HERO_IDLE_STEPS;
  const total = (): number =>
    ["shelter", "firepit", "rack", "storage", "bench"]
      .reduce((n, kind) => n + buildingsOf(state, kind).length, 0);
  let steps = 0;
  while (steps < 120000 && total() < 2 && !hero.dead) { step(state, []); steps++; }
  assert.ok(total() >= 2, `camp grew (${total()} buildings after ${steps} steps)`);
});
