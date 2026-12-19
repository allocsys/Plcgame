// Camp goal ladder rules (FLOW-1): order, prerequisites, fallback cap.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CAMP_GOALS, FALLBACK_FULL, fallbackScore, nextGoal } from "../../src/rules/camp-goals.ts";
import { BUILDINGS } from "../../src/rules/buildings.ts";

const standing = (...kinds: string[]) => (kind: string): boolean => kinds.includes(kind);

test("goal ladder: every goal is a real building in the 40-52 band", () => {
  for (const goal of CAMP_GOALS) {
    assert.ok(BUILDINGS[goal.kind], goal.kind);
    assert.ok(goal.score >= 40 && goal.score <= 52, `${goal.kind} ${goal.score}`);
  }
});

test("goal ladder: roof first, then the firepit, then the rest in order", () => {
  assert.equal(nextGoal(standing())?.kind, "shelter");
  assert.equal(nextGoal(standing("shelter"))?.kind, "firepit");
  assert.equal(nextGoal(standing("shelter", "firepit"))?.kind, "rack");
});

test("goal ladder: a bench needs the roof, a rack needs the firepit", () => {
  // Nothing built: only the roof and the firepit have no prerequisite.
  assert.notEqual(nextGoal(standing())?.kind, "bench");
  assert.notEqual(nextGoal(standing("shelter"))?.kind, "rack");
  // A firepit but no roof: the roof still comes first.
  assert.equal(nextGoal(standing("firepit"))?.kind, "shelter");
});

test("goal ladder: all standing means no goal", () => {
  assert.equal(nextGoal(() => true), null);
});

test("fallbacks: full stock drops them to the floor, short stock keeps them", () => {
  assert.equal(fallbackScore(36, 5, 3, 2), 36);
  assert.equal(fallbackScore(36, 6, 3, 2), FALLBACK_FULL);
  assert.equal(fallbackScore(40, 0, 6, 0), 40, "an empty party counts as one head");
  assert.ok(FALLBACK_FULL < CAMP_GOALS.reduce((m, g) => Math.min(m, g.score), 99));
});
