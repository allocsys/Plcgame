// Craft rows carry a rail group and per-ingredient chips (todo #24 PR1).
import assert from "node:assert/strict";
import { test } from "node:test";
import { CRAFT_GROUPS, craftGroup, craftModel } from "../../src/ui/craft-model.ts";
import { createState } from "../../src/sim/state.ts";

test("craft groups: every row lands on a rail tab", () => {
  const state = createState(3);
  const hero = state.actors[0];
  assert.ok(hero);
  const ids = new Set<string>(CRAFT_GROUPS.map((g) => g.id));
  const rows = craftModel(state, hero);
  assert.ok(rows.length > 10);
  for (const row of rows) {
    assert.ok(ids.has(row.group), `${row.recipe} group ${row.group}`);
    assert.ok(Array.isArray(row.chips), `${row.recipe} chips`);
  }
  assert.equal(craftGroup("campfire"), "camp");
  assert.equal(craftGroup("shelter"), "build");
  assert.equal(craftGroup("signal"), "rescue");
  assert.equal(craftGroup("search:wreck"), "rescue");
  assert.equal(craftGroup("rope"), "tools");
});

test("craft chips: need vs have per ingredient, short ones flagged", () => {
  const state = createState(3);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.inv = { wood: 1 };
  const campfire = craftModel(state, hero).find((r) => r.recipe === "campfire");
  assert.ok(campfire);
  const wood = campfire.chips.find((c) => c.item === "wood");
  assert.ok(wood);
  assert.equal(wood.have, 1);
  assert.ok(wood.need > wood.have, "one wood is short for a campfire");
  hero.inv = { wood: 9 };
  const rich = craftModel(state, hero).find((r) => r.recipe === "campfire");
  assert.ok(rich?.chips.every((c) => c.have >= c.need));
});
