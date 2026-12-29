// Work compact rows: one line, 32px tools / 26px pill steppers
// with >=40px hit areas, truncate (no wrap) at phone width.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p: string): string =>
  readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const css = read("src/app/colony.css");
const ui = read("src/app/colony-tasks.ts");

test("work rows: one-line flex, title/detail truncate, no wrap", () => {
  assert.match(css, /\.colony-task \{[^}]*display: flex; align-items: center/);
  assert.match(css, /\.colony-task \{[^}]*min-height: 44px/);
  assert.match(css,
    /\.colony-task-title, \.colony-task-detail \{[^}]*white-space: nowrap; overflow: hidden; text-overflow: ellipsis/);
  assert.match(css, /\.colony-stock-label \{[^}]*text-overflow: ellipsis/);
  assert.match(css, /\.colony-roster \{[^}]*flex-wrap: nowrap/);
  assert.doesNotMatch(css, /\.colony-task-tools \{[^}]*grid-column/);
});

test("work rows: 32px tools, 26px pill, hit areas >= 40px", () => {
  assert.match(css, /\.colony-tool \{[^}]*width: 32px; height: 32px/);
  assert.match(css, /\.colony-tool::after[^}]*inset: -4px/);
  assert.match(css, /\.colony-pill-step \{[^}]*width: 26px; height: 26px/);
  assert.match(css, /\.colony-pill-step::after[^}]*inset: -7px -2px/);
  assert.match(css, /\.colony-gate \{[^}]*min-height: 40px/);
  // Compact inspector: 36px verb/roster pills, ::after hit >= 44px.
  for (const sel of ["colony-verb", "colony-pick"]) {
    assert.match(css, new RegExp(`\\.${sel} \\{[^}]*min-height: 36px`));
    assert.match(css, new RegExp(`\\.${sel}::after[^}]*inset: -4px`));
  }
});

test("work rows: pill target, glyph by title, controls kept", () => {
  assert.match(ui, /colony-stock-pill/);
  assert.match(ui, /colony-pill-target/);
  assert.match(ui, /title\.append\(el\("span", "colony-task-glyph"/);
  for (const keep of ["reorderColonyTask", "removeColonyTask",
    "setStockTarget", "addColonyTask", "rosterRows", "defenceView",
    "recruitView"]) {
    assert.match(ui, new RegExp(keep));
  }
});
