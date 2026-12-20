import assert from "node:assert/strict";
import { test } from "node:test";
import { HALF_LIFE_DAYS, remember } from "../../src/rules/forage-memory.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import { createState } from "../../src/sim/state.ts";
import { foodMemoryModel } from "../../src/ui/food-memory-model.ts";
import { voiceGroups } from "../../src/ui/voice-groups.ts";
import { voiceModel } from "../../src/ui/voice-model.ts";
import { wantsModel } from "../../src/ui/wants-model.ts";

function hostOf(seed = 61) {
  const state = createState(seed);
  const host = state.actors[0];
  assert.ok(host);
  return { state, host };
}

test("food memory model: a fresh host has nothing to show", () => {
  const { state } = hostOf();
  assert.deepEqual(foodMemoryModel(state), { hasHost: true, rows: [] });
});

test("food memory model: a source that worked and one that let him down read plainly", () => {
  const { state, host } = hostOf();
  remember(host.mind.forage.memory, "fish", true, state.step);
  remember(host.mind.forage.memory, "trap", false, state.step);
  const model = foodMemoryModel(state);
  const fish = model.rows.find((r) => r.id === "fish");
  const trap = model.rows.find((r) => r.id === "trap");
  assert.equal(fish?.good, true);
  assert.equal(fish?.text, "Fishing has worked for him.");
  assert.equal(trap?.good, false);
  assert.equal(trap?.text, "Traps has let him down.".replace("has", "have"));
});

test("food memory model: strong memories are said with more weight and sort first", () => {
  const { state, host } = hostOf();
  remember(host.mind.forage.memory, "hunt", true, state.step);
  remember(host.mind.forage.memory, "garden", true, state.step);
  remember(host.mind.forage.memory, "garden", true, state.step);
  const model = foodMemoryModel(state);
  assert.equal(model.rows[0]?.id, "garden");
  assert.equal(model.rows[0]?.text, "The garden has fed him well.");
  assert.equal(model.rows[1]?.id, "hunt");
});

test("food memory model: a faded memory goes quiet", () => {
  const { state, host } = hostOf();
  remember(host.mind.forage.memory, "fish", true, state.step);
  assert.equal(foodMemoryModel(state).rows.length, 1);
  state.step += 2 * HALF_LIFE_DAYS * STEPS_PER_DAY; // a quarter of a point is left
  assert.equal(foodMemoryModel(state).rows.length, 0);
});

test("food memory model: a dead or adrift host shows nothing", () => {
  const dead = hostOf();
  remember(dead.host.mind.forage.memory, "fish", true, dead.state.step);
  dead.host.dead = true;
  assert.deepEqual(foodMemoryModel(dead.state), { hasHost: false, rows: [] });
  const adrift = hostOf();
  remember(adrift.host.mind.forage.memory, "fish", true, adrift.state.step);
  adrift.state.parasite.adrift = { sinceStep: 0 };
  assert.equal(foodMemoryModel(adrift.state).hasHost, false);
});

test("voice groups: food memories alone keep the wants group, and none leaves it as before", () => {
  const { state, host } = hostOf();
  host.mind.wants = [];
  const wants = { hasHost: true, dream: null, fear: null, restless: false };
  const model = voiceModel(state);
  assert.equal(voiceGroups(model, wants).some((g) => g.id === "wants"), false);
  remember(host.mind.forage.memory, "fish", true, state.step);
  const food = foodMemoryModel(state);
  const group = voiceGroups(model, wants, food).find((g) => g.id === "wants");
  assert.equal(group?.summary, "Learning about food");
  // With a dream the dream still heads the summary.
  const dreaming = { ...wantsModel(state), dream: "making things with his hands", fear: null };
  assert.equal(voiceGroups(model, dreaming, food).find((g) => g.id === "wants")?.summary,
    "Dream: making things with his hands");
});
