// P4/P5: what the thoughts do to him. A strained head drags his mood,
// an uneasy host mutters, a suspicious one is watched by his companions.
// Fixed beats, no RNG; a hero with no strain and no suspicion is untouched.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STAGE_AT } from "../../src/rules/mind.ts";
import { STEPS_PER_DAY, ticksToSteps } from "../../src/rules/time-scale.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function run(state: SimState, until: number): SimEvent[] {
  const all: SimEvent[] = [];
  while (state.step < until) all.push(...step(state, []));
  return all;
}
const notes = (events: SimEvent[]): string[] =>
  events.flatMap((e) => (e.type === "note" ? [e.text] : []));

test("strain: a pounding head puts a mood effect on him", () => {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  hero.mind.strain = 70;
  run(state, 260);
  assert.ok(hero.effects.some((e) => e.kind === "pounding"), "pounding effect granted");
});

test("strain: a clear head grants nothing", () => {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  run(state, 260);
  assert.equal(hero.effects.some((e) => e.kind === "pounding" || e.kind === "headache"), false);
});

test("suspicion: unaware host stays quiet, uneasy host mutters at noon", () => {
  const quiet = createState(7);
  assert.ok(!notes(run(quiet, STEPS_PER_DAY / 2 + 2)).some((t) => t.includes("muttering")));
  const uneasy = createState(7);
  (uneasy.actors[0] as ActorState).mind.suspicion = STAGE_AT[0] + 15; // decay over half a day must not drop a stage
  assert.ok(notes(run(uneasy, STEPS_PER_DAY / 2 + 2)).some((t) => t.includes("muttering")));
});

test("suspicion: an uneasy sleeper dreams at midnight, an unaware one does not", () => {
  const dreams = (suspicion: number): boolean => {
    const state = createState(7);
    const hero = state.actors[0] as ActorState;
    hero.mind.suspicion = suspicion;
    hero.asleep = true;
    hero.order = { kind: "sleep" };
    hero.needs.energy = 20;
    state.step = ticksToSteps(18) - 1;
    const seen = [...step(state, []), ...step(state, []), ...step(state, [])];
    return notes(seen).some((t) => t.includes("dream"));
  };
  assert.equal(dreams(0), false);
  assert.equal(dreams(STAGE_AT[0] + 15), true);
});

test("suspicion: a suspicious host is watched, and companions lose respect", () => {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  step(state, [{ kind: "recruit", actor: hero.id, candidate: 0 }]);
  const mate = state.actors[1];
  assert.ok(mate, "a companion joined");
  hero.mind.suspicion = STAGE_AT[1] + 20;
  const before = mate.rel.respect;
  const seen = notes(run(state, STEPS_PER_DAY / 2 + 2));
  assert.ok(seen.some((t) => t.includes("talk to yourself")), "someone noticed");
  assert.ok(mate.rel.respect <= before, "respect did not rise from this");
});
