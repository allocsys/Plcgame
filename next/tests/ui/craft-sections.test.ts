// Craft sheet sections: ready / missing / not thought of, per tab, with
// ready counts on the tabs (UI redesign).
import assert from "node:assert/strict";
import { test } from "node:test";
import { CRAFT_GROUPS, craftModel } from "../../src/ui/craft-model.ts";
import type { CraftRow } from "../../src/ui/craft-model.ts";
import { craftSections, isShort, readyCounts } from "../../src/ui/craft-sections.ts";
import { createState } from "../../src/sim/state.ts";

function row(over: Partial<CraftRow>): CraftRow {
  return {
    recipe: "x", name: "x", costText: "", ready: false, note: null,
    group: "camp", chips: [], unthought: false, ...over,
  } as CraftRow;
}

test("craft sections: ready, missing and unthought stay apart, empty ones are dropped", () => {
  const rows = [
    row({ recipe: "a", ready: true }),
    row({ recipe: "b" }),
    row({ recipe: "c", unthought: true }),
    row({ recipe: "d", group: "tools", ready: true }),
  ];
  const camp = craftSections(rows, "camp");
  assert.deepEqual(camp.map((s) => s.id), ["ready", "short", "unthought"]);
  assert.deepEqual(camp.map((s) => s.rows.map((r) => r.recipe)), [["a"], ["b"], ["c"]]);
  assert.deepEqual(craftSections(rows, "tools").map((s) => s.id), ["ready"]);
  assert.deepEqual(craftSections(rows, "rescue"), []);
});

test("craft sections: ready counts per tab, every tab present", () => {
  const rows = [
    row({ ready: true }),
    row({ ready: true, group: "items" }),
    row({ ready: false, group: "items" }),
  ];
  const counts = readyCounts(rows);
  assert.equal(counts.camp, 1);
  assert.equal(counts.items, 1);
  assert.equal(counts.tools, 0);
  assert.deepEqual(Object.keys(counts).sort(), CRAFT_GROUPS.map((g) => g.id).sort());
});

test("craft sections: a fresh host's rows all land in some section, items and tools split", () => {
  const state = createState(3);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.inv = { wood: 9, stones: 9, leaves: 9 };
  const rows = craftModel(state, hero);
  let seen = 0;
  for (const g of CRAFT_GROUPS) {
    for (const s of craftSections(rows, g.id)) seen += s.rows.length;
  }
  assert.equal(seen, rows.length);
  assert.ok(rows.some((r) => r.group === "tools"));
  assert.ok(rows.some((r) => r.group === "items"));
  const spear = rows.find((r) => r.recipe === "spear");
  assert.ok(spear);
  assert.equal(isShort(spear), false);
});
