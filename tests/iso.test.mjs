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

test("clampZoom holds manual zoom to half-to-three times follow, and never past fit", () => {
  near(Iso.clampZoom(1, 2, .4), 1, "inside the range is untouched");
  near(Iso.clampZoom(.1, 2, .4), 1, "half of follow is the floor when fit is lower");
  near(Iso.clampZoom(.1, 2, 1.6), 1.6, "fit is the floor when it is higher, so no empty margins");
  near(Iso.clampZoom(99, 2, .4), 6, "three times follow is the ceiling");
  near(Iso.clampZoom(NaN, 2, .4), 2, "a bad zoom falls back to follow");
  near(Iso.clampZoom(.5, 1, 3), 1, "fit above follow still cannot zoom out past follow");
});

test("clampCam and panBy keep the camera centre inside the island plus a margin", () => {
  const ww = 800, wh = 400, vw = 300, vh = 300, centre = c => ({ x: (vw / 2 - c.tx) / c.zoom, y: (vh / 2 - c.ty) / c.zoom });
  const mid = Iso.clampCam({ zoom: 1, tx: -250, ty: -50 }, ww, wh, vw, vh);
  near(centre(mid).x, 400); near(centre(mid).y, 200);
  for (const [dx, dy] of [[1e6, 0], [-1e6, 0], [0, 1e6], [0, -1e6], [1e6, 1e6]]) {
    const c = Iso.panBy({ zoom: 2, tx: -650, ty: -250 }, dx, dy, ww, wh, vw, vh), at = centre(c);
    assert.ok(at.x >= -48 && at.x <= ww + 48 && at.y >= -48 && at.y <= wh + 48, "centre held for " + dx + "," + dy);
    near(c.zoom, 2, "panning does not zoom");
  }
  const dragged = Iso.panBy({ zoom: 1, tx: -250, ty: -50 }, 30, -20, ww, wh, vw, vh);
  near(dragged.tx, -220, "the island follows the finger"); near(dragged.ty, -70);
  const bad = Iso.clampCam({ zoom: NaN, tx: NaN, ty: undefined }, ww, wh, vw, vh);
  assert.ok([bad.zoom, bad.tx, bad.ty].every(Number.isFinite), "a bad camera is made finite");
});

test("zoomAt keeps the world point under the pointer, until a clamp bites", () => {
  const ww = 800, wh = 400, vw = 300, vh = 300;
  const start = Iso.frame(ww, wh, vw, vh, 1, { x: 400, y: 200 });
  for (const factor of [.6, 1.5, 2.5]) {
    const before = Iso.toWorld(start, 90, 210), z = Iso.zoomAt(start, 90, 210, factor, 1, .375, ww, wh, vw, vh), after = Iso.toWorld(z, 90, 210);
    near(z.zoom, factor, "zoom " + factor); near(after.x, before.x, "x held"); near(after.y, before.y, "y held");
  }
  const maxed = Iso.zoomAt(start, 150, 150, 100, 1, .375, ww, wh, vw, vh);
  near(maxed.zoom, 3, "zoom stops at three times follow");
  const mined = Iso.zoomAt(start, 150, 150, .001, 1, .375, ww, wh, vw, vh);
  near(mined.zoom, .5, "zoom stops at half of follow");
  // Screen <-> world round-trips under a manual camera, so taps still pick the drawn tile.
  const v = Iso.view(24, 24, { lift: 34 });
  for (const cam of [maxed, mined, Iso.panBy(maxed, -400, 260, v.width, v.height, vw, vh)])
    for (const [i, j] of [[0, 0], [12, 12], [23, 23]]) {
      const c = Iso.toScreen(v, i + .5, j + .5), wp = Iso.toWorld(cam, c.x * cam.zoom + cam.tx, c.y * cam.zoom + cam.ty);
      near(wp.x, c.x); near(wp.y, c.y);
      assert.deepEqual(Iso.pick(v, 24, 24, wp.x, wp.y), { i, j });
    }
});

test("pinchCam zooms by the spread ratio and carries the midpoint", () => {
  const ww = 800, wh = 400, vw = 300, vh = 300;
  const start = Iso.frame(ww, wh, vw, vh, 1, { x: 400, y: 200 });
  const a0 = { x: 100, y: 150 }, b0 = { x: 200, y: 150 };
  near(Iso.dist(a0, b0), 100); assert.deepEqual(Iso.mid(a0, b0), { x: 150, y: 150 });
  // Fingers spread to twice the distance around the same midpoint: zoom doubles, midpoint world point held.
  const spread = Iso.pinchCam(start, a0, b0, { x: 50, y: 150 }, { x: 250, y: 150 }, 1, .375, ww, wh, vw, vh);
  near(spread.zoom, 2);
  const held = Iso.toWorld(start, 150, 150), now = Iso.toWorld(spread, 150, 150);
  near(now.x, held.x); near(now.y, held.y);
  // Same spread, midpoint moved: the held world point moves with it (two-finger pan).
  const carried = Iso.pinchCam(start, a0, b0, { x: 80, y: 190 }, { x: 280, y: 190 }, 1, .375, ww, wh, vw, vh);
  near(carried.zoom, 2);
  const moved = Iso.toWorld(carried, 180, 190);
  near(moved.x, held.x); near(moved.y, held.y);
  // Pinching shut past the floor and open past the ceiling both clamp; a zero start distance is safe.
  near(Iso.pinchCam(start, a0, b0, { x: 149, y: 150 }, { x: 151, y: 150 }, 1, .375, ww, wh, vw, vh).zoom, .5);
  near(Iso.pinchCam(start, a0, b0, { x: -500, y: 150 }, { x: 800, y: 150 }, 1, .375, ww, wh, vw, vh).zoom, 3);
  assert.ok(Number.isFinite(Iso.pinchCam(start, a0, a0, a0, b0, 1, .375, ww, wh, vw, vh).zoom));
});

test("wheelFactor and isTap: notches, lines, trackpad pinch, and tap versus pan", () => {
  assert.ok(Iso.wheelFactor(-100) > 1, "wheel up zooms in");
  assert.ok(Iso.wheelFactor(100) < 1, "wheel down zooms out");
  near(Iso.wheelFactor(-100) * Iso.wheelFactor(100), 1, "equal notches cancel");
  near(Iso.wheelFactor(0), 1); near(Iso.wheelFactor(NaN), 1);
  assert.ok(Iso.wheelFactor(-3, 1) > Iso.wheelFactor(-3, 0), "a line notch counts for more than a pixel");
  assert.ok(Iso.wheelFactor(-10, 0, true) > Iso.wheelFactor(-10, 0), "ctrl+wheel (trackpad pinch) is stronger per unit");
  assert.equal(Iso.isTap(0, 0, 120), true);
  assert.equal(Iso.isTap(5, 5, 499), true, "a few px of wobble is still a tap");
  assert.equal(Iso.isTap(8, 0, 120), false, "8px is a pan");
  assert.equal(Iso.isTap(30, 0, 120), false, "a drag is a pan");
  assert.equal(Iso.isTap(0, 0, 900), false, "a long press is not a tap");
});
