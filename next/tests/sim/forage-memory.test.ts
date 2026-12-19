// FORAGE-3: he remembers what each food source gave him, the memory
// fades, and it tips where his mind goes when the berries thin.
import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultStats } from "../../src/rules/bonds.ts";
import { SOURCES } from "../../src/rules/food-sources.ts";
import {
  HALF_LIFE_DAYS, MEMORY_CAP, MEMORY_WEIGHT, cleanMemory, memoryFit, memoryScore, memoryWords, remember,
} from "../../src/rules/forage-memory.ts";
import type { ForageMemory } from "../../src/rules/forage-memory.ts";
import { cleanForageMind, startForageMind } from "../../src/rules/forage-mind.ts";
import { foresightOf } from "../../src/rules/foresight.ts";
import { cleanMind, startMind } from "../../src/rules/mind.ts";
import { STEPS_PER_DAY, ticksToSteps } from "../../src/rules/time-scale.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { leaningSource } from "../../src/sim/food-foresight.ts";
import { updateForageLearn } from "../../src/sim/forage-learn.ts";
import { updateForagePonder } from "../../src/sim/forage-ponder.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";

function setup(): { state: SimState; hero: ActorState } {
  const state = createState(7);
  state.step = ticksToSteps(200);
  state.entities = state.entities.filter((e) =>
    e.kind !== "bench" && e.kind !== "shelter" && e.kind !== "garden");
  const hero = state.actors[0] as ActorState;
  hero.stats = { ...defaultStats(), int: 5, intuition: 5 };
  hero.traits = [];
  hero.tools = {};
  hero.inv = {};
  hero.skillXp = {};
  hero.background = "castaway";
  return { state, hero };
}

const done = (actor: ActorState, action: string): SimEvent =>
  ({ type: "actionCompleted", actor: actor.id, action, target: null }) as SimEvent;
const failed = (actor: ActorState, action: string): SimEvent =>
  ({ type: "actionFailed", actor: actor.id, action, target: null, reason: "missed" }) as SimEvent;
const gained = (actor: ActorState, item: string): SimEvent =>
  ({ type: "itemGained", actor: actor.id, item, count: 1 }) as SimEvent;

test("memory: a success and a failure move the score, capped", () => {
  const m: ForageMemory = {};
  remember(m, "fish", true, 100);
  assert.equal(memoryScore(m, "fish", 100), 1);
  remember(m, "fish", false, 100);
  assert.equal(memoryScore(m, "fish", 100), 0);
  for (let i = 0; i < 10; i++) remember(m, "hunt", true, 100);
  assert.equal(memoryScore(m, "hunt", 100), MEMORY_CAP);
  for (let i = 0; i < 10; i++) remember(m, "trap", false, 100);
  assert.equal(memoryScore(m, "trap", 100), -MEMORY_CAP);
  assert.equal(memoryScore(m, "garden", 100), 0);
});

test("memory: it halves every few days and weighs into the fit", () => {
  const m: ForageMemory = {};
  remember(m, "fish", true, 0);
  remember(m, "fish", true, 0);
  const later = HALF_LIFE_DAYS * STEPS_PER_DAY;
  assert.ok(Math.abs(memoryScore(m, "fish", later) - 1) < 1e-9);
  assert.equal(memoryFit(m, "fish", 0), 2 * MEMORY_WEIGHT);
  assert.ok(memoryScore(m, "fish", 10 * later) < 0.01);
  // A new try adds to what is left, not to the old full score.
  remember(m, "fish", true, later);
  assert.ok(Math.abs(memoryScore(m, "fish", later) - 2) < 1e-9);
});

test("memory: words only for a strong memory", () => {
  assert.ok(memoryWords(1).includes("served"));
  assert.ok(memoryWords(-1).includes("let me down"));
  assert.equal(memoryWords(0.4), "");
  assert.equal(memoryWords(-0.4), "");
});

