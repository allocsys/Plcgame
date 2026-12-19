import assert from "node:assert/strict";
import { test } from "node:test";
import { DREAM_GAP_STEPS } from "../../src/rules/dream-nudge.ts";
import { signable } from "../../src/rules/signs.ts";
import { makeEntity } from "../../src/sim/entity-state.ts";
import { createState } from "../../src/sim/state.ts";
import type { SimState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { DREAM_LIST_MAX, DREAM_RANGE, dreamModel } from "../../src/ui/dream-model.ts";
import { voiceModel } from "../../src/ui/voice-model.ts";

// A fresh island already has bushes and trees near the host: start from
// one with nothing to dream of, then place what each test needs.
function fresh(): SimState {
  const state = createState(61);
  for (let i = state.entities.length - 1; i >= 0; i -= 1) {
    const entity = state.entities[i];
    if (entity && signable(String(entity.kind))) state.entities.splice(i, 1);
  }
  return state;
}

function put(state: SimState, kind: string, dx: number, dy = 0): number {
  const host = state.actors[0];
  assert.ok(host);
  const id = Math.max(0, ...state.entities.map((e) => e.id)) + 1;
  state.entities.push(makeEntity(id, kind, host.x + dx, host.y + dy));
  return id;
}

function asleep(state: SimState): void {
  const host = state.actors[0];
  assert.ok(host);
  host.asleep = true;
  host.needs.energy = 20;
}

test("dream cue: awake there is nothing to give, and no options are built", () => {
  const state = fresh();
  put(state, "bush", 3);
  const model = dreamModel(state);
  assert.equal(model.hasHost, true);
  assert.equal(model.asleep, false);
  assert.deepEqual(model.options, []);
  assert.equal(model.reason, null);
});

test("dream cue: asleep it offers the nearest things, capped, and the sim takes the command", () => {
  const state = fresh();
  const far = put(state, "tree", DREAM_RANGE + 4);
  const near = put(state, "water", 2);
  for (let i = 0; i < DREAM_LIST_MAX + 2; i += 1) put(state, "rocks", 3 + i);
  asleep(state);
  const model = dreamModel(state);
  assert.equal(model.asleep, true);
  assert.equal(model.reason, null);
  assert.equal(model.options.length, DREAM_LIST_MAX);
  assert.equal(model.options[0]?.id, near);
  assert.ok(!model.options.some((o) => o.id === far), "out of reach is not offered");
  const command = model.options[0]?.command;
  assert.ok(command);
  const events = step(state, [command]);
  assert.equal(events.some((e) => e.type === "commandRejected"), false);
  assert.equal(state.parasite.dreams, 1);
});

test("dream cue: one dream a night shows as a reason, and a run of dreams warns", () => {
  const state = fresh();
  put(state, "bush", 3);
  asleep(state);
  state.parasite.lastDream = state.step;
  assert.ok(dreamModel(state).reason, "he has dreamed enough tonight");
  state.parasite.lastDream = state.step - DREAM_GAP_STEPS;
  assert.equal(dreamModel(state).reason, null);
  state.parasite.dreams = 1;
  assert.equal(dreamModel(state).odd, false);
  state.parasite.dreams = 2;
  assert.equal(dreamModel(state).odd, true);
});

test("dream cue: a waiting dream shows, and an adrift voice has no host", () => {
  const state = fresh();
  const host = state.actors[0];
  assert.ok(host);
  assert.equal(dreamModel(state).waiting, false);
  host.mind.pending = {
    kind: "go", act: { t: "go", x: host.x + 2, y: host.y }, due: 0, waitIdle: true, until: 500, dream: true,
  };
  assert.equal(dreamModel(state).waiting, true);
  state.parasite.adrift = { sinceStep: 0 };
  const adrift = dreamModel(state);
  assert.equal(adrift.hasHost, false);
  assert.equal(adrift.reason, "the voice has no host");
});

test("dream cue: the Voice sheet model carries it", () => {
  const state = fresh();
  assert.deepEqual(voiceModel(state).dream, dreamModel(state));
});
