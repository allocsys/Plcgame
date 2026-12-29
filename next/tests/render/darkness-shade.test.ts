// Night shade partition (adaptive perf gate): uniform strips plus
// merged hole rects must cover the screen exactly once -- a gap
// would leave unshaded ground, an overlap would double-darken.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeRects, uniformStrips, type Rect } from "../../src/render/darkness.ts";

const area = (rs: Rect[]) => rs.reduce((a, r) => a + r.w * r.h, 0);
const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test("strips and holes partition the screen exactly", () => {
  const holes = mergeRects([
    { x: 100, y: 300, w: 120, h: 60 }, // hero hole
    { x: 180, y: 330, w: 190, h: 95 }, // overlapping fire hole
    { x: 0, y: 0, w: 80, h: 40 }, // clipped at the corner
  ]);
  const strips = uniformStrips(holes, 390, 844);
  assert.equal(area(holes) + area(strips), 390 * 844);
  for (const s of strips) for (const h of holes) assert.ok(!overlaps(s, h), "strip over hole");
  for (let i = 0; i < holes.length; i++)
    for (let j = i + 1; j < holes.length; j++) assert.ok(!overlaps(holes[i]!, holes[j]!));
});

test("no lights: one uniform strip, no mask blit", () => {
  assert.deepEqual(uniformStrips([], 390, 844), [{ x: 0, y: 0, w: 390, h: 844 }]);
});