test("memory: old saves and damaged data load as no memory", () => {
  assert.deepEqual(cleanMemory(undefined), {});
  assert.deepEqual(cleanMemory([1, 2]), {});
  assert.deepEqual(cleanMemory({ fish: { score: "high", at: 3 }, bogus: { score: 1, at: 1 } }), {});
  assert.deepEqual(cleanMemory({ fish: { score: 9, at: 5 } }), { fish: { score: MEMORY_CAP, at: 5 } });
  assert.deepEqual(cleanForageMind({ pondering: true }), { pondering: true, memory: {} });
  const saved = startMind();
  remember(saved.forage.memory, "garden", true, 40);
  const back = cleanMind(JSON.parse(JSON.stringify(saved)));
  assert.equal(memoryScore(back.forage.memory, "garden", 40), 1);
  assert.deepEqual(startForageMind().memory, {});
  assert.ok(SOURCES.length > 0);
});

test("learn: food in hand is a success, a failed roll or nothing gained is not", () => {
  const { state, hero } = setup();
  hero.mind.forage.pondering = true;
  updateForageLearn(state, [done(hero, "fish"), gained(hero, "berries")]);
  assert.equal(memoryScore(hero.mind.forage.memory, "fish", state.step), 1);
  updateForageLearn(state, [done(hero, "fish"), failed(hero, "fish")]);
  assert.equal(memoryScore(hero.mind.forage.memory, "fish", state.step), 0);
  updateForageLearn(state, [done(hero, "forage")]);
  assert.equal(memoryScore(hero.mind.forage.memory, "farther", state.step), -1);
  updateForageLearn(state, [done(hero, "harvest"), gained(hero, "berries")]);
  assert.equal(memoryScore(hero.mind.forage.memory, "garden", state.step), 1);
});

test("learn: a hunt that ends without a failure counts, a missed one does not", () => {
  const { state, hero } = setup();
  hero.mind.forage.pondering = true;
  updateForageLearn(state, [done(hero, "hunt")]);
  assert.equal(memoryScore(hero.mind.forage.memory, "hunt", state.step), 1);
  updateForageLearn(state, [done(hero, "hunt"), failed(hero, "hunt")]);
  assert.equal(memoryScore(hero.mind.forage.memory, "hunt", state.step), 0);
});

test("learn: nothing is learned unless he is thinking about food, or from other acts", () => {
  const { state, hero } = setup();
  updateForageLearn(state, [done(hero, "fish"), gained(hero, "berries")]);
  assert.deepEqual(hero.mind.forage.memory, {});
  hero.mind.forage.pondering = true;
  updateForageLearn(state, [done(hero, "chop"), gained(hero, "berries")]);
  assert.deepEqual(hero.mind.forage.memory, {});
});

test("lean: a source that let him down loses his mind, one that served him stays", () => {
  const { state, hero } = setup();
  const foresight = foresightOf(hero);
  const base = leaningSource(hero, foresight, state.step);
  hero.mind.forage.memory[base] = { score: -MEMORY_CAP, at: state.step };
  assert.notEqual(leaningSource(hero, foresight, state.step), base);
  // Weeks later the failure is all but forgotten.
  assert.ok(Math.abs(memoryFit(hero.mind.forage.memory, base, state.step + 40 * STEPS_PER_DAY)) < 0.01);
  hero.mind.forage.memory[base] = { score: MEMORY_CAP, at: state.step };
  assert.equal(leaningSource(hero, foresight, state.step), base);
});

test("ponder: a strong good memory of the source he leans to shows in his words", () => {
  const { state, hero } = setup();
  const base = leaningSource(hero, foresightOf(hero), state.step);
  hero.mind.forage.memory[base] = { score: MEMORY_CAP, at: state.step };
  for (const e of state.entities) {
    if (e.stocks.forage) e.stocks.forage = { left: 0, atStep: state.step };
  }
  const events: SimEvent[] = [];
  updateForagePonder(state, events);
  const text = events.flatMap((e) => (e.type === "note" ? [e.text] : [])).join(" ");
  assert.ok(text.includes("served us before"), text);
});
