import assert from "node:assert/strict";
import { test } from "node:test";
import { STRAIN_REFUSE } from "../../src/rules/mind.ts";
import { createState } from "../../src/sim/state.ts";
import { hostModel, openWords } from "../../src/ui/host-model.ts";

test("host model: a fresh host is named, idle-ish, unaware and not in need", () => {
  const state = createState(7);
  const model = hostModel(state);
  assert.equal(model.hasHost, true);
  assert.equal(model.name, state.actors[0]?.name);
  assert.ok(model.doing.length > 0);
  assert.equal(model.voice, "He thinks the thoughts are his own.");
  assert.equal(model.path, null);
  assert.equal(model.pending, null);
});

test("host model: no host while the voice is adrift or he is dead", () => {
  const adrift = createState(7);
  adrift.parasite.adrift = { sinceStep: 0 };
  assert.equal(hostModel(adrift).hasHost, false);
  const dead = createState(7);
  const hero = dead.actors[0];
  assert.ok(hero);
  hero.dead = true;
  assert.equal(hostModel(dead).hasHost, false);
});

test("host model: strain past the refuse line closes him and says so", () => {
  const state = createState(7);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.mind.strain = STRAIN_REFUSE;
  const model = hostModel(state);
  assert.equal(model.open.label, "Closed");
  assert.match(model.voice, /too strained to listen/);
});

test("host model: suspicion, path and a waiting thought show in his words", () => {
  const state = createState(7);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.mind.suspicion = 60;
  assert.match(hostModel(state).voice, /suspects something is whispering/);
  hero.mind.path = "ally";
  assert.equal(hostModel(state).path, "He trusts the voice as an ally.");
  hero.mind.pending = { act: { t: "go", x: 1, y: 1 }, due: 10, waitIdle: true } as never;
  assert.equal(hostModel(state).pending, "He is putting a thought off.");
});

test("host model: a low need is listed as lacking", () => {
  const state = createState(7);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.needs.thirst = 5;
  assert.ok(hostModel(state).lacking.includes("Water"));
});

test("open words: the bands run from closed to receptive", () => {
  assert.equal(openWords(0).label, "Closed");
  assert.equal(openWords(0.1).label, "Hard to reach");
  assert.equal(openWords(0.3).label, "Hesitant");
  assert.equal(openWords(0.5).label, "Open");
  assert.equal(openWords(0.8).label, "Receptive");
});
