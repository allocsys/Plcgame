import { createIslandState } from "../helpers/island-state.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Command } from "../../src/sim/commands.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { hashState } from "../../src/sim/hash.ts";
import { countOf } from "../../src/sim/inventory.ts";
import type { ActorState, EntityState, SimState } from "../../src/sim/state.ts";

import { step } from "../../src/sim/step.ts";

function hero(state: SimState): ActorState {
  const actor = state.actors[0];
  assert.ok(actor);
  return actor;
}

// Step until the hero is idle (no order, no action) or the cap hits.
function runUntilIdle(state: SimState, maxSteps = 6000): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < maxSteps; i++) {
    const actor = hero(state);
    if (!actor.order && !actor.action) break;
    events.push(...step(state, []));
  }
  assert.equal(hero(state).order, null, "hero never went idle");
  assert.equal(hero(state).action, null, "action never finished");
  return events;
}

function nearest(state: SimState, kind: string): EntityState {
  const actor = hero(state);
  const found = state.entities
    .filter((e) => e.kind === kind)
    .sort((a, b) => Math.hypot(a.x - actor.x, a.y - actor.y) - Math.hypot(b.x - actor.x, b.y - actor.y))[0];
  assert.ok(found, `no ${kind} entity`);
  return found;
}

function farthest(state: SimState, kind: string): EntityState {
  const actor = hero(state);
  const found = state.entities
    .filter((e) => e.kind === kind)
    .sort((a, b) => Math.hypot(b.x - actor.x, b.y - actor.y) - Math.hypot(a.x - actor.x, a.y - actor.y))[0];
  assert.ok(found, `no ${kind} entity`);
  return found;
}

function interact(state: SimState, target: number, action?: string): SimEvent[] {
  const cmd: Command = action
    ? { kind: "interact", actor: hero(state).id, target, action }
    : { kind: "interact", actor: hero(state).id, target };
  return step(state, [cmd]);
}

test("interact walks to a tree and chops it (tap = obvious action)", () => {
  const state = createIslandState(7);
  const actor = hero(state);
  const tree = farthest(state, "tree");
  const spawn = { x: actor.x, y: actor.y };
  const first = interact(state, tree.id);
  assert.ok(first.some((e) => e.type === "orderSet" && e.orderKind === "interact"));
  const events = [...first, ...runUntilIdle(state)];
  assert.ok(events.some((e) => e.type === "actionStarted" && e.action === "chop" && e.target === tree.id));
  assert.ok(events.some((e) => e.type === "actionCompleted" && e.action === "chop"));
  // He walked to within reach and stopped there, not at the centre.
  const dist = Math.hypot(actor.x - tree.x, actor.y - tree.y);
  assert.ok(dist <= 0.9, `dist ${dist}`);
  assert.ok(Math.hypot(actor.x - spawn.x, actor.y - spawn.y) > 0.5, "he walked");
});

test("interact with a named action runs that instead (long-press choice)", () => {
  const state = createIslandState(7);
  const tree = nearest(state, "tree");
  const events = [...interact(state, tree.id, "forage"), ...runUntilIdle(state)];
  assert.ok(events.some((e) => e.type === "actionStarted" && e.action === "forage"));
  assert.ok(!events.some((e) => e.type === "actionStarted" && e.action === "chop"));
});

test("tap water: walk to the bank and drink", () => {
  const state = createIslandState(7);
  const actor = hero(state);
  actor.needs.thirst = 10;
  const water = nearest(state, "water");
  interact(state, water.id);
  const events = runUntilIdle(state);
  assert.ok(events.some((e) => e.type === "actionStarted" && e.action === "drink"));
  assert.ok(actor.needs.thirst > 30, String(actor.needs.thirst)); // 10 + DRINK_GAIN 28 (S3-T6), minus drain
  // He stands on land, within water reach of the source.
  assert.notEqual(state.world.tiles[Math.floor(actor.y)]?.[Math.floor(actor.x)], "W");
  assert.ok(Math.hypot(actor.x - water.x, actor.y - water.y) <= 1.6);
});

