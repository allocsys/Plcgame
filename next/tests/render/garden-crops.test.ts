// The garden plot shows what is sown (plan.md 16, rung 5): berries or grain.
import assert from "node:assert/strict";
import { test } from "node:test";
import { drawCrop } from "../../src/render/garden-crops.ts";
import { actionsFor } from "../../src/rules/entities.ts";

// A context that records the colours it paints with.
function recorder(): { ctx: unknown; colours: Set<string> } {
  const colours = new Set<string>();
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get: (t, k) => (k in t ? t[k as string] : () => undefined),
    set: (t, k, v) => {
      if ((k === "fillStyle" || k === "strokeStyle") && typeof v === "string") colours.add(v);
      t[k as string] = v;
      return true;
    },
  });
  return { ctx, colours };
}
function paint(look: { planted?: boolean; ripe?: boolean; grain?: boolean }): Set<string> {
  const { ctx, colours } = recorder();
  drawCrop(ctx as never, { x: 50, y: 50 }, 1, look);
  return colours;
}

test("garden crops: nothing is drawn on a bare plot", () => {
  assert.equal(paint({}).size, 0);
});

test("garden crops: ripe berries are red, ripe grain is golden and has no berries", () => {
  const berries = paint({ planted: true, ripe: true });
  const grain = paint({ planted: true, ripe: true, grain: true });
  assert.ok(berries.has("#c94a5a"));
  assert.ok(!grain.has("#c94a5a"));
  assert.ok(grain.has("#e0b94c"));
  assert.ok(!berries.has("#e0b94c"));
});

test("garden crops: growing grain differs from ripe grain", () => {
  assert.ok(paint({ planted: true, grain: true }).has("#86b858"));
  assert.ok(!paint({ planted: true, grain: true }).has("#e0b94c"));
});

test("garden labels: the bare plot offers a crop-neutral plant action", () => {
  const bare = actionsFor("garden", {});
  assert.equal(bare[0]?.action, "plant");
  assert.equal(bare[0]?.label, "Plant the garden");
});
