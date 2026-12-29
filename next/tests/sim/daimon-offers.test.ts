import assert from "node:assert/strict";
import { test } from "node:test";
import * as D from "../../src/rules/daimon.ts";
import { skillLevelFromXp } from "../../src/rules/actions.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { acceptOffer, wantedOffer } from "../../src/sim/daimon-offers.ts";
import { daimonOf, fleetSpeed } from "../../src/sim/daimon-state.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { step } from "../../src/sim/step.ts";
import { startColony } from "../../src/sim/colony.ts";
import { createIslandState } from "../helpers/island-state.ts";

function play(level = 1) {
  const state = createIslandState(7);
  startColony(state);
  state.step = STEPS_PER_DAY * 3 + 6 * STEPS_PER_OLD_TICK;
  state.parasite.level = level;
  const hero = state.actors[0]!;
  return { state, hero, daimon: daimonOf(state) };
}

test("an empty need brings Endure only once it is unlocked", () => {
  const { state, hero } = play(1);
  hero.needs.thirst = 0;
  assert.notEqual(wantedOffer(state, hero), "endure");
  state.parasite.level = 2;
  assert.equal(wantedOffer(state, hero), "endure");
});

test("Endure stops the empty need from hurting, at the large price", () => {
  const { state, hero, daimon } = play(2);
  hero.needs.thirst = 0;
  daimon.offer = { kind: "endure", until: state.step + D.OFFER_RING };
  assert.equal(acceptOffer(state, hero, []), null);
  assert.equal(daimon.hold, D.HOLD_START + D.LARGE_COST.hold);
  assert.ok(hero.mind.strain < D.LARGE_COST.strain, "cheaper above level 1");
  const hp = hero.needs.hp;
  for (let n = 0; n < 100; n++) step(state, []);
  assert.ok(hero.needs.hp >= hp);
  assert.equal(parseSaved(state)?.spare?.need, "thirst");
});

const parseSaved = (state: ReturnType<typeof play>["state"]) => {
  const loaded = parseSave(serializeSave(state));
  return loaded.ok ? loaded.state.daimon : undefined;
};

test("Flight gives a fast pace for a short while", () => {
  const { state, hero, daimon } = play(2);
  daimon.offer = { kind: "flight", until: state.step + D.OFFER_RING };
  acceptOffer(state, hero, []);
  assert.equal(fleetSpeed(state, hero), D.FLIGHT_SPEED);
  state.step += D.BOOST_STEPS.flight;
  assert.equal(fleetSpeed(state, hero), null);
});

test("Knowing raises one skill level", () => {
  const { state, hero, daimon } = play(3);
  const before = skillLevelFromXp(hero.skillXp.crafting);
  daimon.offer = { kind: "knowing", until: state.step + D.OFFER_RING };
  acceptOffer(state, hero, []);
  assert.equal(skillLevelFromXp(hero.skillXp.crafting), before + 1);
});
