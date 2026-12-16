import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const Iso = createRequire(import.meta.url)("../view/iso.js");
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

test("zoomFor follows the viewport width, never shows margins and never zooms past the cap", () => {
  const ww = 784, wh = 420;
  near(Iso.zoomFor(420, 600, ww, wh), 1, "420px wide is one-to-one");
  assert.ok(Iso.zoomFor(840, 900, ww, wh) > Iso.zoomFor(420, 900, ww, wh), "wider viewport zooms in");
  assert.equal(Iso.zoomFor(5000, 5000, ww, wh, { max: 2.2 }), 5000 / ww, "a huge viewport only fits the map");
  for (const [vw, vh] of [[200, 300], [390, 600], [900, 700], [3000, 2000]]) {
    const z = Iso.zoomFor(vw, vh, ww, wh), fit = Math.min(vw / ww, vh / wh);
    assert.ok(z >= fit - 1e-9, "never below fit " + vw);
    assert.ok(z <= Math.max(fit, 2.2) + 1e-9, "never above the cap " + vw);
  }
});

test("frame centres the focus, stops at the map edges and centres a small map", () => {
  const ww = 800, wh = 400, vw = 300, vh = 300, z = 1;
  const mid = Iso.frame(ww, wh, vw, vh, z, { x: 400, y: 200 });
  near(400 * z + mid.tx, vw / 2, "focus x at the centre"); near(200 * z + mid.ty, vh / 2, "focus y at the centre");
  const tl = Iso.frame(ww, wh, vw, vh, z, { x: 0, y: 0 }), br = Iso.frame(ww, wh, vw, vh, z, { x: ww, y: wh });
  near(tl.tx, 0); near(tl.ty, 0);
  near(br.tx, vw - ww); near(br.ty, vh - wh);
  const small = Iso.frame(100, 100, 300, 300, 1, { x: 5, y: 5 });
  near(small.tx, 100); near(small.ty, 100);
  const bad = Iso.frame(ww, wh, vw, vh, z, { x: NaN, y: undefined });
  near(ww / 2 + bad.tx, vw / 2, "a bad focus falls back to the middle");
});

test("toWorld inverts the camera, so a tap picks the tile that was drawn there", () => {
  const w = 24, h = 24, v = Iso.view(w, h, { lift: 34 });
  for (const [vw, vh, z] of [[390, 500, 1], [390, 500, 1.6], [900, 700, 2.2], [3000, 2000, 3.8]])
    for (const [pi, pj] of [[0, 0], [12, 12], [23, 23], [3, 20]])
      for (const [i, j] of [[0, 0], [5, 7], [12, 12], [23, 23]]) {
        const p = Iso.toScreen(v, pi + .5, pj + .5), fr = Iso.frame(v.width, v.height, vw, vh, z, p);
        const c = Iso.toScreen(v, i + .5, j + .5), sx = c.x * fr.zoom + fr.tx, sy = c.y * fr.zoom + fr.ty;
        const wp = Iso.toWorld(fr, sx, sy);
        near(wp.x, c.x, "x"); near(wp.y, c.y, "y");
        assert.deepEqual(Iso.pick(v, w, h, wp.x, wp.y), { i, j });
      }
});

test("step: arrows move the keyboard cursor one tile and stay on the map", () => {
  assert.deepEqual(Iso.step({ i: 2, j: 2 }, "ArrowUp", 5, 5), { i: 2, j: 1 });
  assert.deepEqual(Iso.step({ i: 0, j: 0 }, "ArrowLeft", 5, 5), { i: 0, j: 0 });
  assert.deepEqual(Iso.step({ i: 4, j: 4 }, "ArrowDown", 5, 5), { i: 4, j: 4 });
  assert.equal(Iso.step({ i: 1, j: 1 }, "a", 5, 5), null);
});
