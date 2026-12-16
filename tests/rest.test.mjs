import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url), S = require("../engine/survival.js"), P = require("../engine/planner.js");
const world = S.genWorld(7), OK = () => 0.3;
const man = (o = {}) => Object.assign(S.newGame(world, { bg: "survivalist" }), { hunger: 90, thirst: 90, energy: 90 }, o);
const q = { acts: S.ACTS, WOOD: S.WOOD, FIRE_LOW: S.FIRE_LOW, isNight: S.isNight, weather: () => "clear" };
const at = (g, dx, left) => ({ x: g.x + dx, y: g.y, until: g.time + left });
const stocked = (o = {}) => { const g = man({ time: 17, ...o }); g.inv = { ...g.inv, wood: 3 }; return g; };

test("a low fire a short walk off is fed before labour, only when it matters", () => {
  const g = stocked(); g.fires = [at(g, 3, 5)];
  assert.ok(P.fireDue(g, "chop", "chop", q));
  assert.ok(!P.fireDue(g, "chop", "eat", q), "urgent work goes first");
  g.fires = [at(g, 3, 18)]; assert.ok(!P.fireDue(g, "chop", "chop", q), "burns well");
  g.fires = [at(g, 20, 5)]; assert.ok(!P.fireDue(g, "chop", "chop", q), "too far");
  g.fires = [at(g, 3, 5)]; g.inv.wood = 0; assert.ok(!P.fireDue(g, "chop", "chop", q), "no wood");
  const noon = stocked({ time: 3, warmth: 90 }); noon.fires = [at(noon, 3, 5)];
  assert.ok(!P.fireDue(noon, "chop", "chop", q), "warm midday");
});

test("the plan walks back and feeds it", () => {
  const g = stocked(), spot = [2, -2, 3, -3].find(d => S.walkable(world, g.x + d, g.y));
  g.fires = [at(g, spot, 7)]; g.shelters = [g.x + "," + g.y];
  const r = S.runPlan(g, world, S.sanitizePlan({ steps: [{ act: "chop" }] }, world), OK);
  assert.ok(r.events.some(e => /dying down/.test(e.msg)));
  assert.ok(g.inv.wood >= 2);
});

test("no wood about: leaves are gathered for a bed before sleeping", () => {
  const g = man(), bare = { ...world, rows: world.rows.map(row => row.replaceAll("F", "G")) };
  const pre = S.prerequisite(g, bare, { act: "sleep" }, 0);
  assert.equal(pre.act, "forage");
});
