// Craft rows carry a rail group and per-ingredient chips (todo #24 PR1).
import assert from "node:assert/strict";
import { test } from "node:test";
import { CRAFT_GROUPS, craftGroup, craftModel } from "../../src/ui/craft-model.ts";
import { NEW_CRAFT_GROUPS, tabsFor } from "../../src/ui/craft-tabs.ts";
import { readyCounts } from "../../src/ui/craft-sections.ts";
import { reveal } from "../../src/rules/lore.ts";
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
  assert.equal(craftGroup("raft"), "rescue");
  assert.equal(craftGroup("search:wreck"), "rescue");
  assert.equal(craftGroup("spear"), "tools");
  assert.equal(craftGroup("repair:spear"), "tools");
  assert.equal(craftGroup("rope"), "items");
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

test("craft sheet: gated recipes read 'Not thought of yet' for an auto host until known", () => {
  const state = createState(3);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.inv = { wood: 9, leaves: 9 };
  const free = craftModel(state, hero).find((r) => r.recipe === "shelter");
  assert.ok(free && free.note !== "Not thought of yet", "direct play is never gated");
  state.heroAuto = true;
  reveal(state.parasite.lore, "shelter"); // the voice knows it; the host has not thought of it
  const gated = craftModel(state, hero).find((r) => r.recipe === "shelter");
  assert.ok(gated);
  assert.equal(gated.ready, false);
  assert.equal(gated.note, "Not thought of yet");
  assert.deepEqual(gated.chips, []);
  hero.mind.known.push("shelter");
  const known = craftModel(state, hero).find((r) => r.recipe === "shelter");
  assert.ok(known && known.note !== "Not thought of yet");
});

test("craft tabs: new play sorts every row into its seven tabs", () => {
  const state = createState(3);
  state.newPlay = true;
  const rows = craftModel(state, state.actors[0]!);
  assert.equal(tabsFor(rows), NEW_CRAFT_GROUPS);
  const ids = new Set<string>(NEW_CRAFT_GROUPS.map((g) => g.id));
  for (const row of rows) assert.ok(ids.has(row.group), `${row.recipe} group ${row.group}`);
  assert.equal(craftGroup("campfire", true), "light");
  assert.equal(craftGroup("cookpot", true), "food");
  assert.equal(craftGroup("repair:spear", true), "war");
  assert.equal(craftGroup("axe", true), "tools");
  assert.equal(craftGroup("backpack", true), "survival");
  assert.equal(craftGroup("chest", true), "structures");
  assert.deepEqual(Object.keys(readyCounts(rows)).sort(), [...ids].sort());
});
