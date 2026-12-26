import assert from "node:assert/strict";
import { test } from "node:test";
import { moveSlot, slotList } from "../../src/app/slots-model.ts";
import { step } from "../../src/sim/step.ts";
import { createState } from "../../src/sim/state.ts";

test("slots cut into stacks and keep a dragged order", () => {
  const hero = createState(7).actors[0]!;
  hero.inv = { wood: 25 };
  hero.tools = {};
  assert.deepEqual(slotList(hero, []).map((s) => s.count), [20, 5]);
  assert.deepEqual(moveSlot(["a", "b", "c"], "c", "a"), ["c", "a", "b"]);
});

test("give hands goods to a companion beside you", () => {
  const state = createState(7);
  state.newPlay = true;
  step(state, [{ kind: "recruit", actor: state.actors[0]!.id, candidate: 0 }]);
  const [hero, mate] = state.actors;
  mate!.x = hero!.x;
  mate!.y = hero!.y;
  hero!.inv.wood = 3;
  const before = mate!.inv.wood ?? 0;
  step(state, [{ kind: "give", actor: hero!.id, item: "wood", to: mate!.id }]);
  assert.equal(mate!.inv.wood, before + 3);
});
