// Camera and projection tests, ported from the old
// tests/view/iso/iso.test.mjs cases (S1-T6, plan.md 12.6), plus the
// tap-to-world round trip the new input relies on.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  TH, TW, along, arrowStep, capPixelRatio, center, clampCam, clampZoom, diamond, dist,
  frame, isTap, mid, order, panBy, pick, pinchCam, project, screenToTile, tileToScreen,
  toScreen, toWorld, unproject, view, wheelFactor, zoomAt, zoomFor,
} from "../../src/render/iso.ts";

const near = (a: number, b: number, m?: string): void => {
  assert.ok(Math.abs(a - b) < 1e-9, `${m ?? ""} ${a} vs ${b}`);
};

test("project puts the origin at 0,0 and steps i down-right, j down-left", () => {
  assert.deepEqual(project(0, 0), { x: 0, y: 0 });
  assert.deepEqual(project(1, 0), { x: TW / 2, y: TH / 2 });
  assert.deepEqual(project(0, 1), { x: -TW / 2, y: TH / 2 });
  assert.deepEqual(project(1, 1), { x: 0, y: TH });
});

test("unproject inverts project, floats included, for any tile size", () => {
  for (const [tw, th] of [[32, 16], [64, 32], [40, 20]] as [number, number][]) {
    for (const [i, j] of [[0, 0], [3, 5], [12.25, 7.75], [23, 23]] as [number, number][]) {
      const p = project(i, j, tw, th);
      const g = unproject(p.x, p.y, tw, th);
      near(g.i, i, "i");
      near(g.j, j, "j");
    }
  }
});

test("diamond has four corners around the tile centre", () => {
  const d = diamond(2, 3);
  const c = center(2, 3);
  assert.equal(d.length, 4);
  const [d0, d1, d2, d3] = d as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
  near((d0.x + d2.x) / 2, c.x);
  near((d0.y + d2.y) / 2, c.y);
  near((d1.x + d3.x) / 2, c.x);
  near((d1.y + d3.y) / 2, c.y);
  near(d1.x - d3.x, TW, "full width");
  near(d2.y - d0.y, TH, "full height");
});

test("view sizes the canvas so every corner of the grid lands inside it", () => {
  for (const [w, h] of [[24, 24], [30, 20], [1, 1]] as [number, number][]) {
    const v = view(w, h, { pad: 8, lift: 40, depth: 6 });
    for (const [i, j] of [[0, 0], [w, 0], [0, h], [w, h]] as [number, number][]) {
      const p = toScreen(v, i, j);
      assert.ok(p.x >= 8 && p.x <= v.width - 8, `x ${i},${j}`);
      assert.ok(p.y >= 8 + 40 && p.y <= v.height - 8 - 6, `y ${i},${j}`);
    }
  }
});

test("pick finds the tile under a tile centre and rejects points off the grid", () => {
  const w = 10;
  const h = 6;
  const v = view(w, h);
  for (const [i, j] of [[0, 0], [9, 0], [0, 5], [9, 5], [4, 3]] as [number, number][]) {
    const p = toScreen(v, i + 0.5, j + 0.5);
    assert.deepEqual(pick(v, w, h, p.x, p.y), { i, j });
  }
  assert.equal(pick(v, w, h, 0, 0), null);
  assert.equal(pick(v, w, h, v.width, v.height), null);
  const out = toScreen(v, w + 0.5, 2.5);
  assert.equal(pick(v, w, h, out.x, out.y), null);
});

test("order lists every tile once, back to front", () => {
  const w = 7;
  const h = 5;
  const o = order(w, h);
  assert.equal(o.length, w * h);
  assert.equal(new Set(o.map(([i, j]) => `${i},${j}`)).size, w * h);
  for (let k = 1; k < o.length; k++) {
    const a = o[k - 1] as [number, number];
    const b = o[k] as [number, number];
    assert.ok(a[0] + a[1] < b[0] + b[1] || (a[0] + a[1] === b[0] + b[1] && a[0] < b[0]), `order at ${k}`);
  }
  assert.deepEqual(o[0], [0, 0]);
  assert.deepEqual(o[o.length - 1], [w - 1, h - 1]);
});

