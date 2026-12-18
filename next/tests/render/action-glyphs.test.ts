import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTION_DEFS } from "../../src/rules/actions.ts";
import { ACTION_GLYPHS, drawActionGlyph, glyphOf } from "../../src/render/action-glyphs.ts";
import type { Ctx } from "../../src/render/paint.ts";

// A canvas that accepts every call and counts the paths it was asked for.
function recorder(): { ctx: Ctx; paths: () => number } {
  let n = 0;
  const ctx = new Proxy({}, {
    get: (_t, key) => (): void => { if (key === "beginPath") n++; },
    set: () => true,
  }) as unknown as Ctx;
  return { ctx, paths: () => n };
}

test("every timed action has a ring glyph, and the table has no stale ids", () => {
  for (const id of Object.keys(ACTION_DEFS)) {
    assert.ok(glyphOf(id), `action ${id} has no glyph`);
  }
  for (const id of Object.keys(ACTION_GLYPHS)) {
    assert.ok(Object.hasOwn(ACTION_DEFS, id), `glyph table has unknown action ${id}`);
  }
});

test("drawActionGlyph paints known actions and reports unknown ones", () => {
  const known = recorder();
  assert.equal(drawActionGlyph(known.ctx, 10, 10, 2, "chop"), true);
  assert.ok(known.paths() > 0);
  const unknown = recorder();
  assert.equal(drawActionGlyph(unknown.ctx, 10, 10, 2, "nope"), false);
  assert.equal(drawActionGlyph(unknown.ctx, 10, 10, 2, undefined), false);
  assert.equal(unknown.paths(), 0);
});

test("every glyph kind draws without throwing", () => {
  for (const id of Object.keys(ACTION_GLYPHS)) {
    const r = recorder();
    assert.equal(drawActionGlyph(r.ctx, 0, 0, 1.5, id), true, id);
  }
});
