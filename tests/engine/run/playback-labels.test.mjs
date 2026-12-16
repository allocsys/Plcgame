import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";

const world = S.genWorld(7);
const party = () => S.newGame(world, { name: "Hero", bg: "castaway" }, [{ name: "Mara", bg: "hunter" }, { name: "Ivo", bg: "fisher" }]);
const waits = n => S.sanitizePlan({ steps: Array.from({ length: n }, () => ({ act: "wait" })) }, world);

test("playback record: every tick says what each companion is doing", () => {
  const g = party();
  const res = S.runPlan(g, world, waits(6), () => 0.5);
  const spots = res.moves.flatMap(([, list]) => list);
  assert.ok(spots.some(([, , , act]) => act), "someone is seen at a task");
  for (const [, , , act, label, progress] of spots) {
    assert.equal(!!label, !!act);
    assert.ok(progress === null || (progress >= 0 && progress <= 1));
  }
});

test("playback record: party tasks do not repeat the same report back to back", () => {
  const g = party();
  const notes = S.runPlan(g, world, waits(24), () => 0.5).events.flatMap(e => e.notes || []);
  for (let i = 1; i < notes.length; i++) assert.notEqual(notes[i], notes[i - 1]);
});
