// E-3 graphics/animation (plan.md s20): pure geometry/choice
// helpers behind the bold overlays, plus the night floor.
import assert from "node:assert/strict";
import test from "node:test";
import {
  INFO, ROOF_FADE_ALPHA, behindBuilding, lagOffset, noiseRings, thoughtFor,
} from "../../src/render/e3-fx.ts";
import { NIGHT_ALPHA, darkAlpha } from "../../src/render/darkness.ts";
import { poseOf } from "../../src/render/figure.ts";
import { makeActor } from "../../src/sim/state.ts";

test("reserved info colours are distinct", () => {
  assert.equal(new Set(Object.values(INFO)).size, Object.values(INFO).length);
});

test("noise rings expand and fade, louder reaches further", () => {
  assert.deepEqual(noiseRings(0, 1), []);
  const quiet = noiseRings(1, 0.9);
  const loud = noiseRings(4, 0.9);
  assert.equal(quiet.length, 2);
  assert.ok(Math.max(...loud.map((r) => r.r)) > Math.max(...quiet.map((r) => r.r)));
  for (const ring of loud) assert.ok(ring.alpha >= 0 && ring.alpha <= 0.55);
  const later = noiseRings(3, 1.4)[0]!;
  const earlier = noiseRings(3, 0.2)[0]!;
  assert.ok(later.r > earlier.r && later.alpha < earlier.alpha);
});

test("lagging shadow trails but never detaches", () => {
  const still = lagOffset({ x: 10, y: 10 }, { x: 10, y: 10 }, 1);
  assert.deepEqual(still, { x: 0, y: 0 });
  const far = lagOffset({ x: 0, y: 0 }, { x: -100, y: 0 }, 1);
  assert.ok(Math.hypot(far.x, far.y) <= 9.001 && far.x < 0);
});

test("thought bubble: work icon, sleep, pressing need, else none", () => {
  const a = makeActor(1, null, "companion", 0, 0, 1, "A");
  assert.equal(thoughtFor(a), null);
  a.action = { actionId: "chop", targetId: null, item: null, progressSteps: 0, totalSteps: 10, keepProgress: false };
  assert.deepEqual(thoughtFor(a), { actionId: "chop" });
  a.action = null;
  a.needs.hunger = 10;
  assert.deepEqual(thoughtFor(a), { actionId: "eat" });
  a.asleep = true;
  assert.deepEqual(thoughtFor(a), { zzz: true });
  a.dead = true;
  assert.equal(thoughtFor(a), null);
});

test("roof fade only for someone behind the building", () => {
  const a = makeActor(1, null, "companion", 5, 5, 1, "A");
  const screenOf = () => ({ x: 100, y: 90 });
  assert.equal(behindBuilding([a], 20, { x: 100, y: 100 }, 1, screenOf), true);
  assert.equal(behindBuilding([a], 9, { x: 100, y: 100 }, 1, screenOf), false);
  assert.ok(ROOF_FADE_ALPHA > 0.3 && ROOF_FADE_ALPHA < 0.6);
});

test("night brightness floor: dark but readable", () => {
  assert.ok(NIGHT_ALPHA >= 0.75 && NIGHT_ALPHA <= 0.88);
  assert.ok(darkAlpha(0) <= NIGHT_ALPHA + 0.001);
});

test("walk bob/lean read at phone size", () => {
  let bob = 0;
  let lean = 0;
  for (let t = 0; t < 2; t += 0.05) {
    const n = poseOf("walk", t);
    bob = Math.max(bob, n.bob);
    lean = Math.max(lean, Math.abs(n.lean));
  }
  assert.ok(bob >= 2 && lean >= 0.8);
});
