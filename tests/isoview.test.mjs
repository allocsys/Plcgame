import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Iso = require("../view/iso.js"), V = require("../view/isoview.js"), Survival = require("../engine/survival.js");

// A recording stand-in for a canvas 2D context.
function rec() {
  const log = [], pts = [];
  const x = { fills: [], log };
  for (const m of ["beginPath", "closePath", "stroke", "save", "restore", "ellipse"]) x[m] = () => log.push(m);
  x.rects = [];
  x.fillRect = () => { x.rects.push(x.globalCompositeOperation); log.push("rect") };
  x.moveTo = (a, b) => { pts.push([a, b]); log.push("m" + a + "," + b) };
  x.lineTo = (a, b) => { pts.push([a, b]); log.push("l" + a + "," + b) };
  x.fill = () => { x.fills.push(x.fillStyle); log.push("f" + x.fillStyle) };
  x.pts = pts;
  return x;
}
const paint = rows => { const v = Iso.view(rows[0].length, rows.length, { lift: 34 }), x = rec(); V.drawTerrain(x, v, rows); return { v, x } };

test("shade darkens and lightens hex colours and leaves other values alone", () => {
  assert.equal(V.shade("#808080", .5), "#404040");
  assert.equal(V.shade("#808080", 2), "#ffffff");
  assert.equal(V.shade("#000000", 3), "#000000");
  assert.equal(V.shade("rgba(0,0,0,.5)", .5), "rgba(0,0,0,.5)");
});

test("drawTerrain paints every tile and is deterministic", () => {
  const rows = ["WWGFF", "WSGFF", "GGGGR"], a = paint(rows).x, b = paint(rows).x;
  assert.ok(a.fills.length >= 15, "at least one fill per tile");
  assert.deepEqual(a.log, b.log);
});

test("forest adds trees, rocks and sand add side faces, water stays flat", () => {
  const n = k => paint([k.repeat(3), k.repeat(3)]).x.fills.length;
  assert.equal(n("W"), 6, "water: top only");
  assert.equal(n("G"), 18, "grass: two sides and a top");
  assert.equal(n("F"), 30, "forest: sides, top and two tree layers");
  assert.equal(n("R"), 18);
  assert.equal(n("S"), 18);
});

test("every drawn point stays inside the canvas for a generated world", () => {
  for (const seed of [1, 7, 42]) {
    const w = Survival.genWorld(seed), { v, x } = paint(w.rows);
    for (const [px, py] of x.pts) {
      assert.ok(px >= 0 && px <= v.width, "x " + px + " of " + v.width);
      assert.ok(py >= 0 && py <= v.height, "y " + py + " of " + v.height);
    }
  }
});

test("water, grass, sand and rock keep their own colours; unknown codes do not crash", () => {
  for (const k of ["W", "G", "S", "R"]) {
    const top = paint([k]).x.fills.at(-1), base = V.LOOK[k].top;
    assert.notEqual(top, "#000000", k);
    assert.ok(top.length == 7 && top[1] != undefined, k);
    assert.ok(Math.abs(parseInt(top.slice(1, 3), 16) - parseInt(base.slice(1, 3), 16)) < 30, k + " stays near its base colour");
  }
  assert.doesNotThrow(() => paint(["?G"]));
  assert.equal(paint(["?"]).x.fills.at(-1), "#000000");
});

const PLAYER = "#d9573f", TENT = "#cdb68a", FLAME = "#e8742a";
const sceneFills = (rows, o) => { const v = Iso.view(rows[0].length, rows.length, { lift: 34 }), x = rec(); V.drawScene(x, v, rows, o); return { v, x } };

test("drawScene without things paints just the terrain", () => {
  const rows = ["WWW", "WWW", "WWW"];
  assert.deepEqual(sceneFills(rows).x.log, paint(rows).x.log);
});

