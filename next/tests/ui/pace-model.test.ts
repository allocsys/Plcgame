import assert from "node:assert/strict";
import { test } from "node:test";
import { paceView } from "../../src/ui/pace-model.ts";

test("labels name the setting and show the live speed in auto", () => {
  assert.equal(paceView(1, 1).label, "x1");
  assert.equal(paceView(4, 4).label, "x4");
  assert.equal(paceView(4, 4).running, true);
  assert.equal(paceView(4, 1).running, false);
  assert.equal(paceView("auto", 1).label, "Auto");
  assert.equal(paceView("auto", 4).label, "Auto x4");
  assert.match(paceView(8, 1).hint, /calm/);
});
