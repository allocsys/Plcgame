import test from "node:test";
import assert from "node:assert/strict";
import { generateCandidate } from "../../src/rules/companions.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { isNightAtStep } from "../../src/rules/weather.ts";
import { addCompanion } from "../../src/sim/companions.ts";
import { daimonOf } from "../../src/sim/daimon-state.ts";
import { enterNewPlay } from "../../src/sim/enter-play.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { answerHunter, READY, updateHunter } from "../../src/sim/hunter.ts";
import { createState } from "../../src/sim/state.ts";

function hunt() {
  const state = createState(1);
  enterNewPlay(state);
  const hero = state.actors[0]!;
  const events: SimEvent[] = [];
  const mate = addCompanion(state, generateCandidate(() => 0.5, [hero.name]), hero.x + 1, hero.y, "follow", events)!;
  daimonOf(state).seen = { [mate.id]: { signs: 2 } };
  updateHunter(state, events);
  return { state, hero, mate, events };
}

test("two signs make a companion start watching", () => {
  const { state, mate } = hunt();
  assert.equal(state.parasite.purger.hunter, mate.id);
});

test("left alone he builds up, then acts at night when close", () => {
  const { state, hero, mate, events } = hunt();
  for (const day of [1, 2]) { state.step = day * STEPS_PER_DAY + 20; updateHunter(state, events); }
  assert.equal(state.parasite.purger.heat, READY);
  while (!isNightAtStep(state.step)) state.step += 20;
  mate.x = hero.x; mate.y = hero.y;
  const strain = hero.mind.strain;
  updateHunter(state, events);
  assert.ok(hero.mind.strain > strain);
  assert.equal(state.parasite.purger.hunter, null);
});

test("reassurance needs trust; forgetting costs hold", () => {
  const { state, mate, events } = hunt();
  mate.rel.bond = 10;
  assert.ok(answerHunter(state, "reassure", events));
  const hold = daimonOf(state).hold;
  assert.equal(answerHunter(state, "cloud", events), null);
  assert.ok(daimonOf(state).hold > hold);
  assert.equal(state.parasite.purger.hunter, null);
  updateHunter(state, events);
  assert.equal(state.parasite.purger.hunter, null);
});
