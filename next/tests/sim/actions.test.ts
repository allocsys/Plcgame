import assert from "node:assert/strict";
import { test } from "node:test";
import { actionDef } from "../../src/rules/actions.ts";
import { ITEMS } from "../../src/rules/items.ts";
import { DRINK_GAIN } from "../../src/rules/needs.ts";
import { passable } from "../../src/rules/terrain.ts";
import { actionProgress, dangerInterrupt } from "../../src/sim/actions.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function hero(state: SimState): ActorState {
  const actor = state.actors[0];
  assert.ok(actor);
  return actor;
}

function doAction(state: SimState, action: string, target?: number): SimEvent[] {
  const command =
    target === undefined
      ? { kind: "doAction" as const, actor: hero(state).id, action }
      : { kind: "doAction" as const, actor: hero(state).id, action, target };
  return step(state, [command]);
}

// Actions validate their context now (S2-T4): chop and hunt need a
// forest, fish needs water beside the hero.
function placeOn(state: SimState, code: string): void {
  const actor = hero(state);
  for (let y = 0; y < state.world.height; y++) {
    for (let x = 0; x < state.world.width; x++) {
      if (state.world.tiles[y]?.[x] === code) {
        actor.x = x + 0.5;
        actor.y = y + 0.5;
        return;
      }
    }
  }
  throw new Error(`no ${code} tile`);
}

function placeNearWater(state: SimState): void {
  const actor = hero(state);
  for (let y = 0; y < state.world.height; y++) {
    for (let x = 0; x < state.world.width; x++) {
      const near = [[0, -1], [1, 0], [0, 1], [-1, 0]].some(
        ([a, b]) => state.world.tiles[y + (b ?? 0)]?.[x + (a ?? 0)] === "W",
      );
      if (near && state.world.tiles[y]?.[x] !== "W") {
        actor.x = x + 0.5;
        actor.y = y + 0.5;
        return;
      }
    }
  }
  throw new Error("no shore tile");
}

function run(state: SimState, steps: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < steps; i++) events.push(...step(state, []));
  return events;
}

test("an action completes in exactly its duration in steps (drink)", () => {
  const state = createState(7);
  const actor = hero(state);
  actor.needs.thirst = 10;
  actor.water.clean = 1; // carried clean water, drunk first
  const total = (actionDef("drink")?.seconds ?? 0) * 20;
  const started = doAction(state, "drink");
  assert.ok(started.some((e) => e.type === "actionStarted" && e.totalSteps === total));
  assert.equal(actor.action?.progressSteps, 1); // the starting step counts
  assert.equal(actionProgress(actor), 1 / total);
  const almost = run(state, total - 2);
  assert.ok(!almost.some((e) => e.type === "actionCompleted"));
  assert.equal(actor.action?.progressSteps, total - 1);
  const done = run(state, 1);
  assert.ok(done.some((e) => e.type === "actionCompleted" && e.action === "drink"));
  assert.equal(actor.action, null);
  assert.equal(actor.order, null);
  assert.equal(actionProgress(actor), null);
  // Drink restores DRINK_GAIN (28 since S3-T6), minus the drain meanwhile.
  assert.ok(actor.needs.thirst > 10 + DRINK_GAIN - 1 && actor.needs.thirst <= 10 + DRINK_GAIN,
    String(actor.needs.thirst));
});

test("eat restores hunger through the effect table", () => {
  const state = createState(7);
  const actor = hero(state);
  actor.needs.hunger = 20;
  actor.inv = { cooked: 1 };
  actor.stacks = [{ item: "cooked", count: 1, stockedStep: 0 }];
  doAction(state, "eat");
  run(state, (actionDef("eat")?.seconds ?? 0) * 20);
  const gain = ITEMS.cooked?.eat?.gain ?? 0; // 18 since S3-T6
  assert.ok(actor.needs.hunger > 20 + gain - 1 && actor.needs.hunger <= 20 + gain,
    String(actor.needs.hunger));
});

test("skill shortens a worky action in the sim (building 10: chop at half time)", () => {
  const state = createState(7);
  const actor = hero(state);
  actor.skillXp = { building: 1000 }; // level 10
  placeOn(state, "F");
  const half = ((actionDef("chop")?.seconds ?? 0) * 20) / 2;
  const events = doAction(state, "chop");
  assert.ok(events.some((e) => e.type === "actionStarted" && e.totalSteps === half));
  run(state, half - 1);
  assert.equal(actor.action, null);
});

