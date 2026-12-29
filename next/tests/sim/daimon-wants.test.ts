import assert from "node:assert/strict";
import { test } from "node:test";
import * as D from "../../src/rules/daimon.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { acceptOffer } from "../../src/sim/daimon-offers.ts";
import { daimonOf } from "../../src/sim/daimon-state.ts";
import { holdRite, riteReason, shared, updateWants } from "../../src/sim/daimon-wants.ts";
import { addItem, countOf } from "../../src/sim/inventory.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { startColony } from "../../src/sim/colony.ts";
import { createIslandState } from "../helpers/island-state.ts";

function play() {
  const state = createIslandState(7);
  startColony(state);
  state.step = STEPS_PER_DAY * 3 + 6 * STEPS_PER_OLD_TICK;
  const hero = state.actors[0]!;
  return { state, hero, daimon: daimonOf(state) };
}

test("a want is posed, survives a save, and lapsing is a refusal", () => {
  const { state, hero, daimon } = play();
  updateWants(state, hero, []);
  assert.ok(daimon.want);
  const loaded = parseSave(serializeSave(state));
  assert.equal(loaded.ok && loaded.state.daimon?.want?.kind, daimon.want.kind);
  daimon.want = { kind: "cave", until: state.step };
  updateWants(state, hero, []);
  assert.equal(daimon.want, undefined);
  assert.ok((daimon.spiteUntil ?? 0) > state.step);
  assert.ok((daimon.wantAt ?? 0) >= state.step + 3 * STEPS_PER_DAY);
});

test("a fulfilled want pays for the next offer", () => {
  const { state, hero, daimon } = play();
  daimon.want = { kind: "hoard", until: state.step };
  updateWants(state, hero, []);
  assert.equal(daimon.hold, D.HOLD_START + D.WANT_HOLD);
  assert.ok(daimon.freeOffer);
  daimon.offer = { kind: "strength", until: state.step + D.OFFER_RING };
  acceptOffer(state, hero, []);
  assert.equal(daimon.hold, D.HOLD_START + D.WANT_HOLD);
  assert.equal(hero.mind.strain, 0);
  assert.equal(daimon.freeOffer, undefined);
});

test("sharing food spites the want to keep it", () => {
  const { state, hero, daimon } = play();
  daimon.want = { kind: "hoard", until: state.step + 100 };
  shared(state, hero);
  updateWants(state, hero, []);
  assert.ok((daimon.spiteUntil ?? 0) > state.step);
});

test("the rite costs food, lowers hold, and waits a week", () => {
  const { state, hero, daimon } = play();
  const well = state.entities.find((e) => e.kind === "site" && e.species === "well")
    ?? (() => { const e = { ...state.entities[0]!, kind: "site", species: "well" }; state.entities.push(e); return e; })();
  well.x = hero.x;
  well.y = hero.y;
  daimon.hold = 60;
  addItem(state, hero, "berries", 3, []);
  const before = countOf(hero, "berries");
  assert.equal(holdRite(state, hero, []), null);
  assert.equal(daimon.hold, 60 - D.RITE_HOLD);
  assert.equal(countOf(hero, "berries"), before - D.RITE_FOOD);
  assert.match(riteReason(state, hero) ?? "", /week/);
});
