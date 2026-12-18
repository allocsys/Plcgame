import assert from "node:assert/strict";
import { test } from "node:test";
import { actionsFor } from "../../src/rules/entities.ts";

test("tapping a bird hunts it; the nest forage is the long-press entry", () => {
  const rows = actionsFor("animal", { species: "bird" });
  assert.equal(rows[0]?.action, "hunt");
  assert.deepEqual(rows.map((r) => r.action), ["hunt", "forage"]);
});

test("crabs are still foraged on a tap", () => {
  assert.equal(actionsFor("animal", { species: "crab" })[0]?.action, "forage");
});