test("a new move order interrupts mid-action and banks kept progress", () => {
  const state = createState(7);
  const actor = hero(state);
  placeOn(state, "F");
  doAction(state, "chop"); // keepProgress, retuned duration S3-T6
  run(state, 49); // 50 steps of progress
  // A passable neighbouring tile centre to walk to.
  let target = { x: actor.x, y: actor.y };
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const tx = Math.floor(actor.x) + dx;
    const ty = Math.floor(actor.y) + dy;
    if (passable(state.world, tx, ty)) {
      target = { x: tx + 0.5, y: ty + 0.5 };
      break;
    }
  }
  const events = step(state, [{ kind: "moveTo", actor: actor.id, x: target.x, y: target.y }]);
  const interrupted = events.find((e) => e.type === "actionInterrupted");
  assert.ok(interrupted && interrupted.type === "actionInterrupted");
  assert.equal(interrupted.reason, "newOrder");
  assert.equal(interrupted.progressSteps, 50);
  assert.equal(interrupted.kept, true);
  assert.equal(actor.action, null);
  assert.equal(actor.keptProgress["chop"], 50);
  // Starting again resumes from the banked progress.
  const restarted = doAction(state, "chop");
  assert.ok(restarted.some((e) => e.type === "actionStarted" && e.resumedSteps === 50));
  assert.equal(hero(state).action?.progressSteps, 51);
  run(state, (actionDef("chop")?.seconds ?? 0) * 20 - 51);
  assert.equal(actor.action, null); // completed on the last remaining step
  assert.equal(actor.keptProgress["chop"], undefined);
});

test("interrupted fleeting work discards its progress (fish)", () => {
  const state = createState(7);
  const actor = hero(state);
  placeNearWater(state);
  doAction(state, "fish");
  run(state, 29);
  const events = step(state, [{ kind: "stop", actor: actor.id }]);
  const interrupted = events.find((e) => e.type === "actionInterrupted");
  assert.ok(interrupted && interrupted.type === "actionInterrupted");
  assert.equal(interrupted.reason, "stopped");
  assert.equal(interrupted.kept, false);
  assert.deepEqual(actor.keptProgress, {});
  const restarted = doAction(state, "fish");
  assert.ok(restarted.some((e) => e.type === "actionStarted" && e.resumedSteps === 0));
});

test("a new action order interrupts the old one; no lock anywhere", () => {
  const state = createState(7);
  const actor = hero(state);
  actor.inv.wood = 4;
  doAction(state, "shelter");
  run(state, 10);
  actor.water.clean = 1;
  const events = doAction(state, "drink");
  assert.ok(
    events.some((e) => e.type === "actionInterrupted" && e.action === "shelter" && e.kept),
  );
  assert.equal(actor.action?.actionId, "drink");
});

test("invalid actions are rejected and never interrupt running work", () => {
  const state = createState(7);
  const actor = hero(state);
  placeOn(state, "F");
  doAction(state, "chop");
  run(state, 10);
  for (const bad of ["teleport", ""]) {
    const events = doAction(state, bad);
    assert.ok(events.some((e) => e.type === "commandRejected"), bad);
    assert.equal(actor.action?.actionId, "chop");
  }
  const missing = doAction(state, "chop", 4242);
  assert.ok(missing.some((e) => e.type === "commandRejected"));
  assert.equal(actor.action?.actionId, "chop");
});

test("a target must be within reach to start, and vanishing interrupts", () => {
  const state = createState(7);
  const actor = hero(state);
  state.entities = [makeEntity(900, "tree", actor.x + 5, actor.y, "F")];
  const far = doAction(state, "chop", 900);
  assert.ok(far.some((e) => e.type === "commandRejected" && e.reason.includes("reach")));
  assert.equal(actor.action, null);

  const tree = state.entities[0] as { x: number; y: number };
  tree.x = actor.x + 0.5;
  tree.y = actor.y;
  doAction(state, "chop", 900);
  run(state, 20);
  state.entities = [];
  const events = run(state, 1);
  const interrupted = events.find((e) => e.type === "actionInterrupted");
  assert.ok(interrupted && interrupted.type === "actionInterrupted");
  assert.equal(interrupted.reason, "targetGone");
  assert.equal(interrupted.kept, true);
  assert.equal(actor.keptProgress["chop:900"], 21);
  assert.equal(actor.order, null);
});

test("danger interrupts work through the placeholder hook (predators, Slice 3)", () => {
  const state = createState(7);
  const actor = hero(state);
  placeOn(state, "F");
  doAction(state, "hunt");
  run(state, 10);
  const events: SimEvent[] = [];
  assert.equal(dangerInterrupt(state, actor.id, events), true);
  assert.ok(events.some((e) => e.type === "actionInterrupted" && e.reason === "danger"));
  assert.equal(actor.action, null);
  assert.equal(actor.order, null);
  assert.equal(dangerInterrupt(state, actor.id, []), false); // nothing running
});

test("progress fraction is exposed for the ring and survives a reload", () => {
  const state = createState(7);
  const actor = hero(state);
  actor.inv.wood = 4;
  doAction(state, "shelter");
  const total = (actionDef("shelter")?.seconds ?? 0) * 20;
  run(state, total / 4 - 1);
  assert.equal(actionProgress(actor), 0.25);
  const reloaded = JSON.parse(JSON.stringify(state)) as SimState;
  assert.equal(actionProgress(hero(reloaded)), 0.25);
  run(reloaded, total - total / 4);
  assert.equal(hero(reloaded).action, null);
});
