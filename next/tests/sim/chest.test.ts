import assert from "node:assert/strict";
import { test } from "node:test";
import { applyCommand } from "../../src/sim/apply-command.ts";
import { chestCounts, chestSlotsUsed } from "../../src/sim/chest.ts";
import { makeEntity } from "../../src/sim/entity-state.ts";
import { addItem } from "../../src/sim/inventory.ts";
import { allocateId } from "../../src/sim/state.ts";
import { craftModel } from "../../src/ui/craft-model.ts";
import { createIslandState } from "../helpers/island-state.ts";

function setup() {
  const state = createIslandState(7);
  state.newPlay = true;
  const hero = state.actors[0]!;
  hero.inv = {};
  hero.stacks = [];
  const chest = makeEntity(allocateId(state), "chest", hero.x, hero.y, "G");
  state.entities.push(chest);
  const move = (kind: "chestPut" | "chestTake", item: string) =>
    applyCommand(state, { kind, actor: hero.id, target: chest.id, item }, []);
  return { state, hero, chest, move };
}

test("a chest takes a stack at a time and gives it back with its age", () => {
  const { state, hero, chest, move } = setup();
  addItem(state, hero, "berries", 4, []);
  const born = state.step;
  state.step += 200;
  move("chestPut", "berries");
  assert.equal(hero.inv["berries"], undefined);
  assert.equal(chestCounts(chest)["berries"], 4);
  move("chestTake", "berries");
  assert.equal(hero.inv["berries"], 4);
  assert.equal(hero.stacks[0]?.stockedStep, born);
  assert.equal(chest.stored.length, 0);
});

test("a chest holds 12 slots and no more", () => {
  const { hero, chest, move } = setup();
  for (let i = 0; i < 13; i++) {
    hero.inv = { wood: 20 };
    move("chestPut", "wood");
  }
  assert.equal(chestSlotsUsed(chest), 12);
  assert.equal(hero.inv["wood"], 20);
});

test("new play offers the chest once the wood is there", () => {
  const { state, hero } = setup();
  state.entities = state.entities.filter((e) => e.kind !== "chest");
  hero.inv = { wood: 6 };
  assert.equal(craftModel(state, hero).find((r) => r.recipe === "chest")?.ready, true);
});
