// Colony C-3 model: task rows (rank/icon/current-target/glyph),
// stock rows, derived explanatory alerts, pin host included.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addColonyTask, pinColonyOrder, pullColonyJob, setStockTarget,
  startColony,
} from "../../src/sim/colony.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState, makeActor } from "../../src/sim/state.ts";
import { setNightPreset } from "../../src/sim/colony-night.ts";
import {
  STOCK_GOODS, TASK_VERBS, alertBoard, colonyAlerts, recruitView,
  rosterRows, stockRows, taskRows,
} from "../../src/ui/colony-tasks-model.ts";

function fresh(): { state: SimState; hero: ActorState; mate: ActorState } {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  const mate = makeActor(allocateId(state), null, "companion",
    hero.x + 1, hero.y, 1.9, "Mara");
  mate.stance = "work";
  state.actors.push(mate);
  startColony(state);
  return { state, hero, mate };
}

test("rows: rank, icon, stock current/target, one glyph each", () => {
  const { state, hero } = fresh();
  setStockTarget(state, "chop", "wood", 8, 5);
  addColonyTask(state, "gather", 9);
  hero.inv.wood = 3;
  const rows = taskRows(state);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.rank, 1);
  assert.match(rows[0]?.title ?? "", /Gather/);
  assert.ok(rows[0]?.icon);
  assert.deepEqual(rows[1]?.stock,
    { item: "wood", label: "Wood", current: 3, target: 8 });
  assert.equal(rows[1]?.title, "Wood");
  assert.match(rows[1]?.detail ?? "", /^3 in packs/);
  for (const row of rows) assert.ok(["✓", "…", "!"].includes(row.glyph));
  hero.inv.wood = 8;
  assert.equal(taskRows(state)[1]?.glyph, "✓");
});

test("stock rows: every good counted, target only where set", () => {
  const { state, hero } = fresh();
  setStockTarget(state, "chop", "wood", 8);
  hero.inv.wood = 2;
  const rows = stockRows(state);
  assert.equal(rows.length, STOCK_GOODS.length);
  const wood = rows.find((r) => r.item === "wood");
  assert.equal(wood?.current, 2);
  assert.equal(wood?.target, 8);
  assert.equal(rows.find((r) => r.item === "clay")?.target, null);
  assert.deepEqual(rows.map((r) => r.label),
    ["Wood", "Cooked food", "Fish", "Berries", "Stones", "Clay", "Meat"]);
});

test("alerts: sim board blocked row names who/job/missing, jump point", () => {
  const { state, mate } = fresh();
  pinColonyOrder(state, mate.id, "stoke"); // no lit fire, no wood
  const alert = colonyAlerts(state).find((a) => a.kind === "blocked");
  assert.ok(alert);
  assert.equal(alert.who, "Mara");
  assert.equal(alert.what, "stoke");
  assert.ok(alert.missing.length > 0);
  assert.match(alert.message, /Mara/);
  assert.equal(alert.x, mate.x);
  assert.equal(alert.y, mate.y);
});

test("alerts: sim board low need names person, missing food", () => {
  const { state, mate } = fresh();
  mate.needs.hunger = 5;
  const alert = colonyAlerts(state).find(
    (a) => a.kind === "needs" && a.who === "Mara");
  assert.ok(alert);
  assert.match(alert.message, /hunger 5/);
  assert.match(alert.missing, /food/);
  assert.equal(alert.x, mate.x);
});

test("alert board: speedHeld mirrors sim danger; roster + recruit views", () => {
  const { state, mate } = fresh();
  const board = alertBoard(state);
  assert.equal(board.speedHeld, board.danger);
  assert.equal(typeof board.night, "boolean");
  assert.ok(setNightPreset(state, mate.id, "watch"));
  const row = rosterRows(state).find((r) => r.id === mate.id);
  assert.equal(row?.preset, "watch");
  const recruit = recruitView(state);
  assert.match(recruit.headline, /2\/6 colonists/);
  assert.match(recruit.detail, /food/);
  assert.match(recruit.detail, /bed/);
});

test("pin host: pinned row pulls for the host, persists in save", () => {
  const { state, hero } = fresh();
  addColonyTask(state, "gather", 9);
  pinColonyOrder(state, hero.id, "chop");
  const rows = taskRows(state);
  assert.equal(rows[0]?.pinnedTo, hero.name);
  assert.equal(pullColonyJob(state, hero)?.act, "chop");
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  if (loaded.ok) {
    assert.equal(loaded.state.colony?.tasks.length, 2);
    assert.ok(loaded.state.colony?.tasks.some(
      (t) => t.pinnedTo === hero.id && t.act === "chop"));
  }
});

test("add-task verbs are all pullable acts with labels", () => {
  assert.ok(TASK_VERBS.length >= 8);
  for (const verb of TASK_VERBS) {
    assert.ok(verb.act.length > 0 && verb.label.length > 0);
  }
});
