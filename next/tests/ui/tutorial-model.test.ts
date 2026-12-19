import assert from "node:assert/strict";
import { test } from "node:test";
import { startGuided } from "../../src/sim/onboarding.ts";
import type { SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { TUTORIAL_TEXT, tutorialModel } from "../../src/ui/tutorial-model.ts";

function guided(): SimState {
  const state = createState(31);
  startGuided(state);
  return state;
}

test("tutorial: an unguided run (save, scenario, test) never shows a prompt", () => {
  const state = createState(31);
  assert.deepEqual(tutorialModel(state), { step: null, text: "" });
  state.parasite.taught = false;
  assert.equal(tutorialModel(state).step, null);
});

test("tutorial: a fresh guided game asks for the first thought", () => {
  const model = tutorialModel(guided());
  assert.equal(model.step, "plant");
  assert.equal(model.text, TUTORIAL_TEXT.plant);
});

test("tutorial: once a thought has landed it asks for a tone, until one is chosen", () => {
  const state = guided();
  state.parasite.taught = true;
  assert.equal(tutorialModel(state).step, "tone");
  assert.match(tutorialModel(state).text, /Voice tab/);
  assert.equal(state.parasite.tone, null);
  const taken = step(state, [{ kind: "tone", tone: "kind" }]);
  assert.equal(taken.some((e) => e.type === "commandRejected"), false);
  assert.deepEqual(tutorialModel(state), { step: null, text: "" });
});

test("tutorial: choosing the tone early does not skip the first thought", () => {
  const state = guided();
  state.parasite.tone = "cunning";
  assert.equal(tutorialModel(state).step, "plant");
});

test("tutorial: no prompt for a dead host", () => {
  const state = guided();
  const hero = state.actors[0];
  assert.ok(hero);
  hero.dead = true;
  assert.deepEqual(tutorialModel(state), { step: null, text: "" });
});
