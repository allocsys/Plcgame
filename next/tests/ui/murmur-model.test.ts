import assert from "node:assert/strict";
import { test } from "node:test";
import { createState, heroOf } from "../../src/sim/state.ts";
import { QUIET_STEPS, SCENE_STEPS, murmurLine, murmurWatch } from "../../src/ui/murmur-model.ts";

function start() {
  const state = createState(1);
  const hero = heroOf(state);
  assert.ok(hero);
  const watch = murmurWatch();
  state.step = SCENE_STEPS;
  assert.equal(murmurLine(watch, state, "a"), null);
  return { state, hero, watch };
}

test("murmur: silent until the feed has been quiet", () => {
  const { state, watch } = start();
  state.step += QUIET_STEPS - 1;
  assert.equal(murmurLine(watch, state, "a"), null);
  assert.equal(murmurLine(watch, state, "b"), null);
  state.step += QUIET_STEPS - 1;
  assert.equal(murmurLine(watch, state, "b"), null);
  state.step += 1;
  assert.ok(murmurLine(watch, state, "b"));
});

test("murmur: an early warning comes first and does not nag", () => {
  const { state, hero, watch } = start();
  hero.needs.thirst = 30;
  state.step += QUIET_STEPS;
  assert.equal(murmurLine(watch, state, "a"), "His mouth is getting dry.");
  state.step += QUIET_STEPS;
  const next = murmurLine(watch, state, "a");
  assert.notEqual(next, "His mouth is getting dry.");
});

test("murmur: scenery is spaced out, and nothing while he sleeps", () => {
  const { state, hero, watch } = start();
  state.step += QUIET_STEPS;
  assert.ok(murmurLine(watch, state, "a"));
  state.step += QUIET_STEPS;
  assert.equal(murmurLine(watch, state, "a"), null);
  hero.asleep = true;
  state.step += SCENE_STEPS;
  assert.equal(murmurLine(watch, state, "a"), null);
});
