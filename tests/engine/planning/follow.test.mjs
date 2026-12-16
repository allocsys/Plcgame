import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";

const world = { rows: ["FFFFFFFFFFFF", "FFFFFFFFFFFF", "GGGGGGGGGGGG", "GGGGGGGGGGGG", "WWWWWWWWWWWW"], start: [2, 2], seed: 1 };
const party = () => {
  const g = S.newGame(world, { name: "Hero", bg: "castaway" }, [{ name: "Mara", bg: "fisher" }]);
  g.actors[1].stance = "follow";
  return g;
};
const best = (g, opts) => S.candidatesFor(g, g.actors[1], world, opts)[0];

test("follow: an idle follower lends a hand close to the hero", () => {
  const g = party();
  const job = best(g);
  assert.equal(job.reason, "lending a hand");
  assert.ok(Math.abs(job.x - g.x) + Math.abs(job.y - g.y) <= 3, "stays near");
});

test("follow: no odd jobs while the hero walks, and they close up to one tile", () => {
  const g = party();
  assert.equal(best(g, { heroMoving: true }).act, "wait");
  g.actors[1].x = g.x + 2;
  assert.match(best(g, { heroMoving: true }).reason, /^following/);
});

test("follow: beyond the help range they come back first", () => {
  const g = party();
  g.actors[1].x = g.x + 5;
  assert.match(best(g).reason, /^following/);
});

test("follow: with nothing short they just stay with the hero", () => {
  const g = party(), mara = g.actors[1];
  mara.inv.wood = 20; mara.inv.berries = 10; mara.water.clean = S.waterCap ? S.waterCap(mara) : 9;
  assert.equal(best(g).act, "wait");
});

test("follow: walking off drops the odd job", () => {
  const g = party(), mara = g.actors[1];
  S.tick(g, "work", S.seeded(3), world);
  assert.equal(mara.task?.reason, "lending a hand");
  S.tick(g, "move", S.seeded(4), world);
  assert.notEqual(mara.task?.reason, "lending a hand");
});
