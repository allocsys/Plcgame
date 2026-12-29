// Work panel scroll: live repaint into the same body must not
// reset scrollTop. Anchor row keeps its viewport offset even
// when counts above it change; content still updates live.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  restoredScrollTop, scrollAnchor,
} from "../../src/ui/colony-tasks-model.ts";
import type { ScrollRow } from "../../src/ui/colony-tasks-model.ts";

const rows = (heights: number[]): ScrollRow[] => {
  let top = 0;
  return heights.map((height, i) => {
    const row = { key: `r${i}`, top, height };
    top += height;
    return row;
  });
};

test("scroll preserved middle: anchor row holds offset as counts grow", () => {
  const before = rows([40, 40, 40, 40, 40, 40]);
  const anchor = scrollAnchor(before, 95); // inside r2, delta 15
  assert.equal(anchor.key, "r2");
  // Live update: two rows added above, r2 detail taller.
  const after = rows([40, 40, 40, 40, 55, 40, 40, 40])
    .map((r, i) => ({ ...r, key: i < 2 ? `new${i}` : `r${i - 2}` }));
  const restored = restoredScrollTop(anchor, after, 10_000);
  const r2 = after.find((r) => r.key === "r2");
  assert.equal(restored - (r2?.top ?? 0), 15);
  assert.ok(restored > 95, "scroll moved with content, not reset");
});

test("scroll preserved bottom: clamps to new max, never 0", () => {
  const before = rows([40, 40, 40, 40]);
  const anchor = scrollAnchor(before, 150);
  const after = rows([40, 40, 40]); // a row removed below
  assert.equal(restoredScrollTop(anchor, after, 80), 80);
  assert.equal(restoredScrollTop(scrollAnchor(before, 0), after, 80), 0);
});

test("paintPanel: same body, replaceChildren, restore, still live", () => {
  const src = readFileSync(
    new URL("../../src/app/colony-tasks.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /panel\.replaceChildren/);
  assert.match(src, /panel\.append\(head, body\)/);
  assert.match(src, /body\.replaceChildren\(\.\.\.nodes\)/);
  assert.match(src, /scrollAnchor\(scrollRows\(\), body\.scrollTop\)/);
  assert.match(src, /body\.scrollTop = restoredScrollTop\(/);
  // No pause/gate on scrolling: update still paints while open.
  assert.match(src, /if \(open\) paintPanel\(state\);/);
  assert.doesNotMatch(src, /scroll.*pause|pause.*scroll/i);
});