test("the player is painted after the tiles behind it and before the tiles in front", () => {
  const { x } = sceneFills(["WWW", "WWW", "WWW"], { player: { x: 1, y: 1 } });
  assert.equal(x.fills.length, 12, "9 tiles plus shadow, body and head");
  assert.equal(x.fills.indexOf(PLAYER), 6, "five tiles and the shadow come first");
  assert.ok(x.fills.slice(7).length == 5, "head, then the four tiles in front");
});

test("shelters and fires are drawn, and a tile with nothing on it is left alone", () => {
  const rows = ["GGG", "GGG", "GGG"], { x } = sceneFills(rows, { shelters: [[0, 0]], fires: [{ x: 2, y: 2 }] });
  assert.ok(x.fills.includes(TENT) && x.fills.includes(FLAME));
  assert.ok(!x.fills.includes(PLAYER));
  assert.equal(x.fills.length, 27 + 4 + 4, "27 for grass, 4 for the tent, 4 for the fire");
});

test("things outside the map or with bad coordinates are ignored", () => {
  const rows = ["GG", "GG"], bad = { player: { x: 9, y: 0 }, shelters: [[-1, 0], [0.5, 0]], fires: [{ x: 0, y: 7 }, { x: "a", y: 0 }] };
  assert.doesNotThrow(() => sceneFills(rows, bad));
  assert.deepEqual(sceneFills(rows, bad).x.log, paint(rows).x.log);
});

test("night tints only painted pixels and adds a glow around each fire", () => {
  const rows = ["GGG", "GGG"], day = sceneFills(rows, { fires: [{ x: 1, y: 0 }] }).x, night = sceneFills(rows, { fires: [{ x: 1, y: 0 }], night: true }).x;
  assert.deepEqual(day.rects, []);
  assert.deepEqual(night.rects, ["source-atop"]);
  assert.equal(night.fills.length, day.fills.length + 2, "two glow layers");
  assert.deepEqual(sceneFills(rows, { night: true }).x.fills, paint(rows).x.fills, "no fire, no glow");
});

test("scene points stay inside the canvas on a generated world", () => {
  const w = Survival.genWorld(5), g = Survival.newGame(w), { v, x } = sceneFills(w.rows, { player: { x: g.x, y: g.y }, shelters: [[g.x, g.y]], fires: [{ x: g.x, y: g.y }], night: true });
  for (const [px, py] of x.pts) { assert.ok(px >= 0 && px <= v.width, "x " + px); assert.ok(py >= 0 && py <= v.height, "y " + py) }
});

test("a player between tiles is drawn at the exact spot but ordered by the nearest tile", () => {
  const rows = ["WWW", "WWW", "WWW"], at = p => sceneFills(rows, { player: p }).x;
  const a = at({ x: 1, y: 1 }), b = at({ x: 1.4, y: 1 }), c = at({ x: 1.6, y: 1 });
  assert.equal(b.fills.indexOf(PLAYER), a.fills.indexOf(PLAYER), "1.4 still belongs to tile 1");
  assert.ok(c.fills.indexOf(PLAYER) > a.fills.indexOf(PLAYER), "1.6 belongs to tile 2, drawn later");
  assert.notDeepEqual(a.log, b.log, "the sprite moved");
  for (const p of [{ x: NaN, y: 1 }, { x: 1, y: Infinity }, { x: -0.7, y: 1 }, { x: 2.6, y: 1 }]) assert.deepEqual(at(p).log, paint(rows).x.log);
});

test("remains of an earlier castaway are drawn as a cairn, and bad positions are ignored", () => {
  const rows = ["GGG", "GGG", "GGG"], { x } = sceneFills(rows, { remains: [[1, 1]] });
  assert.ok(x.fills.includes("#d9c9a3") && x.fills.includes("#8a8f93"));
  assert.equal(sceneFills(rows, { remains: [[1, 1], [9, 9], [-1, 0]] }).x.fills.length, x.fills.length);
  assert.ok(!sceneFills(rows, {}).x.fills.includes("#d9c9a3"));
});
