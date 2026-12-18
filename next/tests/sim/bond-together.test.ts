// Bond from treatment (todo #12): time together warms bond only up to
// a cap and only under a hero the party does not read as selfish.
import assert from "node:assert/strict";
import { test } from "node:test";
import { TOGETHER_BOND_CAP } from "../../src/rules/bonds.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function setup(): { state: SimState; a: ActorState } {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  const a = state.actors[1] as ActorState;
  a.x = hero.x;
  a.y = hero.y;
  a.traits = [];
  a.rel.together = 23; // the next tick completes a day together
  a.rel.bond = 40;
  state.step = 750;
  return { state, a };
}

test("a fair hero's day together still warms a middling bond", () => {
  const { state, a } = setup();
  step(state, []);
  assert.equal(a.rel.together, 24);
  assert.ok(a.rel.bond > 40, `bond ${a.rel.bond}`);
});

test("time together alone never warms bond past the cap", () => {
  const { state, a } = setup();
  a.rel.bond = TOGETHER_BOND_CAP;
  step(state, []);
  assert.equal(a.rel.together, 24, "the day still counts");
  assert.equal(a.rel.bond, TOGETHER_BOND_CAP, "but earns no more bond");
});

test("a selfish hero gets no warmth from time together", () => {
  const { state, a } = setup();
  state.conduct.score = 20;
  step(state, []);
  assert.equal(a.rel.together, 24);
  assert.ok(a.rel.bond <= 40, `bond ${a.rel.bond}`);
});
