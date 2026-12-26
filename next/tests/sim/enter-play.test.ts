import assert from "node:assert/strict";
import { test } from "node:test";
import { HOLD_MAX, HOLD_START } from "../../src/rules/daimon.ts";
import { enterNewPlay } from "../../src/sim/enter-play.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { createState } from "../../src/sim/state.ts";

test("enter play: a game that never chose gets direct control", () => {
  const state = createState(1);
  enterNewPlay(state);
  assert.equal(state.newPlay, true);
  assert.equal(state.daimon?.hold, HOLD_START);
});

test("enter play: an old save takes hold from its suspicion", () => {
  const state = createState(1);
  state.actors[0]!.mind.suspicion = 42;
  enterNewPlay(state);
  assert.equal(state.daimon?.hold, 42);
  const high = createState(1);
  high.actors[0]!.mind.suspicion = 500;
  enterNewPlay(high);
  assert.equal(high.daimon?.hold, HOLD_MAX);
});

test("enter play: a save that had turned it off enters it too", () => {
  const state = createState(1);
  state.newPlay = false;
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  enterNewPlay(loaded.state);
  assert.equal(loaded.state.newPlay, true);
});

