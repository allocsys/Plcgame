import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanEra, rollEraLength, startEra } from "../../src/rules/era.ts";

test("an era lasts 3 or 4 generations, fixed by seed and era, and both happen", () => {
  const seen = new Set<number>();
  for (let seed = 1; seed <= 40; seed++) {
    const length = rollEraLength(seed, 0);
    assert.equal(rollEraLength(seed, 0), length);
    seen.add(length);
  }
  assert.deepEqual([...seen].sort(), [3, 4]);
});

test("old and junk saves start in era 0; a saved era is kept", () => {
  assert.deepEqual(cleanEra(undefined), startEra());
  assert.deepEqual(cleanEra([1]), startEra());
  assert.deepEqual(cleanEra({ index: 99, generation: -2, length: 7, year: "x" }),
    { index: 4, generation: 0, length: 0, year: 1400 });
  const kept = { index: 1, generation: 2, length: 4, year: 180 };
  assert.deepEqual(cleanEra(kept), kept);
});
