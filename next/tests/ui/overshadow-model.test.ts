import assert from "node:assert/strict";
import { test } from "node:test";
import { OVERSHADOW_FOCUS } from "../../src/rules/overshadow.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { overshadowModel } from "../../src/ui/overshadow-model.ts";
import { voiceModel } from "../../src/ui/voice-model.ts";

function party(seed: number): { state: SimState; hero: ActorState; crew: [ActorState, ActorState] } {
  const state = createState(seed);
  const hero = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  const crew = state.actors.slice(1) as [ActorState, ActorState];
  assert.equal(crew.length, 2);
  for (const mate of crew) {
    mate.x = hero.x + 1;
    mate.y = hero.y;
    mate.rel.bond = 80;
    mate.needs.hunger = 100;
    mate.needs.thirst = 100;
    mate.needs.warmth = 100;
    mate.needs.energy = 100;
  }
  return { state, hero, crew };
}
const makeCarrier = (mate: ActorState): void => {
  mate.mind.infection.stage = "carrier";
  mate.mind.infection.sinceStep = 0;
};
const rejected = (events: SimEvent[]): boolean => events.some((e) => e.type === "commandRejected");

test("overshadow buttons: nothing to show for a fresh voice with no carrier", () => {
  const model = overshadowModel(createState(71));
  assert.equal(model.visible, false);
  assert.deepEqual(model.targets, []);
  const state = createState(71);
  state.parasite.level = 3;
  assert.equal(overshadowModel(state).visible, true, "a carrier is within reach of the level");
});

test("overshadow buttons: a carrier is offered with two orders, and both are accepted", () => {
  const { state, crew } = party(72);
  const [plain, mate] = crew;
  makeCarrier(mate);
  const model = overshadowModel(state);
  assert.deepEqual(model.targets.map((t) => t.id), [mate.id], "a plain companion is not listed");
  assert.ok(!model.targets.some((t) => t.id === plain.id));
  const target = model.targets[0];
  assert.ok(target);
  assert.equal(target.reason, null);
  assert.deepEqual(target.orders.map((o) => o.id), ["come", "stop"]);
  assert.equal(model.cost, OVERSHADOW_FOCUS);
  for (const order of target.orders) {
    const fresh = party(72);
    makeCarrier(fresh.crew[1]);
    assert.equal(rejected(step(fresh.state, [order.command])), false, order.id);
  }
});

test("overshadow buttons: with no focus the row says why", () => {
  const { state, crew } = party(73);
  makeCarrier(crew[0]);
  state.parasite.focus = OVERSHADOW_FOCUS - 1;
  const target = overshadowModel(state).targets[0];
  assert.ok(target);
  assert.match(target.reason ?? "", /focus/);
});

test("overshadow buttons: while he is held his orders are free, and nobody else can be taken", () => {
  const { state, crew } = party(74);
  const [mate, other] = crew;
  makeCarrier(mate);
  makeCarrier(other);
  const first = overshadowModel(state).targets.find((t) => t.id === mate.id);
  assert.ok(first);
  step(state, [first.orders[0]?.command as never]);
  state.parasite.focus = 0;
  const after = overshadowModel(state);
  const held = after.targets.find((t) => t.id === mate.id);
  const waiting = after.targets.find((t) => t.id === other.id);
  assert.ok(held && waiting);
  assert.equal(held.taken, true);
  assert.equal(held.reason, null, "a follow-up is free");
  assert.match(waiting.reason ?? "", /already holds/);
});

test("overshadow buttons: the host is listed only on the Partner path, with a stop order", () => {
  const { state, hero } = party(75);
  assert.ok(!overshadowModel(state).targets.some((t) => t.id === hero.id));
  (hero.mind as { path: string }).path = "partner";
  const target = overshadowModel(state).targets.find((t) => t.id === hero.id);
  assert.ok(target);
  assert.equal(target.host, true);
  assert.deepEqual(target.orders.map((o) => o.id), ["stop"]);
  assert.equal(rejected(step(state, [target.orders[0]?.command as never])), false);
});

test("overshadow buttons: an adrift voice offers nothing, and the Voice sheet model carries it", () => {
  const { state, crew } = party(76);
  makeCarrier(crew[0]);
  assert.deepEqual(voiceModel(state).overshadow, overshadowModel(state));
  state.parasite.adrift = { sinceStep: 0 };
  const model = overshadowModel(state);
  assert.equal(model.visible, false);
  assert.equal(model.blocked, "the voice has no host");
});
