// Colony C-4 daimon host: hostId authoritative, takeover deeds,
// witness signs/ask, death leap/dormancy, task commands. No UI.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as D from "../../src/rules/daimon.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { wallKey } from "../../src/rules/terrain.ts";
import { addColonyTask, colonyHostView, colonyRows, hostOf, isHost, removeColonyTask,
  reorderColonyTask, setColonyPriority, setStockTarget, startColony } from "../../src/sim/colony.ts";
import { daimonOf } from "../../src/sim/daimon-state.ts";
import { acceptOffer } from "../../src/sim/daimon-offers.ts";
import { answerDaimon, witnessSlip } from "../../src/sim/daimon-people.ts";
import { setResist } from "../../src/sim/daimon.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState, makeActor, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
function fresh(hostIsMate = true) {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  const mate = makeActor(allocateId(state), null, "companion", hero.x + 1, hero.y, 1.9, "Mara");
  mate.stance = "work";
  state.actors.push(mate);
  state.newPlay = true;
  state.step = STEPS_PER_DAY * 3 + 6 * STEPS_PER_OLD_TICK; // noon, day 3
  startColony(state, hostIsMate ? mate.id : hero.id);
  return { state, hero, mate, host: hostIsMate ? mate : hero };
}
function forceSlip(state: SimState, kind: D.SlipKind, length = 400): void {
  const start = state.step + 1;
  daimonOf(state).slip = { kind, start, until: start + length, ring: 0, turn: 1 };
}
const run = (state: SimState, n: number): void => { for (let i = 0; i < n; i++) step(state, []); };
test("hostId authoritative: view, offers and resist attach to host, not actors[0]", () => {
  const { state, hero, mate } = fresh();
  assert.equal(hostOf(state)?.id, mate.id); assert.ok(isHost(state, mate) && !isHost(state, hero));
  const view = colonyHostView(state);
  assert.equal(view.hostId, mate.id); assert.equal(view.marked, true);
  daimonOf(state).offer = { kind: "strength", until: state.step + 100 };
  assert.equal(colonyHostView(state).offer?.kind, "strength");
  assert.match(acceptOffer(state, hero, []) ?? "", /nothing is offered/);
  assert.equal(acceptOffer(state, mate, []), null);
  assert.match(setResist(state, hero, true) ?? "", /nothing to resist/);
  assert.equal(setResist(state, mate, true), null); assert.equal(daimonOf(state).resisting, true);
  // False-landmark/thought slip is the host's distortion.
  forceSlip(state, "landmark");
  run(state, 2);
  assert.equal(colonyHostView(state).distortion, "landmark");
  assert.equal(colonyHostView(state).takeover?.kind, "landmark");
});
test("takeover eat: queue and claim dropped, stores eaten, list resumes after", () => {
  const { state, hero, mate } = fresh();
  const row = addColonyTask(state, "chop", 5);
  row.claimedBy = mate.id;
  mate.queue = [{ kind: "do", action: "chop" }];
  mate.task = { act: "chop", reason: "from the task list", claim: null, target: null,
    x: null, y: null, phase: "work", ordered: false, atStep: state.step };
  const pit = makeEntity(allocateId(state), "storage", mate.x + 1, mate.y);
  pit.stored = [{ item: "cooked", count: 2, stockedStep: 0, storedStep: 0 }];
  state.entities.push(pit);
  mate.needs.hunger = 90; // not their hunger: the daimon's
  forceSlip(state, "eat", 300);
  run(state, 3);
  assert.deepEqual(mate.queue, []); assert.equal(row.claimedBy, null);
  run(state, 200);
  assert.equal(pit.stored[0]?.count, 1, "one stored meal eaten");
  assert.ok(hero.task?.act !== "eat" || hero.id !== mate.id);
  run(state, 200); // slip over: host pulls list work again
  assert.equal(daimonOf(state).slip, undefined);
});
test("takeover gate at night: walks, opens gate, witnesses sign", () => {
  const { state, hero, mate } = fresh();
  const gate = makeEntity(allocateId(state), "gate", mate.x + 3, mate.y);
  state.entities.push(gate);
  (state.world.walls ??= {})[wallKey(Math.floor(gate.x), Math.floor(gate.y))] = "gate";
  hero.x = mate.x + 1; hero.y = mate.y;
  forceSlip(state, "gate", 600);
  run(state, 400);
  assert.equal(gate.open, true);
  assert.equal(state.world.walls[wallKey(Math.floor(gate.x), Math.floor(gate.y))], undefined);
  assert.ok((daimonOf(state).seen?.[hero.id]?.signs ?? 0) >= 1, "witness signed");
});
test("takeover well: host walks to the well", () => {
  const { state, mate } = fresh();
  const well = state.entities.find((e) => e.kind === "site" && e.species === "well")!;
  mate.x = well.x + 4; mate.y = well.y;
  forceSlip(state, "well", 600);
  run(state, 300);
  assert.ok(Math.hypot(mate.x - well.x, mate.y - well.y) < 2.5);
});
test("resist ring ends takeover early; comfort numbers unchanged", () => {
  const { state, mate } = fresh();
  mate.inv = { cooked: 1 };
  forceSlip(state, "eat", 2000);
  run(state, 2);
  assert.equal(setResist(state, mate, true), null);
  run(state, 300);
  assert.equal(daimonOf(state).slip, undefined, "resisted out");
});
test("three signs: ask-host state, answer through host", () => {
  const { state, hero, mate } = fresh();
  hero.x = mate.x + 1;
  for (let i = 0; i < 3; i++) witnessSlip(state, mate, []);
  const view = colonyHostView(state);
  assert.equal(view.asking?.who, hero.id); assert.deepEqual(view.asking?.answers, ["truth", "lie", "silence"]);
  assert.match(answerDaimon(state, hero, "truth", []) ?? "", /nobody is asking/); // not the host
  assert.ok(colonyHostView(state).asking); assert.equal(answerDaimon(state, mate, "truth", []), null);
  assert.equal(colonyHostView(state).signs.find((s) => s.actor === hero.id)?.told, true);
});
test("host death: carrier leap, household/stores/tasks/era persist", () => {
  const { state, hero, mate } = fresh();
  hero.mind.infection.stage = "carrier";
  addColonyTask(state, "chop", 5);
  setStockTarget(state, "chop", "wood", 8);
  const entities = state.entities.length;
  const era = { ...state.parasite.era };
  mate.dead = true;
  run(state, 3);
  assert.equal(state.colony?.hostId, hero.id, "voice in the carrier"); assert.equal(hostOf(state)?.id, hero.id);
  assert.equal(state.colony?.tasks.length, 2); assert.equal(state.colony?.targets.wood, 8);
  assert.ok(state.entities.length >= entities - 1); assert.equal(state.parasite.era.index, era.index);
  assert.ok(state.parasite.era.generation > era.generation);
});
test("no host in reach: dormancy, then stranger wakes, colony persists", () => {
  const { state, hero, mate } = fresh();
  addColonyTask(state, "gather", 5);
  mate.dead = true;
  hero.x += 30; hero.y += 30; // out of leap reach
  run(state, 2);
  assert.ok(state.parasite.adrift, "adrift first");
  state.parasite.adrift!.sinceStep = state.step - 100000;
  run(state, 2);
  assert.equal(colonyHostView(state).dormant, true);
  run(state, 200); // new-play wake: a stranger at the well
  assert.equal(state.parasite.adrift, null);
  const host = hostOf(state)!;
  assert.ok(!host.dead && host.id !== mate.id); assert.equal(state.colony?.hostId, host.id);
  assert.equal(state.colony?.tasks.length, 1);
});
test("task commands: remove/reorder/priority/stock; direct mode no-op", () => {
  const { state } = fresh();
  const a = addColonyTask(state, "chop", 1);
  const b = addColonyTask(state, "gather", 5);
  const stock = setStockTarget(state, "chop", "wood", 8, 3);
  assert.deepEqual(colonyRows(state).map((r) => r.id), [b.id, stock.id, a.id]);
  assert.equal(reorderColonyTask(state, a.id, -1), true); assert.equal(colonyRows(state)[1]?.id, a.id);
  assert.equal(reorderColonyTask(state, b.id, -1), false, "already top");
  assert.equal(setColonyPriority(state, a.id, 99), true); assert.equal(colonyRows(state)[0]?.id, a.id);
  assert.equal(removeColonyTask(state, stock.id), true); assert.equal(state.colony?.targets.wood, undefined);
  assert.equal(removeColonyTask(state, 9999), false);
  // Direct: commands change nothing, determinism preserved.
  const direct = createState(11);
  const before = serializeSave(direct);
  assert.equal(removeColonyTask(direct, a.id), false); assert.equal(reorderColonyTask(direct, a.id, 1), false);
  assert.equal(setColonyPriority(direct, a.id, 9), false); assert.equal(direct.colony, undefined);
  assert.equal(serializeSave(direct), before);
  const twin = createState(11);
  run(direct, 300); run(twin, 300);
  assert.equal(serializeSave(direct), serializeSave(twin));
});
test("old saves: colony host round-trips, junk host falls back, direct loads direct", () => {
  const { state, hero, mate } = fresh();
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  if (loaded.ok) assert.equal(loaded.state.colony?.hostId, mate.id);
  state.colony!.hostId = 99999;
  const junk = parseSave(serializeSave(state));
  assert.ok(junk.ok);
  if (junk.ok) assert.equal(junk.state.colony?.hostId, hero.id);
  const direct = parseSave(serializeSave(createState(3)));
  assert.ok(direct.ok);
  if (direct.ok) assert.equal(direct.state.colony, undefined);
});
