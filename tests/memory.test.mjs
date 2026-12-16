import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const M = createRequire(import.meta.url)("../engine/memory.js");

test("memory: merge sets the bible once, upserts NPCs, dedups and caps", () => {
  const m = M.emptyMem();
  M.mergeMemory(m, { bible: "first", npcs: [{ name: "Mira", note: "wants key" }], facts: ["f1"] });
  M.mergeMemory(m, { bible: "second", npcs: [{ name: "mira", note: "has key" }], facts: ["f1", "f2"], summary: "sum" });
  assert.equal(m.bible, "first");
  assert.deepEqual(m.npcs, [{ name: "mira", note: "has key" }]);
  assert.deepEqual(m.facts, ["f1", "f2"]);
  assert.equal(m.summary, "sum");
  for (let i = 0; i < 20; i++) M.mergeMemory(m, { npcs: [{ name: "N" + i, note: "" }], facts: ["x" + i] });
  assert.equal(m.npcs.length, M.MAX_NPC);
  assert.equal(m.facts.length, M.MAX_FACT);
  assert.equal(m.facts.at(-1), "x19");
});

test("memory: cleanMemory repairs bad saves, memoryText renders", () => {
  assert.deepEqual(M.cleanMemory(undefined), M.emptyMem());
  assert.deepEqual(M.cleanMemory({ npcs: "no", facts: [1], bible: 3 }), M.emptyMem());
  const t = M.memoryText({ bible: "B", npcs: [{ name: "Mira", note: "k" }], facts: ["f"], summary: "S" });
  assert.match(t, /STORY BIBLE: B\nNPCS: Mira \(k\)\nFACTS: f\nEARLIER EVENTS: S/);
  assert.equal(M.memoryText(M.emptyMem()), "");
});

test("memory: merge copes with a missing update and keeps newest entries when over the caps", () => {
  const m = M.emptyMem();
  assert.deepEqual(M.mergeMemory(m, undefined), M.emptyMem());
  assert.deepEqual(M.mergeMemory(m, null), M.emptyMem());
  M.mergeMemory(m, { facts: Array.from({ length: M.MAX_FACT + 5 }, (_, i) => "f" + i) });
  assert.equal(m.facts.length, M.MAX_FACT);
  assert.equal(m.facts[0], "f5");
});
