import assert from "node:assert/strict";
import { test } from "node:test";
import { allocateId, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { createIslandState } from "../helpers/island-state.ts";

test("a hammer takes a building down and drops half", () => {
  const state = createIslandState(7);
  state.newPlay = true;
  const hero = state.actors[0]!;
  const bench = makeEntity(allocateId(state), "bench", hero.x, hero.y, "G");
  state.entities.push(bench);
  step(state, [{ kind: "demolish", actor: hero.id, target: bench.id }]);
  assert.ok(state.entities.includes(bench), "not without a hammer");
  hero.tools.hammer = 10;
  step(state, [{ kind: "demolish", actor: hero.id, target: bench.id }]);
  assert.ok(!state.entities.includes(bench));
  assert.equal(state.entities.find((e) => e.item === "wood")?.count, 2);
});