test("along walks a trail: ends are exact, in between blends, out of range clamps", () => {
  const t: [number, number][] = [[0, 0], [2, 0], [2, 4]];
  assert.deepEqual(along(t, 0), { x: 0, y: 0 });
  assert.deepEqual(along(t, 0.5), { x: 1, y: 0 });
  assert.deepEqual(along(t, 1), { x: 2, y: 0 });
  assert.deepEqual(along(t, 1.5), { x: 2, y: 2 });
  assert.deepEqual(along(t, 2), { x: 2, y: 4 });
  assert.deepEqual(along(t, -3), { x: 0, y: 0 });
  assert.deepEqual(along(t, 99), { x: 2, y: 4 });
  assert.deepEqual(along(t, Number.NaN), { x: 0, y: 0 });
  assert.deepEqual(along([[3, 1]], 5), { x: 3, y: 1 });
  assert.equal(along([], 0), null);
});

test("zoomFor follows the viewport width, never shows margins and never zooms past the cap", () => {
  const ww = 784;
  const wh = 420;
  near(zoomFor(420, 600, ww, wh), 1, "420px wide is one-to-one");
  assert.ok(zoomFor(840, 900, ww, wh) > zoomFor(420, 900, ww, wh), "wider viewport zooms in");
  assert.equal(zoomFor(5000, 5000, ww, wh, { max: 2.2 }), 5000 / ww, "a huge viewport only fits the map");
  for (const [vw, vh] of [[200, 300], [390, 600], [900, 700], [3000, 2000]] as [number, number][]) {
    const z = zoomFor(vw, vh, ww, wh);
    const fit = Math.min(vw / ww, vh / wh);
    assert.ok(z >= fit - 1e-9, `never below fit ${vw}`);
    assert.ok(z <= Math.max(fit, 2.2) + 1e-9, `never above the cap ${vw}`);
  }
});

test("frame centres the focus, stops at the map edges and centres a small map", () => {
  const ww = 800;
  const wh = 400;
  const vw = 300;
  const vh = 300;
  const z = 1;
  const midFrame = frame(ww, wh, vw, vh, z, { x: 400, y: 200 });
  near(400 * z + midFrame.tx, vw / 2, "focus x at the centre");
  near(200 * z + midFrame.ty, vh / 2, "focus y at the centre");
  const tl = frame(ww, wh, vw, vh, z, { x: 0, y: 0 });
  const br = frame(ww, wh, vw, vh, z, { x: ww, y: wh });
  near(tl.tx, 0);
  near(tl.ty, 0);
  near(br.tx, vw - ww);
  near(br.ty, vh - wh);
  const small = frame(100, 100, 300, 300, 1, { x: 5, y: 5 });
  near(small.tx, 100);
  near(small.ty, 100);
  const bad = frame(ww, wh, vw, vh, z, { x: Number.NaN, y: Number.NaN });
  near(ww / 2 + bad.tx, vw / 2, "a bad focus falls back to the middle");
});

test("toWorld inverts the camera, so a tap picks the tile that was drawn there", () => {
  const w = 24;
  const h = 24;
  const v = view(w, h, { lift: 34 });
  for (const [vw, vh, z] of [[390, 500, 1], [390, 500, 1.6], [900, 700, 2.2], [3000, 2000, 3.8]] as [number, number, number][]) {
    for (const [pi, pj] of [[0, 0], [12, 12], [23, 23], [3, 20]] as [number, number][]) {
      for (const [i, j] of [[0, 0], [5, 7], [12, 12], [23, 23]] as [number, number][]) {
        const p = toScreen(v, pi + 0.5, pj + 0.5);
        const fr = frame(v.width, v.height, vw, vh, z, p);
        const c = toScreen(v, i + 0.5, j + 0.5);
        const wp = toWorld(fr, c.x * fr.zoom + fr.tx, c.y * fr.zoom + fr.ty);
        near(wp.x, c.x, "x");
        near(wp.y, c.y, "y");
        assert.deepEqual(pick(v, w, h, wp.x, wp.y), { i, j });
      }
    }
  }
});

