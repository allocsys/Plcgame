import assert from "node:assert/strict";
import { test } from "node:test";
import { SIGN_FOCUS, SIGN_RANGE } from "../../src/rules/signs.ts";
import { makeEntity } from "../../src/sim/entity-state.ts";
import { createState } from "../../src/sim/state.ts";
import type { SimState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { SIGN_LIST_MAX, signCost, signModel } from "../../src/ui/sign-model.ts";

function put(state: SimState, kind: string, dx: number, dy = 0): number {
  const host = state.actors[0];
  assert.ok(host);
  const id = Math.max(0, ...state.entities.map((e) => e.id)) + 1;
  state.entities.push(makeEntity(id, kind, host.x + dx, host.y + dy));
  return id;
}

test("sign picker: lists only stirrable things in range, nearest first", () => {
  const state = createState(41);
  const far = put(state, "bush", SIGN_RANGE + 3);
  const near = put(state, "water", 2);
  const mid = put(state, "tree", 5);
  put(state, "campfire", 1);
  const model = signModel(state);
  const ids = model.targets.map((t) => t.id);
  assert.ok(ids.includes(near) && ids.includes(mid));
  assert.ok(!ids.includes(far), "out of range is not offered");
  assert.ok(ids.indexOf(near) < ids.indexOf(mid), "nearest first");
  assert.ok(model.targets.every((t) => t.kind !== "campfire"));
});

test("sign picker: an offered thing with focus and no cooldown can be stirred", () => {
  const state = createState(41);
  const bush = put(state, "bush", 3);
  const target = signModel(state).targets.find((t) => t.id === bush);
  assert.ok(target);
  assert.equal(target.reason, null);
  assert.equal(signCost(state), SIGN_FOCUS);
  // and the command it sends is accepted by the sim
  const events = step(state, [{ kind: "sign", target: bush }]);
  assert.equal(events.some((e) => e.type === "commandRejected"), false);
});

test("sign picker: with no focus every row says why not", () => {
  const state = createState(41);
  put(state, "bush", 3);
  state.parasite.focus = 0;
  const model = signModel(state);
  assert.equal(model.blocked, null);
  assert.ok(model.targets.every((t) => t.reason !== null));
});

test("sign picker: right after a sign the cooldown shows, and he must be awake", () => {
  const state = createState(41);
  const a = put(state, "bush", 3);
  put(state, "tree", 4);
  step(state, [{ kind: "sign", target: a }]);
  const after = signModel(state);
  assert.ok(after.blocked !== null || after.targets.every((t) => t.reason !== null));
  const sleepy = createState(41);
  put(sleepy, "bush", 3);
  const host = sleepy.actors[0];
  assert.ok(host);
  host.asleep = true;
  assert.equal(signModel(sleepy).blocked, "he is asleep");
});

test("sign picker: the list is capped and the dead host or adrift voice offers nothing", () => {
  const state = createState(41);
  for (let i = 0; i < SIGN_LIST_MAX + 4; i += 1) put(state, "rocks", 1 + (i % 5), i % 3);
  assert.equal(signModel(state).targets.length, SIGN_LIST_MAX);
  state.parasite.adrift = { sinceStep: 0 };
  const adrift = signModel(state);
  assert.equal(adrift.targets.length, 0);
  assert.equal(adrift.blocked, "the voice has no host");
});
