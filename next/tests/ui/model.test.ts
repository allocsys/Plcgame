// HUD model (S2-T6, plan.md 12.15): need bar states, craft list
// ready-first with costs, message feed cap, clock/speed mark, and the
// no-busy-lock guarantee -- no lock exists anywhere in next/src, and
// a sheet-worth of commands mid-action always lands.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  FEED_CAP, actionModel, bagModel, candidateModel, clockModel, craftModel,
  eventMessage, needBars, newcomerModel, partyModel, pushMessage, visibleMessages,
} from "../../src/ui/model.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

test("clock: day, 06:00 start, real weather, speed mark only when fast", () => {
  assert.deepEqual(clockModel(0, 1), { day: 1, time: "06:00", weather: "spring · clear", speedMark: null });
  assert.equal(clockModel(18000, 8).day, 2);
  assert.equal(clockModel(18000, 8).speedMark, "x8");
  assert.equal(clockModel(9000, 1).time, "18:00");
});

test("need bars: ok / low / critical states, hp as a share", () => {
  const bars = needBars({ hunger: 80, thirst: 15, warmth: 0, energy: 100, hp: 5, maxHp: 20 });
  const byId = Object.fromEntries(bars.map((b) => [b.id, b]));
  assert.equal(byId.hunger?.state, "ok");
  assert.equal(byId.thirst?.state, "low");
  assert.equal(byId.warmth?.state, "critical");
  assert.equal(byId.hp?.value, 25);
  assert.equal(byId.hp?.state, "low");
  assert.equal(bars.length, 5);
});

test("bag: pack order, counts, use labels, carried water", () => {
  const state = createState(3);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.inv = { berries: 3, wood: 5, torch: 1 };
  hero.water = { clean: 2, dirty: 1, risk: 0 };
  const bag = bagModel(hero);
  // Pack order, then the worn shirt (S3-T3).
  assert.deepEqual(bag.rows.map((r) => r.item), ["wood", "berries", "torch", "shirt"]);
  assert.equal(bag.rows.find((r) => r.item === "berries")?.useLabel, "Eat");
  assert.equal(bag.rows.find((r) => r.item === "torch")?.useLabel, "Light");
  assert.equal(bag.rows.find((r) => r.item === "wood")?.useLabel, null);
  assert.deepEqual(bag.water, { clean: 2, dirty: 1, cap: 0 });
});

test("craft: ready first, costs spelled out, refusals as notes", () => {
  const state = createState(3);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.inv = { wood: 2, leaves: 4 }; // campfire + rope ready, rest not
  const rows = craftModel(state, hero);
  const firstNotReady = rows.findIndex((r) => !r.ready);
  assert.ok(firstNotReady > 0, "something is ready");
  assert.ok(rows.slice(firstNotReady).every((r) => !r.ready), "ready rows all come first");
  const campfire = rows.find((r) => r.recipe === "campfire");
  assert.equal(campfire?.ready, true);
  assert.match(campfire?.costText ?? "", /2 wood/);
  const rope = rows.find((r) => r.recipe === "rope");
  assert.equal(rope?.ready, true);
  const arrows = rows.find((r) => r.recipe === "arrows");
  assert.equal(arrows?.ready, false);
  assert.match(arrows?.note ?? "", /workbench/);
  for (const row of rows) {
    if (!row.ready) assert.ok(row.note, `${row.recipe} says why not`);
  }
});

test("action model: ring progress, walking, sleeping, idle", () => {
  const state = createState(3);
  const hero = state.actors[0];
  assert.ok(hero);
  assert.equal(actionModel(hero), null);
  hero.action = {
    actionId: "chop", targetId: null, item: null,
    progressSteps: 90, totalSteps: 180, keepProgress: true,
  };
  const chopping = actionModel(hero);
  assert.equal(chopping?.label, "Chopping wood");
  assert.equal(chopping?.progress, 0.5);
  assert.equal(chopping?.canStop, true);
  hero.action = null;
  step(state, [{ kind: "sleep", actor: hero.id }]);
  assert.equal(actionModel(hero)?.label, "Sleeping");
  assert.equal(actionModel(hero)?.sleeping, true);
});

test("message feed: capped, newest visible, events map to short lines", () => {
  let feed: string[] = [];
  for (let n = 0; n < FEED_CAP + 10; n++) feed = pushMessage(feed, `m${n}`);
  assert.equal(feed.length, FEED_CAP);
  assert.deepEqual(visibleMessages(feed), [`m${FEED_CAP + 7}`, `m${FEED_CAP + 8}`, `m${FEED_CAP + 9}`]);
  assert.equal(eventMessage({ type: "itemGained", actor: 1, item: "wood", count: 2 }), "+2 Wood");
  assert.equal(eventMessage({ type: "needLow", actor: 1, need: "thirst", value: 10 }),
    "Thirsty — find water");
  assert.equal(eventMessage({ type: "woke", actor: 1, reason: "danger" }), "Danger wakes you!");
  assert.equal(eventMessage({ type: "orderSet", actor: 1, orderKind: "moveTo" }), null);
});

test("no busy lock exists in next/src (Slice 2 acceptance)", () => {
  const srcDir = fileURLToPath(new URL("../../src/", import.meta.url));
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return walk(path);
      return entry.name.endsWith(".ts") ? [path] : [];
    });
  for (const file of walk(srcDir)) {
    const code = readFileSync(file, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/\/\/.*$/gm, " ");
    assert.ok(!/\bbusy\b/i.test(code), `${file} mentions a busy lock`);
    assert.ok(!/\block(ed|ing)?\b/i.test(code), `${file} mentions a lock`);
  }
});

test("orders land mid-action and mid-sleep: nothing ever blocks input", () => {
  const state = createState(3);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.inv.wood = 2;
  step(state, [{ kind: "craft", actor: hero.id, recipe: "campfire" }]);
  assert.equal(hero.action?.actionId, "fire");
  // Mid-action: a use order interrupts cleanly and starts at once.
  hero.inv.berries = 1;
  const events = step(state, [{ kind: "use", actor: hero.id, item: "berries" }]);
  assert.ok(events.some((e) => e.type === "actionInterrupted" && e.reason === "newOrder"));
  assert.equal(hero.action?.actionId, "eat");
  // Mid-sleep: a move order wakes and walks.
  step(state, [{ kind: "sleep", actor: hero.id }]);
  assert.equal(hero.asleep, true);
  step(state, [{ kind: "moveTo", actor: hero.id, x: hero.x, y: hero.y }]);
  assert.equal(hero.asleep, false);
});

test("party model: strip rows, candidates on day one, newcomer, messages", () => {
  const state = createState(7);
  const hero = state.actors[0];
  assert.ok(hero);
  assert.equal(candidateModel(state).length, 4);
  assert.ok(candidateModel(state).every((c) => c.canInvite));
  step(state, [{ kind: "recruit", actor: hero.id, candidate: 0 }]);
  const rows = partyModel(state);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.stance, "follow");
  assert.ok(rows[0]?.name);
  assert.equal(candidateModel(state)[0]?.joined, true);
  assert.equal(newcomerModel(state), null);
  state.step = 18000;
  assert.deepEqual(candidateModel(state), [], "pool closes after day one");
  assert.match(eventMessage({ type: "companionJoined", actor: 3, name: "Mara" }) ?? "", /Mara/);
  assert.match(eventMessage({ type: "tookOver", actor: 3, name: "Mara" }) ?? "", /Mara/);
  assert.equal(eventMessage({ type: "stanceSet", actor: 3, stance: "work" }), null);
});
