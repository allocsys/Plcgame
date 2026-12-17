// Render interpolation (S1-T6): midpoint, endpoints, alpha clamping,
// facing wrap and teleport snapping.
import assert from "node:assert/strict";
import { test } from "node:test";
import { clampAlpha, interpolateActor, lerpAngle } from "../../src/render/interpolate.ts";

test("interpolation midpoint is halfway between the last two sim states", () => {
  const prev = { x: 4, y: 6, facing: 0 };
  const curr = { x: 5, y: 7, facing: 0.4 };
  const mid = interpolateActor(prev, curr, 0.5);
  assert.equal(mid.x, 4.5);
  assert.equal(mid.y, 6.5);
  assert.ok(Math.abs(mid.facing - 0.2) < 1e-12);
  assert.equal(mid.moving, true);
});

test("alpha 0 draws the previous state and alpha 1 the current one", () => {
  const prev = { x: 1, y: 2, facing: 0 };
  const curr = { x: 1.1, y: 2, facing: 0 };
  assert.equal(interpolateActor(prev, curr, 0).x, 1);
  assert.equal(interpolateActor(prev, curr, 1).x, 1.1);
});

test("alpha is clamped and bad alpha falls back to the previous state", () => {
  const prev = { x: 0, y: 0, facing: 0 };
  const curr = { x: 1, y: 0, facing: 0 };
  assert.equal(interpolateActor(prev, curr, 5).x, 1);
  assert.equal(interpolateActor(prev, curr, -2).x, 0);
  assert.equal(interpolateActor(prev, curr, Number.NaN).x, 0);
  assert.equal(clampAlpha(0.25), 0.25);
});

test("a still actor is not moving, and a missing previous state snaps", () => {
  const at = { x: 3, y: 3, facing: 1 };
  assert.equal(interpolateActor(at, at, 0.5).moving, false);
  const snapped = interpolateActor(undefined, at, 0.5);
  assert.deepEqual(snapped, { x: 3, y: 3, facing: 1, moving: false });
});

test("a teleport snaps instead of streaking across the island", () => {
  const prev = { x: 2, y: 2, facing: 0 };
  const curr = { x: 20, y: 20, facing: 0 };
  const drawn = interpolateActor(prev, curr, 0.5);
  assert.equal(drawn.x, 20);
  assert.equal(drawn.y, 20);
  assert.equal(drawn.moving, false);
});

test("facing blends the short way round", () => {
  const a = Math.PI - 0.1;
  const b = -Math.PI + 0.1;
  const mid = lerpAngle(a, b, 0.5);
  assert.ok(Math.abs(Math.abs(mid) - Math.PI) < 1e-9, `midpoint at the wrap, got ${mid}`);
});
