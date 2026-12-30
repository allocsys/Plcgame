// People animation (visuals task): 4-dir walk choice, strike shaping,
// overhead bubble/ring separation, and the allocation-free pose fill.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BUBBLE_RX, RING_CENTRE_Y, RING_R, bubbleOffset, dirOf, flipOf, isFront,
  strikeK, walkPhase,
} from "../../src/render/people-anim.ts";
import { fillPose, poseOf } from "../../src/render/figure.ts";
import { newPose, workNumbers } from "../../src/render/action-poses.ts";

test("dirOf: the four iso directions from world facing", () => {
  assert.equal(dirOf(0), "se"); // +x: screen down-right, face visible
  assert.equal(dirOf(Math.PI / 2), "sw"); // +y: down-left
  assert.equal(dirOf(Math.PI), "nw"); // -x: up-left, back to viewer
  assert.equal(dirOf(-Math.PI / 2), "ne"); // -y: up-right
  assert.equal(dirOf(Math.PI / 4 - 0.1), "se"); // near straight at viewer
  assert.equal(dirOf(Math.PI / 4 + 0.1), "sw");
  assert.equal(dirOf(-3 * Math.PI / 4 - 0.1), "nw"); // near straight away
  assert.equal(dirOf(-3 * Math.PI / 4 + 0.1), "ne");
  for (const d of ["se", "sw"] as const) assert.ok(isFront(d), d);
  for (const d of ["ne", "nw"] as const) assert.ok(!isFront(d), d);
  assert.equal(flipOf("se"), 1);
  assert.equal(flipOf("ne"), 1);
  assert.equal(flipOf("sw"), -1);
  assert.equal(flipOf("nw"), -1);
  // Every facing lands in exactly one dir, front iff heading viewer-ward.
  for (let a = -Math.PI; a < Math.PI; a += 0.05) {
    const front = isFront(dirOf(a));
    assert.equal(front, Math.cos(a) + Math.sin(a) >= 0, `facing ${a}`);
  }
});

test("walk phase desyncs neighbours and tracks movement", () => {
  assert.notEqual(walkPhase(1, 100, 100), walkPhase(1, 160, 100));
  assert.equal(walkPhase(1, 100, 100), walkPhase(1, 100, 100));
  assert.ok(walkPhase(1, 200, 100) > walkPhase(1, 100, 100));
});

test("walk pose: bob, forward lean and counter-swinging hands", () => {
  let bob = 0;
  let leanMin = Infinity;
  for (let t = 0; t < 2; t += 0.02) {
    const n = poseOf("walk", t);
    bob = Math.max(bob, n.bob);
    leanMin = Math.min(leanMin, n.lean);
    // Hands counter-swing: one forward while the other is back.
    assert.ok((n.handL[1] + 4.9) * (n.handR[1] + 4.9) <= 0.001, `t=${t}`);
  }
  assert.ok(bob >= 2, `bob ${bob} too small to read`);
  assert.ok(leanMin > 0.3, `lean ${leanMin}: no forward lean into stride`);
});

test("strikeK: tool stays raised, then snaps down (not a wave)", () => {
  const hz = 5.2;
  let raised = 0;
  let struck = 0;
  const N = 2000;
  for (let i = 0; i < N; i++) {
    const k = strikeK((i / N) * (2 * Math.PI / hz), hz);
    assert.ok(k >= 0 && k <= 1);
    if (k < 0.25) raised++;
    if (k > 0.75) struck++;
  }
  // A sine wave would split these evenly; a strike lingers raised.
  assert.ok(raised > struck * 1.8, `raised ${raised} struck ${struck}`);
  assert.equal(strikeK(0.3, hz), strikeK(0.3 + 2 * Math.PI / hz, hz));
});

test("work stance: chopping plants wider than standing", () => {
  assert.ok(workNumbers("axe", 0.5).stance > poseOf("idle", 0.5).stance + 0.5);
  assert.ok(workNumbers("hammer", 0.5).stance > poseOf("idle", 0.5).stance);
  assert.ok(workNumbers("arrow", 0.5).stance > poseOf("idle", 0.5).stance);
});

test("thought bubble clears the progress ring when both are up", () => {
  const off = bubbleOffset(true);
  const dist = Math.hypot(off.x, off.y - RING_CENTRE_Y);
  assert.ok(dist > RING_R + BUBBLE_RX + 2,
    `bubble centre ${dist} from ring centre: still overlapping`);
  // Alone it stays close to the head, tail dots between.
  const alone = bubbleOffset(false);
  assert.ok(Math.abs(alone.x) < Math.abs(off.x));
  assert.ok(alone.y > off.y);
  // Shared constants: no per-frame offset allocation.
  assert.equal(bubbleOffset(true), bubbleOffset(true));
  assert.equal(bubbleOffset(false), bubbleOffset(false));
});

test("fillPose reuses the caller's record (no hot-path allocation)", () => {
  const scratch = newPose();
  const handL = scratch.handL;
  const a = fillPose("walk", 0.4, scratch);
  assert.equal(a, scratch);
  assert.equal(scratch.handL, handL);
  const swing = scratch.swing;
  fillPose("axe", 0.4, scratch);
  assert.equal(scratch.handL, handL);
  assert.notEqual(scratch.swing, swing); // work pose overwrote it
  assert.equal(scratch.swing, 0);
  // The allocating wrapper still returns independent records.
  const one = poseOf("walk", 0.4);
  const two = poseOf("walk", 0.4);
  assert.notEqual(one, two);
  assert.deepEqual(one, two);
});
