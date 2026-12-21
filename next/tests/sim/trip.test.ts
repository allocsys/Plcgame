import assert from "node:assert/strict";
import { test } from "node:test";
import { hashState, stableStringify } from "../../src/sim/hash.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { atForge, sail } from "../../src/sim/trip.ts";

test("trip: home waits unchanged while the party is at the forge", () => {
  const state = createState(3);
  const home = stableStringify([state.world, state.entities]);
  sail(state);
  assert.equal(atForge(state), true);
  assert.equal(state.world.width, 32);
  for (let i = 0; i < 600; i++) step(state, []);
  assert.equal(stableStringify([state.trip?.other.world, state.trip?.other.entities]), home);
  sail(state);
  assert.equal(atForge(state), false);
  assert.equal(stableStringify([state.world, state.entities]), home);
});

test("trip: the forge village is kept between visits, with no repeated ids", () => {
  const state = createState(3);
  sail(state);
  const ids = state.entities.map((e) => e.id);
  sail(state);
  sail(state);
  assert.deepEqual(state.entities.map((e) => e.id), ids);
  const all = [...state.entities, ...(state.trip?.other.entities ?? []), ...state.actors].map((e) => e.id);
  assert.equal(new Set(all).size, all.length);
});

test("trip: a save made at the forge loads the same", () => {
  const state = createState(5);
  sail(state);
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  assert.equal(hashState(loaded.state), hashState(state));
});
