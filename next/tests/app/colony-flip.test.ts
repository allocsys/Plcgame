// C-6 flip smoke (node): colony chrome is unconditional in
// main, the flag/menu switch/?colony are gone, direct HUD
// wiring is not created, and the opening/migration naming
// contracts behave. Real DOM + screenshots:
// scripts/colony-smoke.mjs (needs a Chromium).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  colonyFirstDayView, migrateToColony, nameHost, nameHousehold,
  nameVoice, newColonyGame,
} from "../../src/sim/colony-start.ts";
import { createState } from "../../src/sim/state.ts";

const read = (path: string): string =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const main = read("../../src/app/main.ts");
const menu = read("../../src/ui/hud-menu.ts");
const colony = read("../../src/app/colony.ts");
const sheet = read("../../src/ui/hud-character.ts");

test("flip: colony chrome always on, no flag or menu switch", () => {
  assert.match(main, /const colonyUi = direct \? createColonyUi/);
  assert.match(main, /newColonyGame\(state\.seed\)/);
  assert.match(main, /migrateToColony\(state\)/);
  for (const src of [main, menu, colony]) {
    assert.doesNotMatch(src, /colonyEnabled|colonyToggle|onColony/);
    assert.doesNotMatch(src, /plcgame\.colony"|params\.get\("colony"\)/);
  }
  assert.doesNotMatch(menu, /Colony mode:/);
});

test("flip: direct stick/buttons/slot wiring not created", () => {
  for (const name of ["createStick", "createActionButton",
    "createFightButtons", "createSneakButton", "createSlotBar",
    "attachKeys", "attachHotkeys"]) {
    assert.doesNotMatch(main, new RegExp(name), name);
  }
});

test("flip: naming sheet wires household/host/voice contracts", () => {
  for (const label of ["Household name", "Host name", "Daimon name"]) {
    assert.match(sheet, new RegExp(label));
  }
  assert.match(main, /nameHousehold\(state, household\)/);
  assert.match(main, /nameHost\(state, name\)/);
  assert.match(main, /nameVoice\(state, voice\)/);
});

test("opening colony: household of 3, names, starter list", () => {
  const state = newColonyGame(7);
  assert.equal(nameHousehold(state, "Ash House"), true);
  assert.equal(nameHost(state, "Mara"), true);
  assert.equal(nameVoice(state, "Itch"), true);
  const view = colonyFirstDayView(state);
  assert.equal(view.household, "Ash House");
  assert.equal(view.host, "Mara");
  assert.equal(view.voice, "Itch");
  assert.ok(view.tasks > 0, "starter list seeded");
  assert.ok(state.actors.filter((a) => !a.dead).length >= 3);
});

test("direct save migrates on boot contract, idempotent after", () => {
  const state = createState(11);
  state.step = 500;
  assert.equal(migrateToColony(state), true);
  assert.equal(state.colony?.enabled, true);
  assert.equal(migrateToColony(state), false);
});
