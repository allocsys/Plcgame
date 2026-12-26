import assert from "node:assert/strict";
import { test } from "node:test";
import { step } from "../../src/sim/step.ts";
import { sneakShare } from "../../src/sim/sneak.ts";
import { createIslandState } from "../helpers/island-state.ts";

test("the sneak toggle slows the walk and shrinks what game notices", () => {
  const walk = (on: boolean): number => {
    const state = createIslandState(7);
    state.newPlay = true;
    const hero = state.actors[0]!;
    const from = { x: hero.x, y: hero.y };
    step(state, [{ kind: "sneak", actor: hero.id, on }, { kind: "steer", actor: hero.id, dx: 1, dy: 0, run: true }]);
    assert.equal(sneakShare(state, hero) < 1, on);
    return Math.hypot(hero.x - from.x, hero.y - from.y);
  };
  assert.ok(walk(true) < walk(false));
});
