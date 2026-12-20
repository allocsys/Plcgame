// ECHOES-2: the echo bank gives the next host hints, not skills: a banked
// domain eases thoughts and saves strain, revelations click sooner, and a
// new host starts with half of what the voice learned about food.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ECHO_FIT_STEP, ECHO_STRAIN_STEP, ECHO_FOOD_SHARE, domainOfAct, domainOfSkill, foldFood, inheritFood } from "../../src/rules/echo-use.ts";
import { memoryScore } from "../../src/rules/forage-memory.ts";
import type { Command } from "../../src/sim/commands.ts";
import { echoFit, echoReveal, echoStrain, foldEchoFood, inheritEchoFood } from "../../src/sim/echo-use.ts";
import { updateEchoBank } from "../../src/sim/echo-bank.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { enterHost } from "../../src/sim/host-change.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";

const near = (a: number, b: number): void => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

function pair(seed = 7): { state: SimState; host: ActorState; mate: ActorState } {
  const state = createState(seed);
  const host = state.actors[0] as ActorState;
  const recruit: Command = { kind: "recruit", actor: host.id, candidate: 0 };
  step(state, [recruit]);
  const mate = state.actors[1] as ActorState;
  return { state, host, mate };
}

test("domains: an action maps to its skill, a recipe to its craft, others to none", () => {
  assert.equal(domainOfSkill("fishing"), "fishing");
  assert.equal(domainOfSkill("fighting"), null);
  assert.equal(domainOfAct({ t: "do", target: 1, action: "fish" }), "fishing");
  assert.equal(domainOfAct({ t: "do", target: 1, action: null }), null);
  assert.equal(domainOfAct({ t: "make", recipe: "spear" }), "hunting");
  assert.equal(domainOfAct({ t: "make", recipe: "axe" }), "crafting");
  assert.equal(domainOfAct({ t: "go", x: 1, y: 1 }), null);
  assert.equal(domainOfAct({ t: "sleep" }), null);
});

test("fit and strain: a banked domain eases the thought, only for the host", () => {
  const { state, host, mate } = pair();
  const act = { t: "do", target: 1, action: "fish" } as const;
  near(echoFit(state, host, act, 0.5), 0.5);
  near(echoStrain(state, host, act), 1);
  state.parasite.echo.skills.fishing = 60; // echo level 3
  near(echoFit(state, host, act, 0.5), 0.5 + 3 * ECHO_FIT_STEP);
  near(echoStrain(state, host, act), 1 - 3 * ECHO_STRAIN_STEP);
  near(echoFit(state, host, act, 0.98), 1, );
  near(echoFit(state, mate, act, 0.5), 0.5);
  near(echoStrain(state, mate, act), 1);
  near(echoFit(state, host, { t: "go", x: 0, y: 0 }, 0.5), 0.5);
  near(echoFit(state, host, { t: "do", target: 1, action: "chop" }, 0.5), 0.5, );
});

test("reveal: Insight on a banked skill and a Hunch on its craft click sooner", () => {
  const { state, host, mate } = pair();
  near(echoReveal(state, host, "hunting", 0.4), 0.4);
  state.parasite.echo.skills.hunting = 100; // level 4
  near(echoReveal(state, host, "hunting", 0.4), 0.4 + 4 * ECHO_FIT_STEP);
  near(echoReveal(state, host, "fishing", 0.4), 0.4);
  near(echoReveal(state, mate, "hunting", 0.4), 0.4);
});

test("food: a new host starts with half of what the voice learned, and it is not folded back", () => {
  const { state, host, mate } = pair();
  state.step = 500;
  state.parasite.echo.food = { fish: { score: 2, at: 100 }, trap: { score: -0.1, at: 100 } };
  enterHost(state, mate, host, false, [] as SimEvent[]);
  near(memoryScore(mate.mind.forage.memory, "fish", state.step), 2 * ECHO_FOOD_SHARE);
  assert.equal(mate.mind.forage.memory.trap, undefined, "a faint memory is dropped");
  assert.equal(state.parasite.echo.foodAt, state.step);
  const before = state.parasite.echo.food.fish?.score;
  foldEchoFood(state, mate);
  assert.equal(state.parasite.echo.food.fish?.score, before, "what he was given is not folded in");
});

test("food: a new try is folded into the voice's memory, so the next host inherits it", () => {
  const { state, host, mate } = pair();
  state.step = 1000;
  state.parasite.echo.foodAt = 900;
  host.mind.forage.memory.fish = { score: 2, at: 950 };
  foldEchoFood(state, host);
  near(state.parasite.echo.food.fish?.score ?? 0, 1);
  foldEchoFood(state, host); // the same try is not folded twice
  near(state.parasite.echo.food.fish?.score ?? 0, 1);
  inheritEchoFood(state, mate);
  near(mate.mind.forage.memory.fish?.score ?? 0, 0.5);
});

test("food: the hourly pass folds the host's tries into the bank", () => {
  const { state, host } = pair();
  state.step = STEPS_PER_OLD_TICK * 10;
  updateEchoBank(state); // starts counting this host
  state.step += STEPS_PER_OLD_TICK;
  host.mind.forage.memory.hunt = { score: 3, at: state.step - 5 };
  updateEchoBank(state);
  near(state.parasite.echo.food.hunt?.score ?? 0, 1.5);
});

test("rules: inherit and fold keep scores in range", () => {
  const out = inheritFood({ fish: { score: 3, at: 0 } }, 50);
  assert.deepEqual(out, { fish: { score: 3 * ECHO_FOOD_SHARE, at: 50 } });
  const bank = { fish: { score: 3, at: 0 } };
  foldFood(bank, { fish: { score: 3, at: 10 } }, 0, 20);
  assert.ok((bank.fish?.score ?? 0) <= 3);
  assert.equal(bank.fish?.at, 20);
});
