// Turtle hunt (todo #25): a slow, shy-free shore animal that a plain hero
// can walk up to and take. It used to bolt from 0.9 tiles and slip out of
// reach during the stalk, so about 1 hunt in 5 landed.
import { createIslandState } from "../helpers/island-state.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { ANIMAL_MOVE, ANIMALS } from "../../src/rules/animals.ts";

import { step } from "../../src/sim/step.ts";

const SEEDS = 40;

test("a turtle does not bolt from a walker, it is slower than any other prey", () => {
  assert.equal(ANIMAL_MOVE.turtle.fleeRadius, 0);
  for (const kind of ["deer", "boar", "goat", "crab", "bird"] as const) {
    assert.ok(ANIMAL_MOVE.turtle.fleeSpeed < ANIMAL_MOVE[kind].fleeSpeed, `slower than ${kind}`);
  }
  assert.ok((ANIMALS.turtle.hunt ?? 0) >= 0.4, "an easy mark");
});

test("a novice hero takes a turtle on most first tries", () => {
  let tried = 0;
  let taken = 0;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const state = createIslandState(seed);
    const hero = state.actors[0];
    const turtle = state.entities.find((e) => e.kind === "animal" && e.species === "turtle");
    if (!hero || !turtle) continue;
    tried++;
    hero.order = { kind: "interact", target: turtle.id, x: turtle.x, y: turtle.y };
    for (let i = 0; i < 6000; i++) {
      step(state, []);
      if ((hero.inv.meat ?? 0) > 0 && (hero.inv.shell ?? 0) > 0) { taken++; break; }
      if (!hero.order && !hero.action) break;
    }
  }
  assert.ok(tried >= SEEDS / 2, `turtles exist on most seeds (${tried})`);
  assert.ok(taken / tried >= 0.6, `first-try success ${taken}/${tried}`);
});
