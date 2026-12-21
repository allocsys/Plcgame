import assert from "node:assert/strict";
import { test } from "node:test";
import { GroveLayer } from "../../src/render/grove-layer.ts";
import { createState } from "../../src/sim/state.ts";
import { sail } from "../../src/sim/trip.ts";

test("map swap: felled trees at home do not carry to the forge map or fall on screen", () => {
  const state = createState(3);
  const layer = new GroveLayer();
  const tree = state.entities.find((e) => e.kind === "tree" && e.stocks.chop)!;
  tree.stocks.chop = { left: 0, atStep: state.step };
  const i = Math.floor(tree.x);
  const j = Math.floor(tree.y);
  layer.poll(state, 0);
  assert.equal(layer.trees.lookup(i, j), 0);
  sail(state);
  assert.deepEqual(layer.poll(state, 0.01), []);
  assert.equal(layer.trees.lookup(i, j), undefined);
  assert.equal(layer.falls.length, 0);
});
