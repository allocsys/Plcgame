import assert from "node:assert/strict";
import { test } from "node:test";
import { PACK_SLOTS, roomFor, slotsUsed } from "../../src/rules/slots.ts";
import { applyCommand } from "../../src/sim/apply-command.ts";
import { addItem, packRoom } from "../../src/sim/inventory.ts";
import { validateAction } from "../../src/sim/actions.ts";
import { freshness } from "../../src/rules/freshness.ts";
import { ticksToSteps } from "../../src/rules/time-scale.ts";
import { step } from "../../src/sim/step.ts";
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

test("dropped food keeps its age when picked up again", () => {
  const state = createIslandState(7);
  state.newPlay = true;
  const hero = state.actors[0]!;
  hero.inv = {};
  hero.stacks = [];
  addItem(state, hero, "berries", 4, []);
  const born = state.step;
  state.step += 500;
  applyCommand(state, { kind: "drop", actor: hero.id, item: "berries" }, []);
  assert.equal(hero.inv["berries"], undefined);
  const pile = state.entities.find((e) => e.kind === "item" && e.item === "berries")!;
  assert.equal(pile.stored[0]?.stockedStep, born);
  applyCommand(state, { kind: "interact", actor: hero.id, target: pile.id }, []);
  for (let i = 0; i < 200 && !hero.inv["berries"]; i += 1) step(state, []);
  assert.equal(hero.stacks[0]?.stockedStep, born);
});

test("a worn backpack adds six slots and cannot come off while they are full", () => {
  const state = createIslandState(7);
  state.newPlay = true;
  const hero = state.actors[0]!;
  hero.worn.body = "backpack";
  hero.stacks = [];
  hero.inv = { pot: 10 };
  assert.equal(packRoom(state, hero, "berries"), 50);
  hero.inv = { pot: 9, shirt: 1 };
  assert.match(String(validateAction(state, hero, "wear", undefined, "shirt")), /backpack off/);
});

test("food goes fresh, stale, spoiled", () => {
  assert.equal(freshness("cooked", 0), "fresh");
  assert.equal(freshness("cooked", ticksToSteps(30)), "stale");
  assert.equal(freshness("cooked", ticksToSteps(48)), "spoiled");
});
