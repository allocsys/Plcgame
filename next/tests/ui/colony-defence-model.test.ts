// Colony C-5 defence model: gate open/shut, watch roster, dawn
// summary diff, close-gate inspector pin, sim task commands.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addColonyTask, colonyRows, removeColonyTask, reorderColonyTask,
  setColonyPriority, setStockTarget, startColony,
} from "../../src/sim/colony.ts";
import { setNightPreset } from "../../src/sim/colony-night.ts";
import { makeEntity } from "../../src/sim/entity-state.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState, makeActor } from "../../src/sim/state.ts";
import {
  dawnSummary, defenceView, gateOpen, nightSnapshot,
} from "../../src/ui/colony-defence-model.ts";
import { personCards, thingInspector } from "../../src/ui/colony-model.ts";
import { taskRows } from "../../src/ui/colony-tasks-model.ts";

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

function addGate(state: SimState, open: boolean): number {
  const gate = makeEntity(allocateId(state), "gate", 10.5, 10.5, "");
  state.entities.push(gate);
  state.world.walls = { ...(state.world.walls ?? {}) };
  if (open) gate.open = true;
  else state.world.walls["10,10"] = "gate";
  return gate.id;
}

test("defence: walls/gates counted, open gate named, noise gap", () => {
  const { state } = fresh();
  state.entities.push(makeEntity(allocateId(state), "wall", 9.5, 10.5, ""));
  addGate(state, false);
  let view = defenceView(state);
  assert.equal(view.walls, 1);
  assert.equal(view.gates.length, 1);
  assert.equal(view.openGates, 0);
  assert.match(view.headline, /all shut/);
  assert.equal(view.noise, null);
  const gate = state.entities.find((e) => e.kind === "gate");
  assert.ok(gate && !gateOpen(state, gate));
  gate.open = true;
  delete state.world.walls?.["10,10"];
  view = defenceView(state);
  assert.equal(view.openGates, 1);
  assert.match(view.gates[0]?.label ?? "", /OPEN/);
});

test("inspector: open gate offers close pin, shut gate does not", () => {
  const { state } = fresh();
  const id = addGate(state, true);
  const open = thingInspector(state, id);
  assert.match(open?.lines[0] ?? "", /OPEN/);
  const verb = open?.verbs.find((v) => v.action === "closegate");
  assert.equal(verb?.route, "pin");
  assert.equal(verb?.target, id);
  assert.match(open?.gap ?? "", /closegate/);
  const gate = state.entities.find((e) => e.id === id);
  if (gate) gate.open = false;
  state.world.walls = { "10,10": "gate" };
  const shut = thingInspector(state, id);
  assert.match(shut?.lines[0] ?? "", /Shut/);
  assert.equal(shut?.verbs.some((v) => v.action === "closegate"), false);
});

test("watch: roster watcher listed, card marked on watch at night", () => {
  const { state, mate } = fresh();
  setNightPreset(state, mate.id, "watch");
  const view = defenceView(state);
  assert.deepEqual(view.watchers.map((w) => w.name), ["Mara"]);
  // Step into the first half of the night: watch phase, awake.
  for (let step = 0; step < 40000; step += 250) {
    state.step = step;
    const card = personCards(state).find((c) => c.id === mate.id);
    if (card?.watch) {
      assert.equal(card.glyph, "👁");
      assert.match(card.doing, /on watch/);
      return;
    }
  }
  assert.fail("watch phase never reached");
});

test("dawn: hurt, lost stock, signs gained, gate opened", () => {
  const { state, hero, mate } = fresh();
  addGate(state, false);
  hero.inv.wood = 5;
  const before = nightSnapshot(state);
  mate.injury = 2;
  hero.inv.wood = 3;
  state.daimon = { ...(state.daimon ?? {}),
    seen: { [mate.id]: { signs: 1 } } } as SimState["daimon"];
  const gate = state.entities.find((e) => e.kind === "gate");
  if (gate) gate.open = true;
  delete state.world.walls?.["10,10"];
  const dawn = dawnSummary(before, state);
  assert.match(dawn.lines.join(" "), /Mara was hurt/);
  assert.match(dawn.lines.join(" "), /Lost from packs: 2 wood/);
  assert.match(dawn.lines.join(" "), /Signs gained: Mara \+1/);
  assert.match(dawn.lines.join(" "), /gate stands open/);
  const quiet = dawnSummary(nightSnapshot(state), state);
  assert.match(quiet.lines[0] ?? "", /quiet night/);
});

test("task commands: remove/reorder/priority via sim, stock clears", () => {
  const { state } = fresh();
  const a = addColonyTask(state, "chop", 10);
  const b = addColonyTask(state, "gather", 20);
  setStockTarget(state, "chop", "wood", 4, 5);
  assert.equal(colonyRows(state)[0]?.id, b.id);
  assert.equal(reorderColonyTask(state, a.id, -1), true);
  assert.equal(colonyRows(state)[0]?.id, a.id);
  assert.equal(setColonyPriority(state, a.id, 1), true);
  assert.equal(colonyRows(state).at(-1)?.id, a.id);
  const stock = colonyRows(state).find((r) => r.stockItem === "wood");
  assert.ok(stock && removeColonyTask(state, stock.id));
  assert.equal(state.colony?.targets.wood, undefined);
  assert.equal(taskRows(state).some((r) => r.stock), false);
});
