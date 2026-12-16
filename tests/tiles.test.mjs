import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url), Tiles = require("../engine/tiles.js"), Sv = require("../engine/survival.js");
const w = Sv.genWorld(1), g = Sv.newGame(w), rows = w.rows, all = [];
for (let j = 0; j < rows.length; j++) for (let i = 0; i < rows[0].length; i++) all.push({ i, j, c: Sv.tile(w, i, j) });
const find = c => all.find(t => t.c == c && !(t.i == g.x && t.j == g.y));

test("tapping yourself opens the craft panel", () => assert.deepEqual(Tiles.action(g, w, { i: g.x, j: g.y }), { kind: "craft" }));

test("tapping water walks to the nearest shore tile beside it and drinks", () => {
  const spots = all.filter(t => t.c == "W" && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => Sv.walkable(w, t.i + a, t.j + b)));
  assert.ok(spots.length);
  for (const t of spots.slice(0, 20)) {
    const a = Tiles.action(g, w, t);
    assert.equal(a.kind, "plan"); assert.equal(a.label, "drink");
    assert.equal(a.steps[0].act, "goto"); assert.equal(a.steps[1].act, "drink");
    assert.ok(Sv.walkable(w, a.steps[0].x, a.steps[0].y) && Math.abs(a.steps[0].x - t.i) + Math.abs(a.steps[0].y - t.j) == 1, "the shore tile touches the water");
  }
});

test("tapping a tree walks there and chops; open ground just walks; unreachable tiles do nothing", () => {
  const f = all.find(t => t.c == "F" && Sv.walkable(w, t.i, t.j) && !(t.i == g.x && t.j == g.y));
  const a = Tiles.action(g, w, f);
  assert.equal(a.kind, "plan"); assert.equal(a.label, "chop wood"); assert.deepEqual(a.steps, [{ act: "goto", x: f.i, y: f.j }, { act: "chop" }]);
  const s = all.find(t => !["F", "W"].includes(t.c) && Sv.walkable(w, t.i, t.j) && !(t.i == g.x && t.j == g.y));
  assert.deepEqual(Tiles.action(g, w, s), { kind: "go", cmd: { act: "goto", x: s.i, y: s.j } });
  const blocked = all.find(t => t.c != "W" && !Sv.walkable(w, t.i, t.j));
  if (blocked) assert.equal(Tiles.action(g, w, blocked), null);
});

test("describe names the terrain, animals, your own tile and the coordinates", () => {
  assert.match(Tiles.describe(g, w, { i: g.x, j: g.y }), /you are here\. Enter to make and use, \d+,\d+$/);
  const t = find("W") || find("G");
  assert.ok(Tiles.describe(g, w, t).startsWith(Sv.TERRAIN[t.c].name));
  const an = Sv.animals(w)[0];
  if (an) assert.ok(Tiles.describe(g, w, { i: an.x, j: an.y }).includes(", " + an.kind));
});
