// Every thing that can show a Craft or Bag row has an icon of its own.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BUILDINGS } from "../../src/rules/buildings.ts";
import { ITEMS } from "../../src/rules/items.ts";
import { TOOLS } from "../../src/rules/tools.ts";
import { createState } from "../../src/sim/state.ts";
import { craftModel } from "../../src/ui/craft-model.ts";
import { FALLBACK_ICON, ICON_IDS, hasIcon, iconIdOf, iconOf } from "../../src/ui/craft-icons.ts";

test("icons: every item, tool and building has a glyph", () => {
  for (const id of Object.keys(ITEMS)) assert.ok(hasIcon(id), `item ${id}`);
  for (const id of Object.keys(TOOLS)) assert.ok(hasIcon(id), `tool ${id}`);
  for (const id of Object.keys(BUILDINGS)) assert.ok(hasIcon(id), `building ${id}`);
});

test("icons: every craft row, mend and search row included, has a glyph", () => {
  const state = createState(3);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.tools.axe = 5; // a held tool gives a mend row
  const rows = craftModel(state, hero);
  assert.ok(rows.some((r) => r.recipe === "repair:axe"));
  for (const row of rows) assert.ok(hasIcon(row.recipe), `row ${row.recipe}`);
  assert.ok(hasIcon("search:wreck"));
});

test("icons: ids resolve through their tables and fall back for strangers", () => {
  assert.equal(iconIdOf("shelter"), "tent");
  assert.equal(iconIdOf("repair:axe"), "axe");
  assert.equal(iconIdOf("search:wreck"), "search");
  assert.equal(iconIdOf("stash"), "stash");
  assert.equal(iconOf("no-such-thing"), FALLBACK_ICON);
  assert.equal(hasIcon("no-such-thing"), false);
});

test("icons: no glyph id is empty and the list matches the table", () => {
  assert.ok(ICON_IDS.length > 70);
  for (const id of ICON_IDS) assert.notEqual(iconOf(id), FALLBACK_ICON, id);
});
