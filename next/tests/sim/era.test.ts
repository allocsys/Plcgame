// Host generations (plan.md 17, ERA-1).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ADRIFT_WINDOW_STEPS } from "../../src/rules/adrift.ts";
import { DORMANT_SLEEP_STEPS } from "../../src/rules/dormant.ts";
import { rollEraLength, startEra } from "../../src/rules/era.ts";
import { surfaceSites } from "../../src/sim/dormant.ts";
import { followVoice } from "../../src/sim/host-change.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function party(seed = 7) {
  const state = createState(seed);
  const hero = state.actors[0] as ActorState;
  step(state, [{ kind: "recruit", actor: hero.id, candidate: 0 }]);
  return { state, hero, other: state.actors[1] as ActorState };
}

test("a fresh voice has lost no host", () => {
  assert.deepEqual(createState(7).parasite.era, startEra());
});

test("leaving a living host is not a generation", () => {
  const { state, hero, other } = party();
  followVoice(state, hero, other, []);
  assert.equal(state.parasite.era.generation, 0);
});

test("a host lost to death is one generation, a dormant wait adds none", () => {
  const { state, hero, other } = party();
  hero.needs.hp = 0.001;
  hero.needs.thirst = 0;
  for (let n = 0; n < 200; n++) step(state, []);
  const adrift = state.parasite.adrift;
  assert.ok(hero.dead && adrift && !adrift.dormant);
  assert.equal(state.parasite.era.generation, 0, "not until the voice has a new host");
  adrift.sinceStep = state.step - ADRIFT_WINDOW_STEPS;
  step(state, []);
  const asleep = state.parasite.adrift;
  assert.ok(asleep?.dormant);
  asleep.sinceStep -= DORMANT_SLEEP_STEPS;
  const site = surfaceSites(state)[0];
  assert.ok(site);
  other.x = site.x; other.y = site.y;
  step(state, []);
  assert.equal(state.parasite.adrift, null, "it woke");
  assert.equal(state.parasite.era.generation, 1);
  assert.equal(state.parasite.era.length, rollEraLength(state.seed, 0));
});
