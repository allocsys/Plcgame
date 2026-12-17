// Radial wheel model (todo #7): at most five items, the right items
// for the hero, a companion and a thing, and a layout that keeps the
// whole ring on screen. Pure model, no DOM.
import assert from "node:assert/strict";
import { test } from "node:test";
import { actionsFor } from "../../src/rules/entities.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import {
  WHEEL_ITEM, WHEEL_MAX, WHEEL_RADIUS, companionWheel, entityWheel, selfWheel, wheelLayout,
} from "../../src/ui/wheel-model.ts";

function setup() {
  const state = createState(7);
  const hero = state.actors[0] as ActorState;
  step(state, [{ kind: "recruit", actor: hero.id, candidate: 0 }]);
  return { state, hero, buddy: state.actors[1] as ActorState };
}

test("self wheel: sleep, bag and craft; stop only while busy; drink only with water", () => {
  const { hero } = setup();
  hero.water.clean = 0;
  hero.water.dirty = 0;
  hero.action = null;
  hero.order = null;
  const idle = selfWheel(hero).items.map((i) => i.id);
  assert.deepEqual(idle, ["sleep", "bag", "craft"]);
  hero.water.clean = 2;
  hero.order = { kind: "moveTo", x: 3, y: 3 } as ActorState["order"];
  const busy = selfWheel(hero).items.map((i) => i.id);
  assert.deepEqual(busy, ["sleep", "stop", "drink", "bag", "craft"]);
  assert.ok(busy.length <= WHEEL_MAX);
});

test("self wheel: a sleeper only gets Wake, the dead get nothing", () => {
  const { hero } = setup();
  hero.asleep = true;
  const asleep = selfWheel(hero);
  assert.deepEqual(asleep.items.map((i) => i.id), ["wake"]);
  assert.deepEqual(asleep.items[0]?.command, { kind: "stop", actor: hero.id });
  hero.asleep = false;
  hero.dead = true;
  assert.equal(selfWheel(hero).items.length, 0);
});

test("self wheel: sleep issues the sleep command", () => {
  const { hero } = setup();
  const sleep = selfWheel(hero).items.find((i) => i.id === "sleep");
  assert.deepEqual(sleep?.command, { kind: "sleep", actor: hero.id });
});

test("companion wheel: offers the other two stances, never the current one", () => {
  const { buddy } = setup();
  buddy.stance = "follow";
  const wheel = companionWheel(buddy);
  const ids = wheel.items.map((i) => i.id);
  assert.deepEqual(ids, ["feed", "stance-work", "stance-guard", "rest", "details"]);
  assert.equal(wheel.title, buddy.name);
  assert.deepEqual(wheel.items[1]?.command, { kind: "stance", actor: buddy.id, stance: "work" });
  assert.equal(wheel.items[4]?.sheet, "party");
  assert.ok(wheel.items.length <= WHEEL_MAX);
});

test("companion wheel: the dead only list details", () => {
  const { buddy } = setup();
  buddy.dead = true;
  assert.deepEqual(companionWheel(buddy).items.map((i) => i.id), ["details"]);
});

test("entity wheel: every action becomes an interact order, at most five", () => {
  const wheel = entityWheel("Trees", actionsFor("tree"), 1, 42);
  assert.deepEqual(wheel.items.map((i) => i.id), ["chop", "forage", "hunt"]);
  assert.deepEqual(wheel.items[0]?.command,
    { kind: "interact", actor: 1, target: 42, action: "chop" });
  const many = Array.from({ length: 9 }, (_, n) => ({ action: `a${n}`, label: `A${n}` }));
  assert.equal(entityWheel("x", many, 1, 2).items.length, WHEEL_MAX);
});

test("every thing's action list fits the wheel without being cut", () => {
  const kinds = ["tree", "bush", "rocks", "water", "swamp", "campfire", "trap", "dog",
    "shelter", "rack", "bed", "raft", "storage", "firepit", "lookout", "garden", "bench", "site"];
  for (const kind of kinds) {
    const worst = actionsFor(kind, {
      lit: true, hasRaw: true, hasDirtyWater: true, dogTamed: true, level: 1,
      species: "cave", dryingReady: true, hull: 10, size: 1,
    });
    assert.ok(worst.length <= WHEEL_MAX, `${kind} lists ${worst.length} actions`);
  }
});

test("layout: opens at the tap point when there is room", () => {
  const layout = wheelLayout(5, { x: 200, y: 400 }, 390, 800);
  assert.equal(layout.cx, 200);
  assert.equal(layout.cy, 400);
  assert.equal(layout.slots.length, 5);
  const first = layout.slots[0] as { x: number; y: number };
  assert.ok(Math.abs(first.x - 200) < 1e-9, "first item straight up");
  assert.ok(Math.abs(first.y - (400 - WHEEL_RADIUS)) < 1e-9);
});

test("layout: near an edge the whole ring slides back on screen", () => {
  const half = WHEEL_ITEM / 2;
  for (const point of [{ x: 0, y: 0 }, { x: 390, y: 800 }, { x: 5, y: 790 }, { x: 389, y: 3 }]) {
    const layout = wheelLayout(5, point, 390, 800);
    for (const slot of layout.slots) {
      assert.ok(slot.x - half >= 0 && slot.x + half <= 390, `x ${slot.x} for ${point.x}`);
      assert.ok(slot.y - half >= 0 && slot.y + half <= 800, `y ${slot.y} for ${point.y}`);
    }
  }
});

test("layout: neighbouring items never overlap", () => {
  for (let count = 2; count <= WHEEL_MAX; count++) {
    const { slots } = wheelLayout(count, { x: 200, y: 400 }, 390, 800);
    for (let i = 0; i < count; i++) {
      const a = slots[i] as { x: number; y: number };
      const b = slots[(i + 1) % count] as { x: number; y: number };
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= WHEEL_ITEM, `count ${count}`);
    }
  }
});
