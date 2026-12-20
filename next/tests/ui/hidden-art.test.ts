// Hidden art (CRAFT-UNKNOWN-4): every thing a sheet can show has a hidden
// counterpart, and it never wears the art of a real thing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BUILDINGS } from "../../src/rules/buildings.ts";
import { ITEMS } from "../../src/rules/items.ts";
import { BUILT_ACTS, WORK_ACTS } from "../../src/rules/lore.ts";
import { TOOLS } from "../../src/rules/tools.ts";
import { createState, heroOf } from "../../src/sim/state.ts";
import { ICON_IDS, iconOf } from "../../src/ui/craft-icons.ts";
import { craftModel } from "../../src/ui/craft-model.ts";
import { HIDDEN_GLYPH, HIDDEN_KINDS, HIDDEN_NAME, hiddenIcon, hiddenKind, hiddenName } from "../../src/ui/hidden-art.ts";
import { shownIcon } from "../../src/ui/lore-view.ts";

function everyId(): string[] {
  const state = createState(3);
  const hero = heroOf(state);
  assert.ok(hero);
  const ids = new Set<string>([
    ...ICON_IDS, ...Object.keys(ITEMS), ...Object.keys(TOOLS), ...Object.keys(BUILDINGS),
    ...BUILT_ACTS, ...WORK_ACTS, "search:wreck", "repair:axe",
    ...craftModel(state, hero).map((row) => row.recipe),
  ]);
  return [...ids];
}

test("hidden art: every id the sheets show resolves to a hidden kind, glyph and name", () => {
  for (const id of everyId()) {
    const kind = hiddenKind(id);
    assert.ok(HIDDEN_KINDS.includes(kind), id);
    assert.equal(hiddenIcon(id), HIDDEN_GLYPH[kind], id);
    assert.equal(hiddenName(id), HIDDEN_NAME[kind], id);
    assert.ok(hiddenIcon(id).length > 0, id);
  }
});

test("hidden art: a hidden row never wears the art of a real thing", () => {
  const real = new Set(ICON_IDS.map((id) => iconOf(id)));
  for (const kind of HIDDEN_KINDS) assert.ok(!real.has(HIDDEN_GLYPH[kind]), kind);
  assert.equal(new Set(HIDDEN_KINDS.map((k) => HIDDEN_GLYPH[k])).size, HIDDEN_KINDS.length);
  assert.equal(new Set(HIDDEN_KINDS.map((k) => HIDDEN_NAME[k])).size, HIDDEN_KINDS.length);
});

test("hidden art: unknown shows the hidden glyph, glimpsed and known show the real one", () => {
  assert.equal(shownIcon("axe", "unknown"), HIDDEN_GLYPH.tool);
  assert.equal(shownIcon("shelter", "unknown"), HIDDEN_GLYPH.building);
  assert.equal(shownIcon("axe", "glimpsed"), iconOf("axe"));
  assert.equal(shownIcon("axe", "known"), iconOf("axe"));
  assert.equal(shownIcon("axe", undefined), iconOf("axe"));
});

test("hidden art: kinds sort the way the sheets talk", () => {
  assert.equal(hiddenKind("axe"), "tool");
  assert.equal(hiddenKind("repair:axe"), "tool");
  assert.equal(hiddenKind("shelter"), "building");
  assert.equal(hiddenKind("hearth"), "building");
  assert.equal(hiddenKind("wood"), "material");
  assert.equal(hiddenKind("stash"), "work");
  assert.equal(hiddenKind("search:wreck"), "work");
});
