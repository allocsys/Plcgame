import test from "node:test";
import assert from "node:assert/strict";
import type { SimEvent } from "../../src/sim/events.ts";
import { addCompanion } from "../../src/sim/companions.ts";
import { enterNewPlay } from "../../src/sim/enter-play.ts";
import { updateInfection } from "../../src/sim/infection.ts";
import { updateHunter } from "../../src/sim/hunter.ts";
import { generateCandidate } from "../../src/rules/companions.ts";
import { seed, mature } from "../../src/rules/infection.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { createState } from "../../src/sim/state.ts";

function setup() {
  const state = createState(1);
  enterNewPlay(state);
  const hero = state.actors[0]!;
  const events: SimEvent[] = [];
  const add = (dx: number) =>
    addCompanion(state, generateCandidate(() => 0.5, [hero.name]), hero.x + dx, hero.y, "follow", events)!;
  return { state, hero, a: add(1), b: add(2), events };
}

test("tells become signs, but stop where the hunt starts", () => {
  const { state, a, b, events } = setup();
  seed(a.mind.infection, 0);
  mature(a.mind.infection, 0);
  for (let hour = 1; hour <= 2000; hour++) {
    state.step = hour * STEPS_PER_OLD_TICK;
    updateInfection(state, events);
  }
  assert.equal(state.daimon?.seen?.[b.id]?.signs, 2);
});

test("a carrier never hunts", () => {
  const { state, a, events } = setup();
  seed(a.mind.infection, 0);
  state.daimon = { hold: 10, seen: { [a.id]: { signs: 4 } } } as unknown as typeof state.daimon;
  state.step = 20;
  updateHunter(state, events);
  assert.equal(state.parasite.purger.hunter, null);
});
