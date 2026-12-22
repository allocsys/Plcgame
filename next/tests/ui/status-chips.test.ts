// The host's conditions under the ambition pill.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createState } from "../../src/sim/state.ts";
import { statusChips } from "../../src/ui/hud-goal.ts";

test("chips show only the conditions that apply", () => {
  const state = createState(7);
  assert.deepEqual(statusChips(state), []);
  const host = state.actors[0]!;
  host.illness = 1;
  host.injury = 1;
  host.wet = 90;
  host.torchUntilStep = state.step + 1500;
  assert.equal(statusChips(state).length, 4);
  assert.match(statusChips(state)[3]!, /Torch 2h/);
  host.dead = true;
  assert.deepEqual(statusChips(state), []);
});
