// The Craft sheet makes and places (plan.md section 18).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createState } from "../../src/sim/state.ts";
import { craftModel } from "../../src/ui/craft-model.ts";
import { craftButtonLabel } from "../../src/ui/hud-craft.ts";

const MAKER_WORDS = /^(make|remake|build|assemble|enlarge|expand|upgrade|insulate)\b/i;

test("craft sheet: buttons make, and place what is placed", () => {
  assert.equal(craftButtonLabel("campfire"), "Place");
  assert.equal(craftButtonLabel("spear"), "Make");
  assert.equal(craftButtonLabel("stash"), "Make");
});

test("craft sheet: rows name the thing, not the act of making it", () => {
  const state = createState(3);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.tools.axe = 0; // a broken tool reads as the tool, flagged
  const rows = craftModel(state, hero);
  for (const row of rows) assert.ok(!MAKER_WORDS.test(row.name), `${row.recipe}: ${row.name}`);
  assert.equal(rows.find((r) => r.recipe === "spear")?.name, "Spear");
  assert.equal(rows.find((r) => r.recipe === "axe")?.name, "Stone axe (broken)");
  assert.equal(rows.find((r) => r.recipe === "storage")?.name, "Storage pit");
});
