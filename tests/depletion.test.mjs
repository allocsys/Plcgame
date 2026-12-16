import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const S = require("../engine/survival.js");

const world = { rows: ["FFFFFFFF", "FFFFFFFF", "GGGGGGGG", "WWWWWWWW"], start: [1, 1], seed: 1 };
const game = () => S.newGame(world, {});
const drain = (s, act) => { for (let i = 0; i < S.STOCKS[act].cap; i++) S.take(s, act); };

test("a tile runs out and grows back", () => {
  const s = game();
  drain(s, "chop");
  assert.ok(S.spent(s, "chop", s.x, s.y));
  assert.equal(S.atKind(s, world, "forest", s.x, s.y), false);
  s.time += S.STOCKS.chop.back;
  assert.equal(S.spent(s, "chop", s.x, s.y), false);
});

test("working a spent tile costs no time and gives nothing", () => {
  const s = game();
  drain(s, "chop");
  const ev = S.doAct(s, world, "chop", () => 0.1);
  assert.equal(ev.ok, false);
  assert.equal(s.time, 0);
  assert.equal(s.inv.wood, 0);
});

test("only successes use the tile up", () => {
  const s = game();
  S.doAct(s, world, "chop", () => 0.99);
  assert.equal(S.usedAt(s, "chop", s.x, s.y), 0);
  S.doAct(s, world, "chop", () => 0.5);
  assert.ok(S.usedAt(s, "chop", s.x, s.y) > 0);
});

test("a plan walks on to a fresh tile", () => {
  const s = game();
  drain(s, "chop");
  S.runPlan(s, world, { route: [], steps: [{ act: "chop" }] }, () => 0.5);
  assert.notDeepEqual([s.x, s.y], [1, 1]);
  assert.ok(s.inv.wood > 0);
});

test("saves keep what was used and drop junk", () => {
  const s = game();
  S.take(s, "forage");
  assert.deepEqual(S.cleanState(JSON.parse(JSON.stringify(s)), world).used, s.used);
  assert.deepEqual(S.cleanState({ ...s, used: { "x:1,1": [1, 0], "chop:1,1": "no" } }, world).used, {});
  assert.deepEqual(S.cleanState({ ...s, used: undefined }, world).used, {});
});
