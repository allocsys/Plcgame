// The adrift panel shows the dog lifeboat (P7f-3, UI-6): when the host
// fell with the dog holding the thread, the voice rides in him and he can
// still run errands. The sheets are hidden while adrift, so the cue and
// the errand rows live in this model.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DOG_MIN_LEVEL } from "../../src/rules/dog-host.ts";
import type { Command } from "../../src/sim/commands.ts";
import { makeEntity } from "../../src/sim/entity-state.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { adriftModel } from "../../src/ui/adrift-model.ts";

function run(state: SimState, steps: number, commands: Command[] = []): void {
  step(state, commands);
  for (let n = 1; n < steps; n++) step(state, []);
}

// The host falls; the dog may or may not hold the thread.
function fall(carrierDog: boolean): SimState {
  const state = createState(7);
  const host = state.actors[0] as ActorState;
  host.needs.hunger = 100;
  host.needs.thirst = 100;
  host.needs.warmth = 100;
  host.needs.energy = 100;
  state.dog.state = "tamed";
  state.dog.hp = Math.max(state.dog.hp, 10);
  state.dog.trust = 80;
  state.dog.name = "Scout";
  state.entities = state.entities.filter((e) => e.kind !== "dog");
  state.entities.push(makeEntity(allocateId(state), "dog", host.x + 1, host.y, ""));
  state.parasite.level = DOG_MIN_LEVEL;
  run(state, 1, [
    { kind: "recruit", actor: host.id, candidate: 0 },
    { kind: "recruit", actor: host.id, candidate: 1 },
  ]);
  if (carrierDog) {
    state.parasite.dog.inf.stage = "carrier";
    state.parasite.dog.inf.sinceStep = 0;
  }
  host.needs.hp = 0.001;
  host.needs.thirst = 0;
  run(state, 200);
  assert.equal(host.dead, true);
  return state;
}

test("with the voice in the dog the adrift model carries the lifeboat cue and his errands", () => {
  const state = fall(true);
  assert.equal(state.parasite.dog.inside, true);
  const dog = state.entities.find((e) => e.kind === "dog");
  assert.ok(dog);
  const tree = allocateId(state);
  state.entities.push(makeEntity(tree, "tree", dog.x + 0.1, dog.y, "")); // the nearest thing to him
  state.parasite.focus = 100;
  const model = adriftModel(state);
  assert.ok(model);
  assert.ok(model.lifeboat, "the dog is the lifeboat");
  assert.equal(model.lifeboat.inside, true);
  assert.equal(model.lifeboat.name, "Scout");
  assert.ok(model.lifeboat.options.some((o) => o.id === tree));
  const command = model.lifeboat.options.find((o) => o.id === tree)?.command;
  assert.ok(command);
  const events = step(state, [command]);
  assert.equal(events.some((e) => e.type === "commandRejected"), false, "the errand goes out from the lifeboat");
});

test("a plain adrift voice has no lifeboat cue", () => {
  const state = fall(false);
  assert.equal(state.parasite.dog.inside, false);
  const model = adriftModel(state);
  assert.ok(model);
  assert.equal(model.lifeboat, null);
});
