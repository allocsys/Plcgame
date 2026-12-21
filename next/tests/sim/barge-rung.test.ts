// Rung 7 (plan.md 18): barge parts are knowledge, gated after the kiln.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GATED, plantable } from "../../src/rules/hunch.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { createState } from "../../src/sim/state.ts";
import type { ActorState } from "../../src/sim/state.ts";

test("barge parts wait on the kiln and come before unaided iron", () => {
  assert.ok(!plantable([]).includes("raftpart"));
  assert.ok(plantable(["kiln"]).includes("raftpart"));
  assert.ok((GATED.raftpart?.day ?? 0) < (GATED.iron?.day ?? 0));
});

test("a save that already holds barge parts knows how to make them", () => {
  const state = createState(3);
  (state.actors[0] as ActorState).inv.raftpart = 1;
  const back = parseSave(serializeSave(state));
  assert.ok(back.ok);
  if (back.ok) assert.ok(back.state.actors[0]?.mind.known.includes("raftpart"));
});
