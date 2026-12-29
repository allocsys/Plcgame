// Neighbour arrivals (plan.md 16, VILLAGE-3b): the one live arrival kind
// in the village is a neighbour who walks over, fed and empty-handed,
// rolled at any dawn (no storm needed).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ARRIVALS, arrivalChance } from "../../src/rules/companions.ts";
import { rollArrival } from "../../src/sim/companions.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { createState } from "../../src/sim/state.ts";

test("neighbour: chance is the base, none while one waits (size thins in sim)", () => {
  const base = ARRIVALS.neighbour.chance;
  assert.equal(arrivalChance("neighbour", false), base);
  assert.equal(arrivalChance("neighbour", true), 0);
});

test("neighbour: arrives fed and empty-handed beside the hero, on any day", () => {
  const state = createState(7);
  const events: SimEvent[] = [];
  let arrived = false;
  for (let tries = 0; tries < 200 && !arrived; tries++) {
    arrived = rollArrival(state, "neighbour", events);
  }
  assert.ok(arrived, "a neighbour turns up within a few hundred dawns");
  const newcomer = state.newcomer;
  assert.ok(newcomer);
  assert.equal(newcomer.kind, "neighbour");
  assert.ok(events.some((e) => e.type === "newcomerArrived" && e.arrival === "neighbour"));
  const def = ARRIVALS.neighbour;
  assert.ok(def.hunger >= 70 && def.thirst >= 70 && def.energy >= 70, "a neighbour is not starving");
  assert.deepEqual(def.inv, {});
  // While one waits, no second neighbour is rolled.
  assert.equal(rollArrival(state, "neighbour", []), false);
});
