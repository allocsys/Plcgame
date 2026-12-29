import test from "node:test";
import assert from "node:assert/strict";
import { hardness } from "../../src/sim/hardness.ts";
import { startColony } from "../../src/sim/colony.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

test("difficulty scales the host drain in a begun colony only", () => {
  const drained = (level: "gentle" | "normal" | "harsh") => {
    const state = createState(1);
    startColony(state);
    state.parasite.difficulty = level;
    const hero = state.actors[0]!;
    const before = hero.needs.thirst;
    for (let i = 0; i < 200; i++) step(state, []);
    return before - hero.needs.thirst;
  };
  assert.ok(drained("gentle") < drained("normal"));
  assert.ok(drained("normal") < drained("harsh"));
  const old = createState(1);
  old.parasite.difficulty = "harsh";
  assert.equal(hardness(old, old.actors[0]), 1);
});
