// P4: strain has a body. A strained host works slower (plan.md 5):
// headache -10%, pounding and worse -20%. Clear strain changes nothing,
// so every actor without nudges keeps today's timings.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STRAIN_HEADACHE, STRAIN_POUNDING } from "../../src/rules/mind.ts";
import { startAction } from "../../src/sim/actions.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";

function drinkSteps(strain: number): number {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  hero.needs.thirst = 10;
  hero.water.clean = 2;
  hero.inv.flask = 1;
  hero.mind.strain = strain;
  const result = startAction(state, hero, "drink", undefined, [] as SimEvent[]);
  assert.ok(result.ok, "drink starts");
  return result.ok ? result.action.totalSteps : 0;
}

test("strain: clear head works at normal pace", () => {
  assert.equal(drinkSteps(0), drinkSteps(STRAIN_HEADACHE - 1));
});

test("strain: a headache slows work, pounding slows it more", () => {
  const clear = drinkSteps(0);
  const headache = drinkSteps(STRAIN_HEADACHE);
  const pounding = drinkSteps(STRAIN_POUNDING);
  assert.ok(headache > clear, `headache ${headache} > clear ${clear}`);
  assert.ok(pounding > headache, `pounding ${pounding} > headache ${headache}`);
  assert.ok(Math.abs(pounding / clear - 1.25) < 0.1, "about 20% less work per step");
});
