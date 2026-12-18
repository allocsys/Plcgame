import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTION_DEFS } from "../../src/rules/actions.ts";
import { ACTION_GLYPHS } from "../../src/render/action-glyphs.ts";
import type { GlyphKind } from "../../src/render/action-glyphs.ts";
import { drawProp, poseFor, workNumbers } from "../../src/render/action-poses.ts";
import { drawHero, poseOf } from "../../src/render/figure.ts";
import type { Ctx } from "../../src/render/paint.ts";

function recorder(): Ctx {
  return new Proxy({}, { get: () => (): void => undefined, set: () => true }) as unknown as Ctx;
}

const KINDS = [...new Set(Object.values(ACTION_GLYPHS))] as GlyphKind[];

test("poseFor: walking wins, then the action's pose, else idle", () => {
  assert.equal(poseFor(true, "chop"), "walk");
  assert.equal(poseFor(false, "chop"), "axe");
  assert.equal(poseFor(false, "drink"), "drop");
  assert.equal(poseFor(false, undefined), "idle");
  assert.equal(poseFor(false, "not-an-action"), "idle");
});

test("a hunt draws a bow only when a bow and arrow are held (todo #19)", () => {
  assert.equal(poseFor(false, "hunt", { bow: true, spear: true }), "arrow");
  assert.equal(poseFor(false, "hunt", { bow: false, spear: true }), "spear");
  assert.equal(poseFor(false, "hunt", { bow: false, spear: false }), "grab");
  assert.equal(poseFor(false, "hunt"), "grab", "nothing known means nothing held");
  assert.equal(poseFor(true, "hunt", { bow: true, spear: false }), "walk");
});

test("traps are laid crouched, not with a bow", () => {
  assert.equal(poseFor(false, "settrap", { bow: true, spear: false }), "leaf");
  assert.equal(poseFor(false, "checktrap"), "leaf");
});

test("the spear and bare-handed poses differ from idle and draw", () => {
  const idle = poseOf("idle", 0.5);
  const x = recorder();
  const q = (dx: number, dy: number) => ({ x: 50 + dx, y: 50 + dy });
  for (const kind of ["spear", "grab"] as const) {
    const n = workNumbers(kind, 0.5);
    assert.notEqual(n.handR.join(), idle.handR.join(), `${kind} looks like idle`);
    drawProp(x, q, 2, 0.5, kind, n.handL, n.handR);
    drawHero(x, { x: 50, y: 50 }, 2, 0.5, kind, 0.3);
  }
});

test("every action resolves to a work pose with finite numbers over time", () => {
  for (const id of Object.keys(ACTION_DEFS)) {
    const pose = poseFor(false, id);
    assert.notEqual(pose, "idle", `action ${id} falls back to idle`);
    for (const t of [0, 0.37, 1.1, 2.9]) {
      const n = poseOf(pose, t);
      for (const v of [n.bob, n.lean, n.swing, ...n.handL, ...n.handR]) {
        assert.ok(Number.isFinite(v), `${id} at ${t} has a non-finite number`);
      }
    }
  }
});

test("work poses differ from idle so the action reads on the figure", () => {
  const idle = poseOf("idle", 0.5);
  for (const kind of KINDS) {
    const n = workNumbers(kind, 0.5);
    const same = n.bob === idle.bob && n.lean === idle.lean &&
      n.handL.join() === idle.handL.join() && n.handR.join() === idle.handR.join();
    assert.equal(same, false, `${kind} looks like idle`);
  }
});

test("props and full figures draw for every pose without throwing", () => {
  const x = recorder();
  const q = (dx: number, dy: number) => ({ x: 50 + dx, y: 50 + dy });
  for (const kind of KINDS) {
    const n = workNumbers(kind, 1.2);
    drawProp(x, q, 2, 1.2, kind, n.handL, n.handR);
    drawHero(x, { x: 50, y: 50 }, 2, 1.2, kind, 0.3);
  }
  drawHero(x, { x: 50, y: 50 }, 2, 1.2, "walk", 0);
  drawHero(x, { x: 50, y: 50 }, 2, 1.2, "idle", 0);
});