test("tap-to-world round trip: screenToTile inverts tileToScreen under follow and manual cameras", () => {
  const v = view(24, 24, { lift: 34 });
  const follow = frame(v.width, v.height, 390, 844, zoomFor(390, 844, v.width, v.height), toScreen(v, 12.5, 12.5));
  const manual = panBy(zoomAt(follow, 100, 300, 1.8, follow.zoom, 0.4, v.width, v.height, 390, 844), -60, 40, v.width, v.height, 390, 844);
  for (const cam of [follow, manual]) {
    for (const [x, y] of [[0.5, 0.5], [12.25, 7.75], [23.5, 23.5], [3.1, 20.9]] as [number, number][]) {
      const screen = tileToScreen(cam, v, x, y);
      const back = screenToTile(cam, v, screen.x, screen.y);
      near(back.x, x, "tile x");
      near(back.y, y, "tile y");
    }
  }
});

test("arrowStep moves the keyboard cursor one tile and stays on the map", () => {
  assert.deepEqual(arrowStep({ i: 2, j: 2 }, "ArrowUp", 5, 5), { i: 2, j: 1 });
  assert.deepEqual(arrowStep({ i: 0, j: 0 }, "ArrowLeft", 5, 5), { i: 0, j: 0 });
  assert.deepEqual(arrowStep({ i: 4, j: 4 }, "ArrowDown", 5, 5), { i: 4, j: 4 });
  assert.equal(arrowStep({ i: 1, j: 1 }, "a", 5, 5), null);
});

test("clampZoom holds manual zoom to half-to-three times follow, and never past fit", () => {
  near(clampZoom(1, 2, 0.4), 1, "inside the range is untouched");
  near(clampZoom(0.1, 2, 0.4), 1, "half of follow is the floor when fit is lower");
  near(clampZoom(0.1, 2, 1.6), 1.6, "fit is the floor when it is higher, so no empty margins");
  near(clampZoom(99, 2, 0.4), 6, "three times follow is the ceiling");
  near(clampZoom(Number.NaN, 2, 0.4), 2, "a bad zoom falls back to follow");
  near(clampZoom(0.5, 1, 3), 1, "fit above follow still cannot zoom out past follow");
});

test("clampCam and panBy keep the camera centre inside the island plus a margin", () => {
  const ww = 800;
  const wh = 400;
  const vw = 300;
  const vh = 300;
  const centre = (c: { zoom: number; tx: number; ty: number }) => ({
    x: (vw / 2 - c.tx) / c.zoom,
    y: (vh / 2 - c.ty) / c.zoom,
  });
  const midCam = clampCam({ zoom: 1, tx: -250, ty: -50 }, ww, wh, vw, vh);
  near(centre(midCam).x, 400);
  near(centre(midCam).y, 200);
  for (const [dx, dy] of [[1e6, 0], [-1e6, 0], [0, 1e6], [0, -1e6], [1e6, 1e6]] as [number, number][]) {
    const c = panBy({ zoom: 2, tx: -650, ty: -250 }, dx, dy, ww, wh, vw, vh);
    const at = centre(c);
    assert.ok(at.x >= -48 && at.x <= ww + 48 && at.y >= -48 && at.y <= wh + 48, `centre held for ${dx},${dy}`);
    near(c.zoom, 2, "panning does not zoom");
  }
  const dragged = panBy({ zoom: 1, tx: -250, ty: -50 }, 30, -20, ww, wh, vw, vh);
  near(dragged.tx, -220, "the island follows the finger");
  near(dragged.ty, -70);
  const bad = clampCam({ zoom: Number.NaN, tx: Number.NaN, ty: Number.NaN }, ww, wh, vw, vh);
  assert.ok([bad.zoom, bad.tx, bad.ty].every(Number.isFinite), "a bad camera is made finite");
});

