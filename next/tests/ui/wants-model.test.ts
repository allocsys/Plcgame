import assert from "node:assert/strict";
import { test } from "node:test";
import { grantMood } from "../../src/sim/mood.ts";
import { createState } from "../../src/sim/state.ts";
import { wantsOf } from "../../src/sim/wants.ts";
import { WANT_LABEL } from "../../src/rules/wants.ts";
import { wantsModel } from "../../src/ui/wants-model.ts";

test("wants model: before the first nudge it shows the pair that will be drawn", () => {
  const state = createState(61);
  const host = state.actors[0];
  assert.ok(host);
  assert.equal(host.mind.wants.length, 0);
  const model = wantsModel(state);
  const drawn = wantsOf(host);
  assert.equal(model.hasHost, true);
  assert.equal(model.dream, WANT_LABEL[drawn.find((w) => w.kind === "dream")?.id ?? "craft"]);
  assert.equal(model.fear, WANT_LABEL[drawn.find((w) => w.kind === "fear")?.id ?? "dark"]);
  assert.equal(host.mind.wants.length, 0, "reading does not draw them");
  assert.equal(model.restless, false);
});

test("wants model: the kept dream and fear are shown in plain words", () => {
  const state = createState(61);
  const host = state.actors[0];
  assert.ok(host);
  host.mind.wants = [{ kind: "dream", id: "lookout" }, { kind: "fear", id: "water" }];
  const model = wantsModel(state);
  assert.equal(model.dream, "seeing further");
  assert.equal(model.fear, "the water");
});

test("wants model: only a dream, or only a fear, leaves the other empty", () => {
  const state = createState(61);
  const host = state.actors[0];
  assert.ok(host);
  host.mind.wants = [{ kind: "fear", id: "dark" }];
  const model = wantsModel(state);
  assert.equal(model.dream, null);
  assert.equal(model.fear, "the dark");
});

test("wants model: restless shows while the mood runs", () => {
  const state = createState(61);
  const host = state.actors[0];
  assert.ok(host);
  host.mind.wants = [{ kind: "dream", id: "craft" }];
  assert.equal(wantsModel(state).restless, false);
  grantMood(state, host, "restless", []);
  assert.equal(wantsModel(state).restless, true);
});

test("wants model: a dead or adrift host shows nothing", () => {
  const dead = createState(61);
  assert.ok(dead.actors[0]);
  dead.actors[0].dead = true;
  assert.deepEqual(wantsModel(dead), { hasHost: false, dream: null, fear: null, restless: false });
  const adrift = createState(61);
  adrift.parasite.adrift = { sinceStep: 0 };
  assert.equal(wantsModel(adrift).hasHost, false);
});
