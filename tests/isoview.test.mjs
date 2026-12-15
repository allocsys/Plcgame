import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Iso = require("../iso.js"), V = require("../isoview.js"), Survival = require("../survival.js");

// A recording stand-in for a canvas 2D context.
function rec() {
  const log = [], pts = [];
  const x = { fills: [], log };
  for (const m of ["beginPath", "closePath", "stroke"]) x[m] = () => log.push(m);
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
