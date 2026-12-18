// Party care (todo #9): at dawn the hero's treatment of the party
// nudges conduct, so a crisis can build (or ease) without orders.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { updatePartyCare } from "../../src/sim/party-care.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function setup(): { state: SimState; hero: ActorState; crew: ActorState[] } {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  const crew = state.actors.slice(1);
  for (const actor of state.actors) {
    actor.needs.hunger = 80;
    actor.needs.thirst = 80;
  }
  for (const c of crew) {
    c.x = hero.x;
    c.y = hero.y;
    c.traits = [];
  }
  return { state, hero, crew };
}

test("a well supplied party kept close is a good day", () => {
  const { state } = setup();
  const before = state.conduct.score;
  state.step = STEPS_PER_DAY;
  updatePartyCare(state, []);
  assert.ok(state.conduct.score > before, `${before} -> ${state.conduct.score}`);
});

test("companions going without while the hero is fine is a selfish day", () => {
  const { state, crew } = setup();
  const [a] = crew as [ActorState];
  a.needs.hunger = 10;
  const before = state.conduct.score;
  const grievance = a.rel.grievance;
  state.step = STEPS_PER_DAY;
  updatePartyCare(state, []);
  assert.ok(state.conduct.score < before, `${before} -> ${state.conduct.score}`);
  assert.ok(a.rel.grievance > grievance, "the neglected one resents it");
});

test("necessity excuses it: a hero in want himself loses nothing", () => {
  const { state, hero, crew } = setup();
  const [a] = crew as [ActorState];
  a.needs.hunger = 20;
  hero.needs.hunger = 10;
  const before = state.conduct.score;
  state.step = STEPS_PER_DAY;
  updatePartyCare(state, []);
  assert.equal(state.conduct.score, before);
});

test("care is judged once a day, at dawn only", () => {
  const { state } = setup();
  const before = state.conduct.score;
  state.step = STEPS_PER_DAY + 1;
  updatePartyCare(state, []);
  assert.equal(state.conduct.score, before, "not a dawn step");
  state.step = 0;
  updatePartyCare(state, []);
  assert.equal(state.conduct.score, before, "step 0 never counts");
});
