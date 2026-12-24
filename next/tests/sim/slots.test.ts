import assert from "node:assert/strict";
import { test } from "node:test";
import { PACK_SLOTS, roomFor, slotsUsed } from "../../src/rules/slots.ts";
import { addItem } from "../../src/sim/inventory.ts";
import { createIslandState } from "../helpers/island-state.ts";

test("food stacks to 10, materials to 20, pots not at all", () => {
  assert.equal(slotsUsed({ berries: 11, wood: 20, pot: 2 }), 5);
  assert.equal(roomFor({ wood: 5 }, "wood"), 15 + (PACK_SLOTS - 1) * 20);
});

test("what has no slot lands on the ground in new play", () => {
  const state = createIslandState(7);
  state.newPlay = true;
  const hero = state.actors[0]!;
  hero.inv = { wood: 18, pot: PACK_SLOTS - 1 };
  hero.stacks = [];
  assert.equal(addItem(state, hero, "wood", 5, []), 2);
  const pile = state.entities.find((e) => e.kind === "item" && e.item === "wood");
  assert.equal(pile?.count, 3);
});
