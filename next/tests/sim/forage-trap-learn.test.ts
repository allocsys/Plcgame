// FORAGE-4: a trap check teaches him whether traps work: a catch is food
// in hand, an empty or robbed trap is a miss. Learned even when he is no
// longer pondering, since the trap is checked hours after the thought.
import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryScore } from "../../src/rules/forage-memory.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { updateForageLearn } from "../../src/sim/forage-learn.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";

function setup(): { state: SimState; hero: ActorState } {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  hero.mind.forage.pondering = false;
  return { state, hero };
}

const done = (actor: ActorState, action: string): SimEvent =>
  ({ type: "actionCompleted", actor: actor.id, action, target: null }) as SimEvent;
const gained = (actor: ActorState, item: string): SimEvent =>
  ({ type: "itemGained", actor: actor.id, item, count: 1 }) as SimEvent;

test("trap learn: a catch counts as worked, with or without pondering", () => {
  const { state, hero } = setup();
  updateForageLearn(state, [done(hero, "checktrap"), gained(hero, "berries")]);
  assert.equal(memoryScore(hero.mind.forage.memory, "trap", state.step), 1);
});

test("trap learn: an empty or robbed trap counts as a miss", () => {
  const { state, hero } = setup();
  updateForageLearn(state, [done(hero, "checktrap")]);
  assert.equal(memoryScore(hero.mind.forage.memory, "trap", state.step), -1);
});

test("trap learn: setting a trap teaches nothing yet", () => {
  const { state, hero } = setup();
  updateForageLearn(state, [done(hero, "settrap")]);
  assert.deepEqual(hero.mind.forage.memory, {});
});

test("trap learn: the other sources still need him to be pondering", () => {
  const { state, hero } = setup();
  updateForageLearn(state, [done(hero, "fish"), gained(hero, "berries")]);
  assert.deepEqual(hero.mind.forage.memory, {});
});
