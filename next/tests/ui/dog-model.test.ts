import assert from "node:assert/strict";
import { test } from "node:test";
import { DOG_ERRAND_COOLDOWN_STEPS, DOG_ERRAND_FOCUS, DOG_ERRAND_RANGE, DOG_MIN_LEVEL } from "../../src/rules/dog-host.ts";
import { signable } from "../../src/rules/signs.ts";
import { makeEntity } from "../../src/sim/entity-state.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { DOG_LIST_MAX, dogModel } from "../../src/ui/dog-model.ts";
import { voiceModel } from "../../src/ui/voice-model.ts";

// A host with a tamed dog at his side and nothing the voice can stir
// nearby, so each test places what it needs.
function dogWorld(): { state: SimState; host: ActorState } {
  const state = createState(91);
  for (let i = state.entities.length - 1; i >= 0; i -= 1) {
    const entity = state.entities[i];
    if (entity && signable(String(entity.kind))) state.entities.splice(i, 1);
  }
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
  state.parasite.focus = 100;
  return { state, host };
}
const dogOf = (state: SimState) => state.entities.find((e) => e.kind === "dog") as NonNullable<ReturnType<SimState["entities"]["find"]>>;
const stage = (state: SimState, value: "none" | "seeded" | "carrier"): void => {
  state.parasite.dog.inf.stage = value;
  state.parasite.dog.inf.sinceStep = 0;
};
function put(state: SimState, kind: string, x: number, y: number): number {
  const id = allocateId(state);
  state.entities.push(makeEntity(id, kind, x, y, ""));
  return id;
}
const rejected = (events: ReturnType<typeof step>): boolean => events.some((e) => e.type === "commandRejected");

test("dog errands: hidden until the thread is in him, a note while it is only seeded", () => {
  const { state } = dogWorld();
  assert.equal(dogModel(state).visible, false, "no thread");
  stage(state, "seeded");
  const seeded = dogModel(state);
  assert.equal(seeded.visible, true);
  assert.equal(seeded.carrier, false);
  assert.deepEqual(seeded.options, []);
  assert.ok(seeded.reason);
  stage(state, "carrier");
  state.dog.state = "wild";
  assert.equal(dogModel(state).visible, false, "an untamed dog is not a scout");
});

test("dog errands: a carrier offers the nearest things in range, and the sim takes the command", () => {
  const { state, host } = dogWorld();
  stage(state, "carrier");
  const far = put(state, "tree", host.x + DOG_ERRAND_RANGE + 5, host.y);
  const near = put(state, "water", host.x + 6, host.y); // far enough that he is still on the way
  for (let i = 0; i < DOG_LIST_MAX + 2; i += 1) put(state, "rocks", host.x + 7 + i, host.y + 1);
  const model = dogModel(state);
  assert.equal(model.carrier, true);
  assert.equal(model.reason, null);
  assert.equal(model.cost, DOG_ERRAND_FOCUS);
  assert.equal(model.options.length, DOG_LIST_MAX);
  assert.equal(model.options[0]?.id, near);
  assert.ok(!model.options.some((o) => o.id === far));
  const command = model.options[0]?.command;
  assert.ok(command);
  assert.equal(rejected(step(state, [command])), false);
  assert.equal(state.parasite.dog.errand !== null, true);
  const away = dogModel(state);
  assert.equal(away.away, true);
  assert.match(away.reason ?? "", /away/);
});

test("dog errands: no focus and the rest between errands each show as a reason", () => {
  const { state, host } = dogWorld();
  stage(state, "carrier");
  put(state, "bush", host.x + 2, host.y);
  state.parasite.focus = DOG_ERRAND_FOCUS - 1;
  assert.match(dogModel(state).reason ?? "", /focus/);
  state.parasite.focus = 100;
  state.parasite.dog.last = state.step;
  assert.match(dogModel(state).reason ?? "", /rest/);
  state.parasite.dog.last = state.step - DOG_ERRAND_COOLDOWN_STEPS;
  assert.equal(dogModel(state).reason, null);
});

test("dog errands: in the lifeboat the list is from where the dog stands, not the dead host", () => {
  const { state, host } = dogWorld();
  stage(state, "carrier");
  const dog = dogOf(state);
  dog.x = host.x + 40;
  dog.y = host.y;
  const nearHost = put(state, "bush", host.x + 2, host.y);
  const nearDog = put(state, "tree", dog.x + 2, dog.y);
  assert.equal(dogModel(state).options.some((o) => o.id === nearDog), false, "host's reach: the dog's tree is far");
  host.dead = true;
  state.parasite.adrift = { sinceStep: 0 };
  assert.match(dogModel(state).reason ?? "", /no host/);
  state.parasite.dog.inside = true;
  const inside = dogModel(state);
  assert.equal(inside.inside, true);
  assert.equal(inside.reason, null);
  assert.deepEqual(inside.options.map((o) => o.id), [nearDog]);
  assert.ok(!inside.options.some((o) => o.id === nearHost));
});

test("dog errands: the Voice sheet model carries them", () => {
  const { state } = dogWorld();
  stage(state, "carrier");
  assert.deepEqual(voiceModel(state).dog, dogModel(state));
});
