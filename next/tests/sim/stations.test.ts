import assert from "node:assert/strict";
import { test } from "node:test";
import { learnStations } from "../../src/sim/camp.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { makeEntity } from "../../src/sim/state.ts";
import { validateAction } from "../../src/sim/validate.ts";
import { createIslandState } from "../helpers/island-state.ts";

function setup(newPlay: boolean) {
  const state = createIslandState(7);
  state.newPlay = newPlay;
  state.heroAuto = false;
  const hero = state.actors[0]!;
  hero.inv = { wood: 9, stones: 9 };
  hero.stacks = [];
  const make = () => validateAction(state, hero, "make", undefined, "hammer");
  const stand = () => {
    const bench = makeEntity(9999, "bench", hero.x, hero.y);
    state.entities.push(bench);
    learnStations(state, []);
    state.entities = state.entities.filter((e) => e !== bench);
  };
  return { state, hero, make, stand };
}

test("in new play, standing by a workbench once teaches its recipes for good", () => {
  const { state, make, stand } = setup(true);
  assert.match(make() ?? "", /workbench/);
  stand();
  assert.equal(state.learnedTier, 1);
  assert.equal(make(), null);
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  assert.equal(loaded.state.learnedTier, 1);
});

test("the old play still needs the workbench beside him", () => {
  const { state, make, stand } = setup(false);
  stand();
  assert.equal(state.learnedTier, undefined);
  assert.match(make() ?? "", /workbench/);
});
