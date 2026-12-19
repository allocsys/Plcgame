import assert from "node:assert/strict";
import { test } from "node:test";
import { COLLECT_COST, DEBT_CAP, FAVOR_DEBT, SOUR_HOSTILE } from "../../src/rules/debt.ts";
import { signable } from "../../src/rules/signs.ts";
import { makeEntity } from "../../src/sim/entity-state.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { DEBT_LIST_MAX, DEBT_RANGE, debtModel } from "../../src/ui/debt-model.ts";
import { voiceModel } from "../../src/ui/voice-model.ts";

// An island with nothing the voice can point him at, and a host who
// knows the voice and has no need of his own to see to first.
function fresh(): { state: SimState; host: ActorState } {
  const state = createState(81);
  for (let i = state.entities.length - 1; i >= 0; i -= 1) {
    const entity = state.entities[i];
    if (entity && signable(String(entity.kind))) state.entities.splice(i, 1);
  }
  const host = state.actors[0] as ActorState;
  host.mind.path = "ally";
  host.mood = 70;
  host.needs.hunger = 100;
  host.needs.thirst = 100;
  host.needs.warmth = 100;
  host.needs.energy = 100;
  host.needs.hp = host.needs.maxHp;
  return { state, host };
}

function put(state: SimState, kind: string, dx: number, dy = 0): number {
  const host = state.actors[0];
  assert.ok(host);
  const id = Math.max(0, ...state.entities.map((e) => e.id)) + 1;
  state.entities.push(makeEntity(id, kind, host.x + dx, host.y + dy));
  return id;
}
const rejected = (events: ReturnType<typeof step>): boolean => events.some((e) => e.type === "commandRejected");

test("debt rows: hidden until he knows the voice, and gone when it has no host", () => {
  const { state, host } = fresh();
  host.mind.path = "none";
  assert.equal(debtModel(state).visible, false);
  host.mind.path = "cowed";
  assert.equal(debtModel(state).visible, false);
  host.mind.path = "partner";
  assert.equal(debtModel(state).visible, true);
  state.parasite.adrift = { sinceStep: 0 };
  assert.equal(debtModel(state).visible, false);
});

test("debt rows: with too little debt every collect says why, with enough it is open", () => {
  const { state } = fresh();
  put(state, "bush", 3);
  state.parasite.debt = COLLECT_COST - 1;
  const poor = debtModel(state);
  assert.ok(poor.reason);
  assert.equal(poor.options.length, 1);
  state.parasite.debt = COLLECT_COST + 10;
  const rich = debtModel(state);
  assert.equal(rich.reason, null);
  assert.equal(rich.debt, COLLECT_COST + 10);
  assert.equal(rich.cost, COLLECT_COST);
});

test("debt rows: the collect command spends the debt and is accepted by the sim", () => {
  const { state } = fresh();
  put(state, "water", 2);
  state.parasite.debt = 60;
  const option = debtModel(state).options[0];
  assert.ok(option);
  assert.equal(rejected(step(state, [option.collect])), false);
  assert.equal(state.parasite.debt, 60 - COLLECT_COST);
  assert.equal(debtModel(state).sour, 1);
});

test("debt rows: his ask shows, and answering it is a favor that closes the ask", () => {
  const { state, host } = fresh();
  put(state, "tree", 3);
  assert.equal(debtModel(state).asking, false);
  state.parasite.ask = state.step;
  const model = debtModel(state);
  assert.equal(model.asking, true);
  const option = model.options[0];
  assert.ok(option);
  assert.equal(option.answer.kind, "nudge");
  assert.equal(rejected(step(state, [option.answer])), false);
  assert.equal(host.mind.strain, 0, "an answer to his ask costs no strain");
  // Taken, it is a favor and the ask closes; put off or refused, it stays open.
  if (state.parasite.debt > 0) {
    assert.equal(state.parasite.debt, FAVOR_DEBT);
    assert.equal(debtModel(state).asking, false);
  }
});

test("debt rows: one collection from turning him hostile is flagged", () => {
  const { state } = fresh();
  state.parasite.sour = SOUR_HOSTILE - 2;
  assert.equal(debtModel(state).nearHostile, false);
  state.parasite.sour = SOUR_HOSTILE - 1;
  assert.equal(debtModel(state).nearHostile, true);
});

test("debt rows: asleep nothing can be collected and no options are built; the list is capped and in range", () => {
  const { state, host } = fresh();
  state.parasite.debt = DEBT_CAP;
  const far = put(state, "tree", DEBT_RANGE + 4);
  for (let i = 0; i < DEBT_LIST_MAX + 2; i += 1) put(state, "rocks", 2 + i);
  const awake = debtModel(state);
  assert.equal(awake.options.length, DEBT_LIST_MAX);
  assert.ok(!awake.options.some((o) => o.id === far));
  host.asleep = true;
  const asleep = debtModel(state);
  assert.deepEqual(asleep.options, []);
  assert.ok(asleep.reason);
});

test("debt rows: the Voice sheet model carries them", () => {
  const { state } = fresh();
  assert.deepEqual(voiceModel(state).debt, debtModel(state));
});
