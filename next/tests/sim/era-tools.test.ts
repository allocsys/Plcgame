// Renaissance rungs (plan.md 20, RN-2): the spyglass and the clock.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanEra } from "../../src/rules/era.ts";
import { HUNCH_SUSPICION, discoversUnaided, hunchSuspicion, plantable, waitedDays } from "../../src/rules/hunch.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { countGeneration } from "../../src/sim/era.ts";
import { createState } from "../../src/sim/state.ts";
import { CLOCK_SHARE, clockShare, householdHas } from "../../src/sim/village-tools.ts";

test("both wait for the Renaissance and their prerequisite", () => {
  const known = ["kiln", "iron", "ironaxe"];
  for (const rung of ["spyglass", "clock"]) {
    assert.ok(!plantable(known, 1).includes(rung), rung);
    assert.ok(plantable(known, 2).includes(rung), rung);
    assert.ok(!plantable([], 2).includes(rung), rung);
  }
});

test("a clock anywhere in the household speeds skilled work only", () => {
  const state = createState(7);
  assert.equal(clockShare(state, true), 1);
  state.actors[state.actors.length - 1]!.tools.clock = 1;
  assert.ok(householdHas(state, "clock"));
  assert.equal(clockShare(state, true), CLOCK_SHARE);
  assert.equal(clockShare(state, false), 1);
  state.actors[state.actors.length - 1]!.dead = true;
  assert.equal(clockShare(state, true), 1);
});

test("the press waits on the clock and halves what a planted idea raises", () => {
  assert.ok(!plantable(["kiln", "iron", "ironaxe"], 2).includes("press"));
  assert.ok(plantable(["kiln", "iron", "ironaxe", "clock"], 2).includes("press"));
  assert.ok(hunchSuspicion(true) < hunchSuspicion(false));
  assert.equal(hunchSuspicion(false), HUNCH_SUSPICION);
});

test("a new era's rungs wait from its opening day", () => {
  assert.equal(waitedDays("press", 200, 2, 190), 10);
  assert.equal(waitedDays("plough", 200, 2, 190), 200);
  assert.equal(waitedDays("hoe", 200, 2, 190), 200);
  assert.ok(!discoversUnaided("press", 0.1, waitedDays("press", 200, 2, 190)));
  assert.ok(discoversUnaided("press", 0.1, waitedDays("press", 235, 2, 190)));
  assert.equal(cleanEra({ index: 2, since: 190 }).since, 190);

  const state = createState(7);
  state.step = 100 * STEPS_PER_DAY;
  state.parasite.era.length = 3;
  state.parasite.era.generation = 2;
  const hero = state.actors[0]!;
  hero.dead = true;
  countGeneration(state, hero, []);
  assert.equal(state.parasite.era.since, 100);
});
