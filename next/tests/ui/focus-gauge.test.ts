import assert from "node:assert/strict";
import { test } from "node:test";
import { focusCap } from "../../src/rules/focus.ts";
import { DIFFICULTIES } from "../../src/rules/difficulty.ts";
import { focusModel } from "../../src/ui/hud-mind.ts";
import { difficultyModel } from "../../src/ui/hud-menu.ts";

test("focus bar: hidden while the pool is full", () => {
  const model = focusModel(focusCap(1), 1);
  assert.equal(model.shown, false);
  assert.equal(model.share, 1);
});

test("focus bar: shows once any focus is spent, and tracks the share", () => {
  const cap = focusCap(3);
  const half = focusModel(cap / 2, 3);
  assert.equal(half.shown, true);
  assert.ok(Math.abs(half.share - 0.5) < 1e-9);
  assert.equal(focusModel(0, 3).share, 0);
  assert.equal(focusModel(0, 3).title, "focus spent");
});

test("focus bar: a pool over the cap or a junk value stays inside 0..1", () => {
  assert.equal(focusModel(999, 1).share, 1);
  assert.equal(focusModel(-5, 1).share, 0);
});

test("focus bar: the label shows no numbers", () => {
  for (const focus of [0, 5, 20, 39]) assert.ok(!/\d/.test(focusModel(focus, 1).title));
});

test("difficulty row: one option per level, the current one active", () => {
  for (const level of DIFFICULTIES) {
    const model = difficultyModel(level);
    assert.equal(model.options.length, DIFFICULTIES.length);
    assert.deepEqual(model.options.filter((o) => o.active).map((o) => o.level), [level]);
  }
  assert.equal(difficultyModel("normal").rate, 1);
  assert.ok(difficultyModel("gentle").rate < difficultyModel("harsh").rate);
});
