// P7: the Discovery sheet model: shown only while he waits, odds as
// tags, greyed approaches carry their reason.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DISCOVERY_WAIT_STEPS, HOUR_STEPS } from "../../src/rules/discovery.ts";
import { createState } from "../../src/sim/state.ts";
import type { SimState } from "../../src/sim/state.ts";
import { discoveryModel, oddsTag } from "../../src/ui/discovery-model.ts";

function hero(state: SimState) {
  const actor = state.actors[0];
  assert.ok(actor);
  return actor;
}

test("no sheet unless he is waiting for an answer", () => {
  const state = createState(3);
  assert.equal(discoveryModel(state), null);
  hero(state).mind.discovery.open = 0;
  assert.ok(discoveryModel(state));
  hero(state).dead = true;
  assert.equal(discoveryModel(state), null);
});

test("all four approaches are listed, Soften greyed without trust", () => {
  const state = createState(3);
  hero(state).mind.discovery.open = 0;
  const model = discoveryModel(state);
  assert.ok(model);
  assert.deepEqual(model.options.map((o) => o.approach), ["seduce", "scare", "soften", "forget"]);
  const soften = model.options.find((o) => o.approach === "soften");
  assert.ok(soften);
  assert.equal(soften.ok, false);
  assert.ok(soften.reason);
  assert.ok(model.options.filter((o) => o.ok).length >= 3);
});

test("the time left counts down in game hours", () => {
  const state = createState(3);
  hero(state).mind.discovery.open = 0;
  assert.equal(discoveryModel(state)?.hoursLeft, DISCOVERY_WAIT_STEPS / HOUR_STEPS);
  state.step = DISCOVERY_WAIT_STEPS - HOUR_STEPS + 1;
  assert.equal(discoveryModel(state)?.hoursLeft, 1);
  state.step = DISCOVERY_WAIT_STEPS + 5;
  assert.equal(discoveryModel(state)?.hoursLeft, 0);
});

test("a Hostile host is titled differently", () => {
  const state = createState(3);
  hero(state).mind.discovery.open = 0;
  const calm = discoveryModel(state)?.title;
  hero(state).mind.path = "hostile";
  assert.notEqual(discoveryModel(state)?.title, calm);
});

test("odds are tags, not numbers", () => {
  assert.equal(oddsTag(0.9), "likely");
  assert.equal(oddsTag(0.55), "even");
  assert.equal(oddsTag(0.35), "unlikely");
  assert.equal(oddsTag(0.1), "long shot");
});
