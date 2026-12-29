import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActorState } from "../../src/sim/state.ts";
import { startColony } from "../../src/sim/colony.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

test("begun colony: a carrier is taken, watchers get a sign, and he comes to", () => {
  const state = createState(5);
  startColony(state);
  const hero = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  const [man, watcher] = state.actors.slice(1) as [ActorState, ActorState];
  for (const mate of [man, watcher]) { mate.x = hero.x + 1; mate.y = hero.y; }
  man.mind.infection.stage = "carrier";
  state.parasite.focus = 40;
  step(state, [{ kind: "overshadow", actor: man.id, order: { kind: "stop", actor: man.id } }]);
  assert.ok(state.parasite.overshadow);
  assert.equal(state.daimon?.seen?.[watcher.id]?.signs, 1);
  for (let n = 0; n < 1000 && state.parasite.overshadow; n++) step(state, []);
  assert.equal(state.parasite.overshadow, null);
});
