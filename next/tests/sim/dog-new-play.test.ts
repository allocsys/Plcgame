import test from "node:test";
import { makeEntity } from "../../src/sim/entity-state.ts";
import { allocateId, createState } from "../../src/sim/state.ts";
import assert from "node:assert/strict";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { enterNewPlay } from "../../src/sim/enter-play.ts";
import { step } from "../../src/sim/step.ts";

test("new play: a tamed dog near the host takes in the thread", () => {
  const state = createState(3);
  enterNewPlay(state);
  state.parasite.level = 6;
  state.dog.state = "tamed";
  state.dog.trust = 100;
  const host = state.actors[0]!;
  state.dog.hp = 10;
  const dog = makeEntity(allocateId(state), "dog", host.x, host.y, "");
  state.entities.push(dog);
  for (let n = 0; n <= STEPS_PER_OLD_TICK * 40; n++) {
    dog.x = host.x;
    dog.y = host.y;
    for (const need of Object.keys(host.needs) as (keyof typeof host.needs)[]) host.needs[need] = 100;
    step(state, []);
    if (state.parasite.dog.inf.stage !== "none") break;
  }
  assert.notEqual(state.parasite.dog.inf.stage, "none");
});
