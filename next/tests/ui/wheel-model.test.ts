// Radial wheel model (todo #7): at most five items, the right items
// for the hero, a companion and a thing, and a layout that keeps the
// whole ring on screen. Pure model, no DOM.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SKILLS } from "../../src/rules/actions.ts";
import { STAT_KEYS } from "../../src/rules/bonds.ts";
import { STAT_MAX } from "../../src/rules/character.ts";
import { actionsFor } from "../../src/rules/entities.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import {
  WHEEL_ITEM, WHEEL_MAX, WHEEL_RADIUS, WHISPER_WHEEL_MAX,
  companionWheel, entityWheel, giftWheel, hunchWheel, insightWheel, selfWheel, whisperWheel, wheelLayout,
} from "../../src/ui/wheel-model.ts";
import { GATED_RECIPES } from "../../src/rules/hunch.ts";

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
  assert.deepEqual(ids, ["feed", "stance-work", "stance-guard", "details"]);
  assert.equal(wheel.title, buddy.name);
  assert.deepEqual(wheel.items[1]?.command, { kind: "stance", actor: buddy.id, stance: "work" });
  assert.equal(wheel.items[3]?.sheet, "party");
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

test("self wheel: whisper off has no Whisper; on, one Whisper item opens Insight, Gift and Hunch", () => {
  const { hero } = setup();
  hero.water.clean = 2;
  hero.action = null;
  hero.order = { kind: "moveTo", x: 3, y: 3 } as ActorState["order"];
  const plain = selfWheel(hero).items.map((i) => i.id);
  assert.ok(!plain.includes("whisper") && !plain.includes("insight") && !plain.includes("gift"));
  const wheel = selfWheel(hero, true);
  assert.deepEqual(wheel.items.map((i) => i.id), ["whisper"], "no Sleep or Drink on the host's wheel");
  assert.ok(wheel.items.length <= WHISPER_WHEEL_MAX);
  const whisper = wheel.items.find((i) => i.id === "whisper")?.wheel;
  assert.equal(whisper?.title, "Whisper");
  assert.deepEqual(whisper?.items.map((i) => i.id), ["insight", "gift", "hunch", "back"]);
  assert.equal(whisper?.items.find((i) => i.id === "insight")?.wheel?.title, "Insight");
  assert.equal(whisper?.items.find((i) => i.id === "gift")?.wheel?.title, "Gift");
  assert.equal(whisper?.items.find((i) => i.id === "hunch")?.wheel?.title, "Hunch");
  assert.equal(whisper?.items.find((i) => i.id === "back")?.wheel, wheel);
  hero.asleep = true;
  assert.equal(selfWheel(hero, true).items.length, 0, "the action strip owns Wake");
});

test("insight wheel: skills he can still learn, most worked first, Back returns to the root", () => {
  const { hero } = setup();
  for (const s of SKILLS) hero.skillXp[s] = 0;
  hero.skillXp.fishing = 40;
  hero.skillXp.cooking = 5;
  hero.skillXp.hunting = 1e6; // mastered: not offered
  const root = selfWheel(hero, true);
  const wheel = insightWheel(hero, root);
  const ids = wheel.items.map((i) => i.id);
  assert.equal(ids[0], "insight-fishing");
  assert.equal(ids[1], "insight-cooking");
  assert.ok(!ids.includes("insight-hunting"));
  assert.ok(wheel.items.length <= WHISPER_WHEEL_MAX);
  assert.deepEqual(wheel.items[0]?.command,
    { kind: "nudge", actor: hero.id, nudge: "insight", skill: "fishing" });
  const back = wheel.items[wheel.items.length - 1];
  assert.equal(back?.id, "back");
  assert.equal(back?.wheel, root);
});

test("hunch wheel: recipes he has not thought of, nearest first, then Back; none left hides it", () => {
  const { hero } = setup();
  hero.mind.known = [];
  hero.inv.wood = 5;
  hero.inv.leaves = 5;
  const root = selfWheel(hero, true);
  const wheel = hunchWheel(hero, root);
  const ids = wheel.items.map((i) => i.id);
  assert.equal(ids[ids.length - 1], "back");
  // Iron waits on the kiln and the three iron tools on iron: five left out (the plough waits on the era too), plus Back.
  // The old wheel shows at most WHISPER_WHEEL_MAX - 1 recipes (the brain card lists them all).
  assert.equal(ids.length, Math.min(GATED_RECIPES.length - 5, WHISPER_WHEEL_MAX - 1) + 1,
    "the plantable recipes (capped), plus Back");
  for (const waits of ["iron", "ironaxe", "ironknife", "ironpick", "plough"]) assert.ok(!ids.includes(`hunch-${waits}`), waits);
  assert.ok(ids.indexOf("hunch-mortar") > ids.indexOf("hunch-spear"), "the mortar is a bigger stretch");
  assert.deepEqual(wheel.items.find((i) => i.id === "hunch-spear")?.command,
    { kind: "nudge", actor: hero.id, nudge: "hunch", recipe: "spear" });
  assert.equal(wheel.items[wheel.items.length - 1]?.wheel, root);
  hero.mind.known = ["spear"];
  assert.ok(!hunchWheel(hero, root).items.some((i) => i.id === "hunch-spear"), "a known recipe is not offered");
  hero.mind.known = [...GATED_RECIPES];
  assert.ok(!whisperWheel(hero, root).items.some((i) => i.id === "hunch"), "nothing left to think of");
});

test("gift wheel: only stats below the top, then Back", () => {
  const { hero } = setup();
  for (const k of STAT_KEYS) hero.stats[k] = 1;
  hero.stats.int = STAT_MAX;
  const root = selfWheel(hero, true);
  const wheel = giftWheel(hero, root);
  const ids = wheel.items.map((i) => i.id);
  assert.ok(!ids.includes("gift-int"));
  assert.ok(ids.includes("gift-will") && ids.includes("gift-strength"));
  assert.deepEqual(wheel.items.find((i) => i.id === "gift-will")?.command,
    { kind: "nudge", actor: hero.id, nudge: "gift", stat: "will" });
  assert.equal(ids[ids.length - 1], "back");
  assert.equal(wheel.items[wheel.items.length - 1]?.wheel, root);
  assert.ok(wheel.items.length <= WHISPER_WHEEL_MAX);
});

test("layout: seven whisper items stay apart too", () => {
  const { slots } = wheelLayout(WHISPER_WHEEL_MAX, { x: 200, y: 400 }, 390, 800);
  for (let i = 0; i < WHISPER_WHEEL_MAX; i++) {
    const a = slots[i] as { x: number; y: number };
    const b = slots[(i + 1) % WHISPER_WHEEL_MAX] as { x: number; y: number };
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= WHEEL_ITEM);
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
