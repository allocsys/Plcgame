import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";

const world = { rows: ["FFFFFFFFFFFF", "FFFFFFFFFFFF", "GGGGGGGGGGGG", "GGGGGGGGGGGG", "WWWWWWWWWWWW"], start: [2, 2], seed: 1 };
const fires = g => g.fires.filter(f => f.until > g.time && !f.signal);
const run = g => S.runPlan(g, world, S.sanitizePlan({ steps: [{ act: "fire" }] }, world), () => 0.1);

test("one fire: a camp fire a few tiles off is walked to, not doubled", () => {
  const g = S.newGame(world, { name: "Hero", bg: "castaway" });
  g.inv.wood = 10;
  g.fires = [{ x: g.x + 7, y: g.y, until: g.time + 40 }];
  run(g);
  assert.equal(fires(g).length, 1);
  assert.equal(g.inv.wood, 10);
});
