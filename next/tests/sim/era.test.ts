// Host generations (plan.md 17, ERA-1).
import assert from "node:assert/strict";
import { test } from "node:test";
import { ADRIFT_WINDOW_STEPS } from "../../src/rules/adrift.ts";
import { DORMANT_SLEEP_STEPS } from "../../src/rules/dormant.ts";
import { rollDormantYears, rollEraLength, rollLeapYears, startEra } from "../../src/rules/era.ts";
import { surfaceSites } from "../../src/sim/dormant.ts";
import { countGeneration, passYears } from "../../src/sim/era.ts";
import { cueMark, cuesSince } from "../../src/ui/cue-model.ts";
import { eraCardModel } from "../../src/ui/era-card-model.ts";
import { hashState } from "../../src/sim/hash.ts";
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
  assert.equal(state.parasite.era.year,
    startEra().year + rollLeapYears(state.seed, 0, 1) + rollDormantYears(state.seed, 1));
});

test("years pass: people age, land and game recover, stores and plots thin", () => {
  const { state, hero, other } = party();
  const age = other.age;
  hero.dead = true;
  const animal = state.entities.find((e) => e.kind === "animal");
  const tree = state.entities.find((e) => e.kind === "tree");
  assert.ok(animal && tree);
  animal.animalMode = "gone";
  animal.stocks.hunt = { left: 0, atStep: state.step };
  tree.stocks.chop = { left: 0, atStep: state.step };
  tree.stored = [{ item: "wood", count: 5, stockedStep: 0, storedStep: 0 }];
  tree.lit = true;
  passYears(state, 4, []);
  assert.equal(state.parasite.era.year, startEra().year + 4);
  assert.equal(other.age, age + 4);
  assert.equal(animal.animalMode, "graze");
  assert.equal(animal.stocks.hunt.left, 3);
  assert.equal(tree.stocks.chop.left, 6);
  assert.equal(tree.stored[0]?.count, 2, "halving floors (validate-2)");
});

test("a death leap moves the year by the seeded amount", () => {
  const { state, hero, other } = party();
  hero.dead = true;
  const events: Parameters<typeof followVoice>[3] = [];
  // Die, then leap from the adrift window until it takes.
  for (let n = 0; n < 40 && state.parasite.era.generation === 0; n++) {
    other.x = hero.x; other.y = hero.y; other.rel.bond = 100;
    events.push(...step(state, state.parasite.adrift ? [{ kind: "leap", target: other.id }] : []));
  }
  assert.equal(state.parasite.era.generation, 1);
  assert.equal(state.parasite.era.year, startEra().year + rollLeapYears(state.seed, 0, 1));
  assert.equal(typeof hashState(state), "number");
});

test("the last generation of an era opens the next: date jumps, count restarts", () => {
  const { state, hero, other } = party();
  hero.dead = true;
  state.parasite.era.length = 3;
  state.parasite.era.generation = 2;
  countGeneration(state, hero, []);
  assert.deepEqual(state.parasite.era, { index: 1, generation: 0, length: 0, year: 1000 });
  const card = eraCardModel(state);
  assert.equal(card?.title, "High medieval");
  assert.equal(card?.year, "AD 1000");
  // The Renaissance follows, and is the last: generations only count after it.
  state.parasite.era.length = 3;
  state.parasite.era.generation = 2;
  other.dead = true;
  countGeneration(state, other, []);
  assert.deepEqual(state.parasite.era, { index: 2, generation: 0, length: 0, year: 1400 });
  assert.equal(eraCardModel(state)?.title, "Renaissance");
  assert.equal(eraCardModel(state)?.year, "AD 1400");
  assert.ok((eraCardModel(state)?.lines.length ?? 0) >= 3);
  state.parasite.era.length = 3;
  state.parasite.era.generation = 2;
  countGeneration(state, other, []);
  assert.equal(state.parasite.era.index, 2);
});

test("no card in the first era; the cue fires once when the era turns", () => {
  const { state } = party();
  assert.equal(eraCardModel(state), null);
  const mark = cueMark(state);
  state.parasite.era.index = 1;
  assert.deepEqual(cuesSince(mark, state), [{ kind: "era" }]);
  assert.deepEqual(cuesSince(cueMark(state), state), []);
});
