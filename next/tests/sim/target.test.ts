import assert from "node:assert/strict";
import { test } from "node:test";
import { pickTarget } from "../../src/app/target.ts";
import { createIslandState } from "../helpers/island-state.ts";

const beside = (kind: string) => {
  const state = createIslandState(7);
  const hero = state.actors[0]!;
  const thing = state.entities.find((e) => e.kind === kind)!;
  hero.x = thing.x + 0.5;
  hero.y = thing.y;
  state.entities = [thing];
  return { state, hero, thing };
};

test("the thing beside the hero is the target", () => {
  const { state, thing } = beside("tree");
  const target = pickTarget(state, null);
  assert.equal(target?.id, thing.id);
  assert.equal(target?.action, "chop");
});

test("nothing out of reach is picked unless it was tapped", () => {
  const { state, hero, thing } = beside("tree");
  hero.x = thing.x + 4;
  assert.equal(pickTarget(state, null), null);
  assert.equal(pickTarget(state, thing.id)?.id, thing.id);
  hero.x = thing.x + 7;
  assert.equal(pickTarget(state, thing.id), null);
});
