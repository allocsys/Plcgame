import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url), Sv = require("../survival.js"), Cd = require("../conditions.js");
const world = { rows: Array(5).fill("FFGGGGGGGGSW"), start: [3, 2], seed: 1 };
const game = over => Object.assign(Sv.newGame(world), over);
const after = (s, n, keep) => { for (let i = 0; i < n; i++) { Object.assign(s, keep); Sv.tick(s, "work", () => 0.99); } return s; };

test("short-term effects come with the shortage and leave with it", () => {
  const fresh = game(), worn = game({ energy: 5 });
  assert.ok(Sv.chance(worn, "chop", world) < Sv.chance(fresh, "chop", world));
  worn.energy = 90;
  assert.deepEqual(Cd.labels(worn), []);
});

test("going without for days builds a debt that eating once does not clear", () => {
  const s = after(game(), 48, { hunger: 10, thirst: 80, energy: 80, warmth: 80 });
  assert.ok(s.debt.food >= 65);
  assert.ok(s.hp <= s.max - 5, "a wasted body holds less health");
  s.hunger = 90;
  assert.deepEqual(Cd.labels(s), ["malnourished"]);
  after(s, 200, { hunger: 90, thirst: 80, energy: 80, warmth: 80 });
  assert.equal(s.debt.food, 0);
  assert.deepEqual(Cd.labels(s), []);
});

test("sleeping pays off sleep debt", () => {
  const s = game({ debt: { sleep: 50, food: 0, water: 0 } });
  for (let i = 0; i < 8; i++) Sv.tick(s, "sleep", () => 0.99);
  assert.ok(s.debt.sleep < 30);
});

test("a clouded mind does not plan ahead; old saves start clear", () => {
  const s = game({ debt: { sleep: 80, food: 0, water: 0 } }), r = Sv.runPlan(s, world, Sv.sanitizePlan({ steps: [{ act: "goto", to: "water" }, { act: "shelter" }, { act: "fire" }] }, world), () => 0.3);
  assert.ok(r.events.some(e => e.msg === "Your head is too foggy to think ahead."));
  assert.deepEqual(Sv.cleanState({}, world).debt, Cd.emptyDebt());
});

test("the report names each stage, its debt and what it does", () => {
  const s = game({ energy: 5, debt: { sleep: 70, food: 0, water: 0 } }), r = Object.fromEntries(Cd.report(s).map(x => [x.key, x]));
  assert.equal(r.sleep.now, "dead on your feet");
  assert.equal(r.sleep.long, "badly sleep-deprived");
  assert.equal(r.sleep.debt, 70);
  assert.match(r.sleep.nowWhy, /more accidents/);
  assert.match(r.sleep.longWhy, /learns slower/);
  assert.equal(r.food.now, null);
  assert.equal(r.water.debt, 0);
});
