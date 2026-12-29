import assert from "node:assert/strict";
import { test } from "node:test";
import { PACK_SLOTS, roomFor, slotsUsed } from "../../src/rules/slots.ts";
import { applyCommand } from "../../src/sim/apply-command.ts";
import { addItem, packRoom } from "../../src/sim/inventory.ts";
import { validateAction } from "../../src/sim/actions.ts";
import { freshness } from "../../src/rules/freshness.ts";
import { ticksToSteps } from "../../src/rules/time-scale.ts";
import { step } from "../../src/sim/step.ts";
import { wearTools } from "../../src/sim/effects-roll.ts";
import { bareHandShare, inHand } from "../../src/rules/tools.ts";
import { startColony } from "../../src/sim/colony.ts";
import { createIslandState } from "../helpers/island-state.ts";

test("food stacks to 10, materials to 20, pots not at all", () => {
  assert.equal(slotsUsed({ berries: 11, wood: 20, pot: 2 }), 5);
  assert.equal(roomFor({ wood: 5 }, "wood"), 15 + (PACK_SLOTS - 1) * 20);
});

test("what has no slot lands on the ground in a begun colony", () => {
  const state = createIslandState(7);
  startColony(state);
  const hero = state.actors[0]!;
  hero.inv = { wood: 18, pot: PACK_SLOTS - 1 };
  hero.stacks = [];
  assert.equal(addItem(state, hero, "wood", 5, []), 2);
  const pile = state.entities.find((e) => e.kind === "item" && e.item === "wood");
  assert.equal(pile?.count, 3);
});

test("dropped food keeps its age when picked up again", () => {
  const state = createIslandState(7);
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
  startColony(state);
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

test("gather, equip, wear out and replace a tool", () => {
  const state = createIslandState(7);
  startColony(state);
  const hero = state.actors[0]!;
  step(state, []);
  assert.equal(hero.hand, null);
  hero.tools = { axe: 1, hammer: 5 };
  assert.deepEqual(inHand(hero), {});
  applyCommand(state, { kind: "equip", actor: hero.id, item: "axe" }, []);
  assert.deepEqual(inHand(hero), { axe: 1 });
  wearTools(hero, ["axe", "hammer"], []);
  assert.deepEqual(hero.tools, { axe: 0, hammer: 5 });
});

test("a job takes longer with no fitting tool in hand", () => {
  const actor = { tools: { axe: 5 }, hand: null as string | null };
  assert.equal(bareHandShare(actor, "chop"), 2);
  assert.equal(bareHandShare(actor, "fish"), 1.5);
  assert.equal(bareHandShare(actor, "forage"), 1);
  actor.hand = "axe";
  assert.equal(bareHandShare(actor, "chop"), 1);
  assert.equal(bareHandShare({ tools: {} }, "chop"), 1);
});
