// Party roster: which row is open. Pure choice, no DOM.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { openRow } from "../../src/ui/hud-party-roster.ts";
import { companionSheetModel } from "../../src/ui/party-model.ts";

function party() {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  for (const actor of state.actors.slice(1)) {
    actor.needs.hunger = 90;
    actor.needs.thirst = 90;
    actor.needs.warmth = 90;
    actor.needs.energy = 90;
  }
  return state;
}

test("roster: with nobody in need the first companion opens", () => {
  const state = party();
  const rows = companionSheetModel(state);
  assert.equal(openRow({ focus: null }, rows), rows[0]?.id);
});

test("roster: a companion with a low need opens first", () => {
  const state = party();
  const second = state.actors[2] as ActorState;
  second.needs.thirst = 5;
  const rows = companionSheetModel(state);
  assert.equal(openRow({ focus: null }, rows), second.id);
});

test("roster: the player's choice wins, including closing everything", () => {
  const state = party();
  const rows = companionSheetModel(state);
  const last = rows[rows.length - 1];
  assert.equal(openRow({ focus: last?.id ?? 0 }, rows), last?.id);
  assert.equal(openRow({ focus: "all" }, rows), "all");
  assert.equal(openRow({ focus: "none" }, rows), "none");
});

test("roster: a companion who has left falls back to the default", () => {
  const state = party();
  const rows = companionSheetModel(state);
  assert.equal(openRow({ focus: 99999 }, rows), rows[0]?.id);
});

test("roster: with no companions nothing is open", () => {
  assert.equal(openRow({ focus: null }, []), "none");
});
