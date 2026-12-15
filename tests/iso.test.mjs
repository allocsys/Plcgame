import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const Iso = createRequire(import.meta.url)("../iso.js");
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-9, (m || "") + " " + a + " vs " + b);

test("project puts the origin at 0,0 and steps i down-right, j down-left", () => {
  assert.deepEqual(Iso.project(0, 0), { x: 0, y: 0 });
  assert.deepEqual(Iso.project(1, 0), { x: Iso.TW / 2, y: Iso.TH / 2 });
  assert.deepEqual(Iso.project(0, 1), { x: -Iso.TW / 2, y: Iso.TH / 2 });
  assert.deepEqual(Iso.project(1, 1), { x: 0, y: Iso.TH });
});

test("unproject inverts project, floats included, for any tile size", () => {
  for (const [tw, th] of [[32, 16], [64, 32], [40, 20]])
    for (const [i, j] of [[0, 0], [3, 5], [12.25, 7.75], [23, 23]]) {
      const p = Iso.project(i, j, tw, th), g = Iso.unproject(p.x, p.y, tw, th);
      near(g.i, i, "i"); near(g.j, j, "j");
    }
});

test("diamond has four corners around the tile centre", () => {
  const d = Iso.diamond(2, 3), c = Iso.center(2, 3);
  assert.equal(d.length, 4);
  near((d[0].x + d[2].x) / 2, c.x); near((d[0].y + d[2].y) / 2, c.y);
  near((d[1].x + d[3].x) / 2, c.x); near((d[1].y + d[3].y) / 2, c.y);
  near(d[1].x - d[3].x, Iso.TW, "full width"); near(d[2].y - d[0].y, Iso.TH, "full height");
});

test("view sizes the canvas so every corner of the grid lands inside it", () => {
  for (const [w, h] of [[24, 24], [30, 20], [1, 1]]) {
    const v = Iso.view(w, h, { pad: 8, lift: 40, depth: 6 });
    for (const [i, j] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      const p = Iso.toScreen(v, i, j);
      assert.ok(p.x >= 8 && p.x <= v.width - 8, "x " + i + "," + j);
      assert.ok(p.y >= 8 + 40 && p.y <= v.height - 8 - 6, "y " + i + "," + j);
    }
  }
});

test("pick finds the tile under a tile centre and rejects points off the grid", () => {
  const w = 10, h = 6, v = Iso.view(w, h);
  for (const [i, j] of [[0, 0], [9, 0], [0, 5], [9, 5], [4, 3]]) {
    const p = Iso.toScreen(v, i + .5, j + .5);
    assert.deepEqual(Iso.pick(v, w, h, p.x, p.y), { i, j });
  }
  assert.equal(Iso.pick(v, w, h, 0, 0), null);
  assert.equal(Iso.pick(v, w, h, v.width, v.height), null);
  const out = Iso.toScreen(v, w + .5, 2.5);
  assert.equal(Iso.pick(v, w, h, out.x, out.y), null);
});

test("order lists every tile once, back to front", () => {
  const w = 7, h = 5, o = Iso.order(w, h);
  assert.equal(o.length, w * h);
  assert.equal(new Set(o.map(([i, j]) => i + "," + j)).size, w * h);
  for (let k = 1; k < o.length; k++) {
    const a = o[k - 1], b = o[k];
    assert.ok(a[0] + a[1] < b[0] + b[1] || (a[0] + a[1] == b[0] + b[1] && a[0] < b[0]), "order at " + k);
  }
  assert.deepEqual(o[0], [0, 0]);
  assert.deepEqual(o[o.length - 1], [w - 1, h - 1]);
});

test("along walks a trail: ends are exact, in between blends, out of range clamps", () => {
  const t = [[0, 0], [2, 0], [2, 4]];
  assert.deepEqual(Iso.along(t, 0), { x: 0, y: 0 });
  assert.deepEqual(Iso.along(t, 0.5), { x: 1, y: 0 });
  assert.deepEqual(Iso.along(t, 1), { x: 2, y: 0 });
  assert.deepEqual(Iso.along(t, 1.5), { x: 2, y: 2 });
  assert.deepEqual(Iso.along(t, 2), { x: 2, y: 4 });
  assert.deepEqual(Iso.along(t, -3), { x: 0, y: 0 });
  assert.deepEqual(Iso.along(t, 99), { x: 2, y: 4 });
  assert.deepEqual(Iso.along(t, NaN), { x: 0, y: 0 });
  assert.deepEqual(Iso.along([[3, 1]], 5), { x: 3, y: 1 });
  assert.equal(Iso.along([], 0), null);
});
