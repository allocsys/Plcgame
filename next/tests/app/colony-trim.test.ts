// C-7 trim: direct UI files are gone, and the verbs their panels
// owned (chest/pot/perk) live on the colony inspector instead.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { makeEntity } from "../../src/sim/entity-state.ts";
import { allocateId, createState } from "../../src/sim/state.ts";
import { personInspector, thingInspector } from "../../src/ui/colony-model.ts";

const gone = [
  "src/app/controls.ts", "src/app/action-button.ts",
  "src/app/fight-buttons.ts", "src/app/sneak-button.ts",
  "src/app/slot-bar.ts", "src/app/slots-model.ts",
  "src/app/hotkeys.ts", "src/app/daimon-panel.ts",
  "src/app/talk-panel.ts", "src/app/chest-panel.ts",
  "src/app/pot-panel.ts", "src/app/perk-panel.ts",
  "src/ui/hud-wheel.ts", "src/ui/wheel-model.ts",
];

test("trim: direct UI files deleted", () => {
  for (const path of gone) {
    assert.equal(existsSync(new URL(`../../${path}`, import.meta.url)),
      false, path);
  }
});

test("trim: chest verbs moved to the thing inspector", () => {
  const state = createState(7);
  const hero = state.actors[0]!;
  hero.inv = { wood: 3 };
  const chest = makeEntity(allocateId(state), "chest", hero.x, hero.y, "G");
  chest.stored.push({ item: "berries", count: 2, stockedStep: 0, storedStep: 0 });
  state.entities.push(chest);
  const inspector = thingInspector(state, chest.id);
  const kinds = inspector?.verbs.map((v) => v.command?.kind);
  assert.ok(kinds?.includes("chestTake"), "take verb present");
  assert.ok(kinds?.includes("chestPut"), "store verb present");
});

test("trim: perk offer moved to the host inspector", () => {
  const state = createState(7);
  const hero = state.actors[0]!;
  hero.growth = { xp: 100000, perks: [], made: [] };
  const inspector = personInspector(state, hero.id);
  assert.ok(inspector?.verbs.some((v) => v.command?.kind === "perk"),
    "perk verb present while one is owed");
});
