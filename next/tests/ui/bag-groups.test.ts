// Bag rows carry a rail group and a sub line (todo #24 PR2).
import assert from "node:assert/strict";
import { test } from "node:test";
import { BAG_GROUPS, bagModel } from "../../src/ui/model.ts";
import { createState } from "../../src/sim/state.ts";

test("bag groups: food, materials, tools and worn land on the right tab", () => {
  const state = createState(3);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.inv = { berries: 3, wood: 5, torch: 1, fish: 1 };
  const bag = bagModel(hero);
  const ids = new Set<string>(BAG_GROUPS.map((g) => g.id));
  for (const row of bag.rows) assert.ok(ids.has(row.group), `${row.item} group ${row.group}`);
  const by = (item: string) => bag.rows.find((r) => r.item === item);
  assert.equal(by("berries")?.group, "food");
  assert.equal(by("berries")?.sub, "+5 food");
  assert.match(by("fish")?.sub ?? "", /raw, cook first/);
  assert.equal(by("wood")?.group, "materials");
  assert.equal(by("wood")?.sub, null);
  assert.equal(by("torch")?.group, "tools");
  assert.equal(by("shirt")?.group, "worn");
  assert.ok((by("shirt")?.title ?? "").length > 0);
});
