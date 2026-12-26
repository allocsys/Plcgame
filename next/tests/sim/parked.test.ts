import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { step } from "../../src/sim/step.ts";
import { createState } from "../../src/sim/state.ts";

// Carriers are part of new play since RW-8.
test("new play: the thread spreads to a close companion", () => {
  for (const newPlay of [false, true]) {
    const state = createState(7);
    step(state, [{ kind: "recruit", actor: state.actors[0]!.id, candidate: 0 }]);
    state.newPlay = newPlay;
    state.parasite.level = 6;
    const [host, mate] = state.actors;
    assert.ok(host && mate);
    mate.rel.bond = 100;
    for (let n = 0; n < STEPS_PER_OLD_TICK + 1; n++) {
      mate.x = host.x;
      mate.y = host.y;
      step(state, []);
    }
    assert.equal(mate.mind.infection.exposure > 0 || mate.mind.infection.stage !== "none", true);
  }
});
