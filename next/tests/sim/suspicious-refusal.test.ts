// P5: a Suspicious host (stage 3) refuses a thought that clashes with
// his nature the first time; insisting gets the normal roll.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CLASH_FIT, STAGE_AT } from "../../src/rules/mind.ts";
import { inspireFit, overridden } from "../../src/sim/inspire-fit.ts";
import type { SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function hero(state: SimState) {
  const actor = state.actors[0];
  assert.ok(actor);
  return actor;
}

// A fresh state whose "go here" thought clashes (low fit) without
// being overridden by a pressing need.
function clashing(suspicion: number): SimState {
  for (let hunger = 30; hunger >= 11; hunger--) {
    const state = createState(3);
    const who = hero(state);
    who.needs.hunger = hunger;
    who.needs.thirst = hunger; // two ignored needs: fit 0.5 - 2 * 0.15 = 0.2
    who.mind.suspicion = suspicion;
    const act = { t: "go", x: who.x, y: who.y } as const;
    if (!overridden(state, who, act) && inspireFit(state, who, act) < CLASH_FIT) return state;
  }
  throw new Error("no clashing setup found");
}

function nudgeGo(state: SimState): void {
  const who = hero(state);
  step(state, [{ kind: "nudge", actor: who.id, nudge: "go", x: who.x, y: who.y }]);
}

test("a suspicious host refuses a clashing thought the first time", () => {
  for (let seed = 0; seed < 20; seed++) {
    const state = clashing(STAGE_AT[1] + 1);
    state.rng = seed + 1;
    nudgeGo(state);
    assert.equal(hero(state).mind.pending, null, `seed ${seed} was not refused`);
    assert.equal(hero(state).mind.recent.length, 1);
  }
});

test("insisting after the refusal gets the normal roll", () => {
  let heard = 0;
  for (let seed = 0; seed < 40; seed++) {
    const state = clashing(STAGE_AT[1] + 1);
    state.rng = seed + 1;
    nudgeGo(state);
    nudgeGo(state);
    if (hero(state).mind.pending) heard += 1;
  }
  assert.ok(heard > 0, "some second tries get through");
});