test("tap a lit campfire: stoke by default, cook when carrying raw food", () => {
  const state = createIslandState(7);
  const actor = hero(state);
  actor.inv = { wood: 10 };
  // Light a fire where he stands, then burn it down a little.
  for (let tries = 0; tries < 8 && !state.entities.some((e) => e.kind === "campfire" && e.lit); tries++) {
    step(state, [{ kind: "doAction", actor: actor.id, action: "fire" }]);
    runUntilIdle(state);
  }
  const campfire = state.entities.find((e) => e.kind === "campfire");
  assert.ok(campfire?.lit);
  campfire.fuelSteps = 1000;
  const woodBefore = countOf(actor, "wood");
  const stokeEvents = [...interact(state, campfire.id), ...runUntilIdle(state)];
  assert.ok(stokeEvents.some((e) => e.type === "actionStarted" && e.action === "stoke"));
  assert.equal(countOf(actor, "wood"), woodBefore - 1);
  // With raw fish in the pack the obvious action is cooking.
  actor.inv.fish = 1;
  actor.stacks = [{ item: "fish", count: 1, stockedStep: state.step }];
  const cookEvents = [...interact(state, campfire.id), ...runUntilIdle(state)];
  assert.ok(cookEvents.some((e) => e.type === "actionStarted" && e.action === "cook"));
  assert.equal(countOf(actor, "cooked"), 1);
});

test("interact failures end the order with an event, never a lock", () => {
  const state = createIslandState(7);
  const actor = hero(state);
  // Unknown target is rejected outright.
  const rejected = interact(state, 424242);
  assert.ok(rejected.some((e) => e.type === "commandRejected"));
  // Target vanishing mid-walk fails the order.
  const tree = farthest(state, "tree");
  interact(state, tree.id);
  step(state, []);
  state.entities = state.entities.filter((e) => e.id !== tree.id);
  const gone = step(state, []);
  assert.ok(gone.some((e) => e.type === "interactFailed" && e.reason.includes("gone")));
  assert.equal(actor.order, null);
  // A spent bush refuses on arrival with the old message.
  const bush = nearest(state, "bush");
  const stock = bush.stocks.forage;
  assert.ok(stock);
  stock.left = 0;
  stock.atStep = state.step;
  actor.x = bush.x;
  actor.y = bush.y;
  const spent = interact(state, bush.id);
  assert.ok(spent.some((e) => e.type === "interactFailed" && e.reason.includes("picked clean")));
  assert.equal(actor.order, null);
  assert.equal(actor.action, null);
});

test("a new order mid-walk redirects; stop cancels the interact", () => {
  const state = createIslandState(7);
  const actor = hero(state);
  const tree = farthest(state, "tree");
  interact(state, tree.id);
  for (let i = 0; i < 10; i++) step(state, []);
  const events = step(state, [{ kind: "stop", actor: actor.id }]);
  assert.ok(events.some((e) => e.type === "orderCleared"));
  assert.equal(actor.order, null);
  const at = { x: actor.x, y: actor.y };
  for (let i = 0; i < 50; i++) step(state, []);
  assert.equal(actor.x, at.x);
  assert.equal(actor.y, at.y);
});

// Determinism extended (plan.md 12.8): a scripted morning of (seed 98: the
// script needs its chop to find wood, which is luck of the draw)
// interact, craft, eat and drink replays identically across a
// save/reload in the middle.
test("interact/craft/eat replay is deterministic across reload", () => {
  const script = (reloadAt: number | null): SimState => {
    let state = createIslandState(98);
    const heroId = hero(state).id;
    const tree = nearest(state, "tree");
    const bush = nearest(state, "bush");
    const water = nearest(state, "water");
    const commandsAt = new Map<number, Command[]>([
      [0, [{ kind: "interact", actor: heroId, target: tree.id }]],
      [1500, [{ kind: "interact", actor: heroId, target: bush.id }]],
      [3000, [{ kind: "craft", actor: heroId, recipe: "campfire" }]],
      [4500, [{ kind: "doAction", actor: heroId, action: "eat" }]],
      [5500, [{ kind: "interact", actor: heroId, target: water.id }]],
      [8000, [{ kind: "interact", actor: heroId, target: tree.id, action: "forage" }]],
    ]);
    for (let i = 0; i < 10000; i++) {
      step(state, commandsAt.get(state.step) ?? []);
      if (reloadAt !== null && state.step === reloadAt) {
        state = JSON.parse(JSON.stringify(state)) as SimState;
      }
    }
    return state;
  };
  const plain = script(null);
  const reloaded = script(3200);
  assert.equal(hashState(reloaded), hashState(plain));
  assert.deepEqual(reloaded, plain);
  // The morning really happened: he gathered, ate or drank, and the
  // campfire entity exists (lit or burnt down).
  assert.ok(plain.entities.some((e) => e.kind === "campfire"));
  assert.equal(hero(plain).dead, false);
});
