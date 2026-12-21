import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanEra, rollDormantYears, rollEraLength, rollLeapYears, startEra, yearLabel } from "../../src/rules/era.ts";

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
    { index: 2, generation: 0, length: 0, year: 1400 });
  const kept = { index: 1, generation: 2, length: 4, year: 1080 };
  assert.equal(cleanEra({ index: 0, year: -90 }).year, 500);
  assert.deepEqual(cleanEra(kept), kept);
});

test("a leap takes 2 to 6 years, and years read as BC or AD", () => {
  const seen = new Set<number>();
  for (let seed = 1; seed <= 80; seed++) seen.add(rollLeapYears(seed, 0, 1));
  assert.deepEqual([...seen].sort(), [2, 3, 4, 5, 6]);
  assert.equal(yearLabel(-100), "100 BC");
  assert.equal(yearLabel(104), "AD 104");
});

test("a dormant sleep adds 1 to 3 years", () => {
  const seen = new Set<number>();
  for (let seed = 1; seed <= 60; seed++) seen.add(rollDormantYears(seed, 1));
  assert.deepEqual([...seen].sort(), [1, 2, 3]);
});
