import assert from "node:assert/strict";
import { test } from "node:test";
import { createState } from "../../src/sim/state.ts";
import { THOUGHT_MAX, thoughtModel } from "../../src/ui/thought-model.ts";

function fresh() {
  const state = createState(7);
  const hero = state.actors[0];
  assert.ok(hero);
  return { state, hero };
}

test("thoughts: a few at most, and resting is always possible", () => {
  const { state, hero } = fresh();
  hero.inv = {};
  const thoughts = thoughtModel(state);
  assert.ok(thoughts.length <= THOUGHT_MAX);
  assert.ok(thoughts.some((t) => t.id === "rest"));
});

test("thoughts: the one that answers a need comes first", () => {
  const { state, hero } = fresh();
  hero.needs.energy = 1;
  const first = thoughtModel(state)[0];
  assert.equal(first?.id, "rest");
  assert.equal(first?.why, "he is worn out");
});

test("thoughts: none while he sleeps", () => {
  const { state, hero } = fresh();
  hero.asleep = true;
  assert.deepEqual(thoughtModel(state), []);
});
