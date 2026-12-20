import { createIslandState } from "../helpers/island-state.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { RATE } from "../../src/rules/needs.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";

import { step } from "../../src/sim/step.ts";

function hero(state: SimState): ActorState {
  const actor = state.actors[0];
  assert.ok(actor);
  return actor;
}

function run(state: SimState, steps: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < steps; i++) events.push(...step(state, []));
  return events;
}

const near = (a: number, b: number, eps = 1e-6): boolean => Math.abs(a - b) < eps;

test("needs drain exactly the RATE per-tick rates over one old tick of steps", () => {
  const state = createIslandState(7);
  const actor = hero(state);
  run(state, STEPS_PER_OLD_TICK); // one game hour, all daylight
  assert.ok(near(actor.needs.hunger, 80 - RATE.hunger), String(actor.needs.hunger));
  assert.ok(near(actor.needs.thirst, 80 - RATE.thirst), String(actor.needs.thirst));
  assert.ok(near(actor.needs.energy, 90 - RATE.energy), String(actor.needs.energy));
  assert.ok(near(actor.needs.warmth, 81.5), String(actor.needs.warmth)); // +1 daylight +0.5 spring temp, day 1 clear (S3-T1)
  assert.equal(actor.needs.hp, 20);
});

test("one game day drains a day of RATE hunger/thirst/energy; warmth dips at night", () => {
  const state = createIslandState(7);
  const actor = hero(state);
  let maxWarmth = actor.needs.warmth;
  for (let i = 0; i < STEPS_PER_DAY; i++) {
    step(state, []);
    maxWarmth = Math.max(maxWarmth, actor.needs.warmth);
  }
  assert.ok(near(actor.needs.hunger, 80 - RATE.hunger * 24, 1e-4), String(actor.needs.hunger));
  // Thirst is the plain day's drain less the evening turn toward
  // day 2's weather multiplier (S3-T1); energy is untouched by the sky.
  const thirstDay = RATE.thirst * 24;
  assert.ok(actor.needs.thirst > 80 - thirstDay && actor.needs.thirst < 80 - thirstDay + 3,
    String(actor.needs.thirst));
  assert.ok(near(actor.needs.energy, 90 - RATE.energy * 24, 1e-4), String(actor.needs.energy));
  // Day ambient +1.5/tick (spring), night -2.5: warmth peaks in the
  // day and falls well below that peak by dawn.
  assert.ok(maxWarmth > 90, String(maxWarmth));
  assert.ok(actor.needs.warmth < maxWarmth - 8, String(actor.needs.warmth));
  assert.equal(actor.dead, false);
});

test("starvation damages hp at the old rate and kills with a cause", () => {
  const state = createIslandState(7);
  const actor = hero(state);
  actor.needs.hunger = 0;
  actor.needs.thirst = 100;
  actor.needs.warmth = 100;
  run(state, STEPS_PER_OLD_TICK);
  assert.ok(near(actor.needs.hp, 19), String(actor.needs.hp)); // DMG.hunger 1/tick
  const events = run(state, STEPS_PER_OLD_TICK * 25);
  const died = events.find((e) => e.type === "actorDied");
  assert.ok(died && died.type === "actorDied");
  assert.equal(died.cause, "hunger");
  assert.equal(actor.dead, true);
  assert.equal(actor.needs.hp, 0);
  // The dead take no orders and do not drain further.
  const hunger = actor.needs.hunger;
  const rejected = step(state, [{ kind: "doAction", actor: actor.id, action: "eat" }]);
  assert.ok(rejected.some((e) => e.type === "commandRejected"));
  run(state, 100);
  assert.equal(actor.needs.hunger, hunger);
});

test("thirst damages twice as fast as hunger (old DMG)", () => {
  const state = createIslandState(7);
  const actor = hero(state);
  actor.needs.thirst = 0;
  actor.needs.hunger = 100;
  actor.needs.warmth = 100;
  run(state, STEPS_PER_OLD_TICK);
  assert.ok(near(actor.needs.hp, 18), String(actor.needs.hp));
});

test("hp regenerates 1 per 3 old ticks when fed, watered and warm", () => {
  const state = createIslandState(7);
  const actor = hero(state);
  actor.needs.hp = 10;
  run(state, STEPS_PER_OLD_TICK * 3);
  assert.ok(near(actor.needs.hp, 11, 1e-4), String(actor.needs.hp));
  // Hungry actors do not regenerate.
  actor.needs.hunger = 30;
  run(state, STEPS_PER_OLD_TICK * 3);
  assert.ok(near(actor.needs.hp, 11, 1e-4), String(actor.needs.hp));
});

test("crossing below LOW emits needLow once", () => {
  const state = createIslandState(7);
  const actor = hero(state);
  actor.needs.thirst = 20.5;
  const events = run(state, STEPS_PER_OLD_TICK); // thirst 20.5 -> 19
  const lows = events.filter((e) => e.type === "needLow");
  assert.equal(lows.length, 1);
  assert.ok(lows[0]?.type === "needLow" && lows[0].need === "thirst");
  const later = run(state, STEPS_PER_OLD_TICK);
  assert.ok(!later.some((e) => e.type === "needLow"));
});

test("exhaustion collapses the actor into sleep, then they wake rested", () => {
  const state = createIslandState(7);
  const actor = hero(state);
  actor.needs.energy = 0.001;
  const first = step(state, [{ kind: "doAction", actor: actor.id, action: "chop" }]);
  const events = [...first, ...run(state, 5)];
  assert.ok(events.some((e) => e.type === "collapsed"));
  assert.ok(
    events.some((e) => e.type === "actionInterrupted" && e.reason === "collapsed" && e.kept),
  );
  assert.equal(actor.asleep, true);
  assert.equal(actor.action, null);
  // Collapse sleep is 6 old ticks on rough ground: sleepEnergy *
  // sleepRough a tick (2 since S3-T6), so about 12 energy back.
  const slept = run(state, STEPS_PER_OLD_TICK * 6);
  assert.ok(slept.some((e) => e.type === "woke"));
  assert.equal(actor.asleep, false);
  const back = RATE.sleepEnergy * RATE.sleepRough * 6;
  assert.ok(actor.needs.energy > back - 1 && actor.needs.energy < back + 1,
    String(actor.needs.energy));
});

test("an order wakes a collapsed actor at once", () => {
  const state = createIslandState(7);
  const actor = hero(state);
  actor.needs.energy = 0;
  run(state, 1);
  assert.equal(actor.asleep, true);
  actor.water.clean = 1;
  const events = step(state, [{ kind: "doAction", actor: actor.id, action: "drink" }]);
  assert.ok(events.some((e) => e.type === "woke"));
  assert.equal(actor.asleep, false);
  assert.equal(actor.action?.actionId, "drink");
});

test("death interrupts a running action", () => {
  const state = createIslandState(7);
  const actor = hero(state);
  actor.needs.hp = 0.001;
  actor.needs.thirst = 0;
  const first = step(state, [{ kind: "doAction", actor: actor.id, action: "chop" }]);
  const events = [...first, ...run(state, STEPS_PER_OLD_TICK)];
  assert.ok(events.some((e) => e.type === "actorDied"));
  assert.ok(events.some((e) => e.type === "actionInterrupted" && e.reason === "died"));
  assert.equal(actor.action, null);
  assert.equal(actor.order, null);
});