test("zoomAt keeps the world point under the pointer, until a clamp bites", () => {
  const ww = 800;
  const wh = 400;
  const vw = 300;
  const vh = 300;
  const start = frame(ww, wh, vw, vh, 1, { x: 400, y: 200 });
  for (const factor of [0.6, 1.5, 2.5]) {
    const before = toWorld(start, 90, 210);
    const z = zoomAt(start, 90, 210, factor, 1, 0.375, ww, wh, vw, vh);
    const after = toWorld(z, 90, 210);
    near(z.zoom, factor, `zoom ${factor}`);
    near(after.x, before.x, "x held");
    near(after.y, before.y, "y held");
  }
  near(zoomAt(start, 150, 150, 100, 1, 0.375, ww, wh, vw, vh).zoom, 3, "zoom stops at three times follow");
  near(zoomAt(start, 150, 150, 0.001, 1, 0.375, ww, wh, vw, vh).zoom, 0.5, "zoom stops at half of follow");
});

test("pinchCam zooms by the spread ratio and carries the midpoint", () => {
  const ww = 800;
  const wh = 400;
  const vw = 300;
  const vh = 300;
  const start = frame(ww, wh, vw, vh, 1, { x: 400, y: 200 });
  const a0 = { x: 100, y: 150 };
  const b0 = { x: 200, y: 150 };
  near(dist(a0, b0), 100);
  assert.deepEqual(mid(a0, b0), { x: 150, y: 150 });
  const spread = pinchCam(start, a0, b0, { x: 50, y: 150 }, { x: 250, y: 150 }, 1, 0.375, ww, wh, vw, vh);
  near(spread.zoom, 2);
  const held = toWorld(start, 150, 150);
  const now = toWorld(spread, 150, 150);
  near(now.x, held.x);
  near(now.y, held.y);
  const carried = pinchCam(start, a0, b0, { x: 80, y: 190 }, { x: 280, y: 190 }, 1, 0.375, ww, wh, vw, vh);
  near(carried.zoom, 2);
  const moved = toWorld(carried, 180, 190);
  near(moved.x, held.x);
  near(moved.y, held.y);
  near(pinchCam(start, a0, b0, { x: 149, y: 150 }, { x: 151, y: 150 }, 1, 0.375, ww, wh, vw, vh).zoom, 0.5);
  near(pinchCam(start, a0, b0, { x: -500, y: 150 }, { x: 800, y: 150 }, 1, 0.375, ww, wh, vw, vh).zoom, 3);
  assert.ok(Number.isFinite(pinchCam(start, a0, a0, a0, b0, 1, 0.375, ww, wh, vw, vh).zoom));
});

test("wheelFactor and isTap: notches, lines, trackpad pinch, and tap versus pan", () => {
  assert.ok(wheelFactor(-100) > 1, "wheel up zooms in");
  assert.ok(wheelFactor(100) < 1, "wheel down zooms out");
  near(wheelFactor(-100) * wheelFactor(100), 1, "equal notches cancel");
  near(wheelFactor(0), 1);
  near(wheelFactor(Number.NaN), 1);
  assert.ok(wheelFactor(-3, 1) > wheelFactor(-3, 0), "a line notch counts for more than a pixel");
  assert.ok(wheelFactor(-10, 0, true) > wheelFactor(-10, 0), "ctrl+wheel (trackpad pinch) is stronger per unit");
  assert.equal(isTap(0, 0, 120), true);
  assert.equal(isTap(5, 5, 499), true, "a few px of wobble is still a tap");
  assert.equal(isTap(8, 0, 120), false, "8px is a pan");
  assert.equal(isTap(30, 0, 120), false, "a drag is a pan");
  assert.equal(isTap(0, 0, 900), false, "a long press is not a tap");
});

test("capPixelRatio caps backing resolution at 2 and survives bad values", () => {
  assert.equal(capPixelRatio(1), 1);
  assert.equal(capPixelRatio(1.5), 1.5);
  assert.equal(capPixelRatio(2), 2);
  assert.equal(capPixelRatio(3), 2);
  assert.equal(capPixelRatio(0), 1);
  assert.equal(capPixelRatio(Number.NaN), 1);
});
