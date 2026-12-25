import assert from "node:assert/strict";
import { test } from "node:test";
import { potDish } from "../../src/rules/pot.ts";
import { applyCommand } from "../../src/sim/apply-command.ts";
import { makeEntity } from "../../src/sim/entity-state.ts";
import { allocateId } from "../../src/sim/state.ts";
import { createIslandState } from "../helpers/island-state.ts";

test("the mix decides the dish", () => {
  assert.equal(potDish(["meat", "berries", "herbs"])?.item, "stew");
  assert.equal(potDish(["fish", "herbs", "berries"])?.item, "soup");
  assert.deepEqual(potDish(["meat", "eggs", "salt"]), { item: "cooked", n: 2, water: 0 });
  assert.equal(potDish(["herbs", "salt", "salt"]), null);
  assert.equal(potDish(["meat", "berries"]), null);
});

test("a pot by a fire cooks three ingredients into a meal to take later", () => {
  const state = createIslandState(7);
  state.newPlay = true;
  const hero = state.actors[0]!;
  hero.inv = { meat: 1, berries: 2 };
  hero.stacks = [];
  const pot = makeEntity(allocateId(state), "cookpot", hero.x, hero.y, "G");
  state.entities.push(pot);
  const cook = () => applyCommand(state,
    { kind: "potCook", actor: hero.id, target: pot.id, items: ["meat", "berries", "berries"] }, []);
  const take = () => applyCommand(state, { kind: "potTake", actor: hero.id, target: pot.id }, []);
  state.entities = state.entities.filter((e) => e.kind !== "campfire" && e.kind !== "firepit");
  cook();
  assert.equal(pot.stored.length, 0, "no fire");
  const fire = makeEntity(allocateId(state), "campfire", hero.x, hero.y, "G");
  fire.lit = true;
  state.entities.push(fire);
  cook();
  assert.equal(pot.stored[0]?.item, "stew");
  take();
  assert.equal(hero.inv["stew"], undefined, "still cooking");
  state.step += 1000;
  take();
  assert.equal(hero.inv["stew"], 1);
  assert.equal(pot.stored.length, 0);
});
