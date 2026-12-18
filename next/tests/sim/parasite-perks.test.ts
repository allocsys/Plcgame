// Perks by level (P7b-2, plan.md 8a): every multiplier is exactly 1 at
// level 1, steps are small and monotone, nothing goes under the cost
// floor, memory is bounded and survives a save.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CLASH_FIT } from "../../src/rules/mind.ts";
import {
  COST_FLOOR, LEVEL_CAP, MEMORY_BASE, MEMORY_MAX, cleanParasite, memoryKey, nudgeCostFactor,
  perksAt, remember, remembers, startParasite,
} from "../../src/rules/parasite.ts";
import { hashState } from "../../src/sim/hash.ts";
import { gainSuspicion } from "../../src/sim/parasite.ts";
import { createState } from "../../src/sim/state.ts";

const CLEAR_FIT = 0.9; // well above CLASH_FIT

test("level 1 has no perks: the multipliers are exactly 1", () => {
  const perks = perksAt(1);
  assert.equal(perks.toll, 1);
  assert.equal(perks.quiet, 1);
  assert.equal(perks.reach, 1);
  assert.equal(perks.leapBonus, 0);
  assert.equal(nudgeCostFactor(startParasite(), CLEAR_FIT, null), 1);
});

test("perks grow monotonically with level and junk levels are clamped", () => {
  for (let level = 2; level <= LEVEL_CAP; level++) {
    const lo = perksAt(level - 1);
    const hi = perksAt(level);
    assert.ok(hi.toll < lo.toll);
    assert.ok(hi.quiet < lo.quiet);
    assert.ok(hi.reach < lo.reach);
    assert.ok(hi.memory < lo.memory);
    assert.ok(hi.leapRange > lo.leapRange);
    assert.ok(hi.leapBonus > lo.leapBonus);
  }
  assert.deepEqual(perksAt(0), perksAt(1));
  assert.deepEqual(perksAt(-3), perksAt(1));
  assert.deepEqual(perksAt(LEVEL_CAP + 40), perksAt(LEVEL_CAP));
  assert.deepEqual(perksAt(2.9), perksAt(2));
});

test("reach only helps against his nature; memory only for ideas given before", () => {
  const voice = startParasite();
  voice.level = LEVEL_CAP;
  const plain = nudgeCostFactor(voice, CLEAR_FIT, null);
  const clash = nudgeCostFactor(voice, CLASH_FIT - 0.01, null);
  assert.ok(clash < plain);
  assert.equal(plain, perksAt(LEVEL_CAP).toll);

  const key = memoryKey("make", "axe");
  assert.equal(nudgeCostFactor(voice, CLEAR_FIT, key), plain);
  remember(voice, key);
  assert.ok(nudgeCostFactor(voice, CLEAR_FIT, key) < plain);
  assert.equal(nudgeCostFactor(voice, CLEAR_FIT, memoryKey("make", "spear")), plain);
});

test("no mix of perks goes under the cost floor", () => {
  const voice = startParasite();
  voice.level = LEVEL_CAP;
  const key = memoryKey("use", "bandage");
  remember(voice, key);
  const best = nudgeCostFactor(voice, 0, key);
  assert.ok(best >= COST_FLOOR);
  assert.ok(best < 1);
});

test("memory keys: ideas only, no duplicates, oldest forgotten past the cap", () => {
  assert.equal(memoryKey("make", null), null);
  assert.equal(memoryKey("make", undefined), null);
  assert.equal(memoryKey("make", ""), null);
  assert.equal(memoryKey("make", "axe"), "make:axe");

  const voice = startParasite();
  remember(voice, null);
  assert.equal(voice.memory.length, 0);
  remember(voice, "make:axe");
  remember(voice, "make:axe");
  assert.deepEqual(voice.memory, ["make:axe"]);
  assert.equal(remembers(voice, null), false);

  for (let n = 0; n < MEMORY_MAX + 5; n++) remember(voice, `make:thing${n}`);
  assert.equal(voice.memory.length, MEMORY_MAX);
  assert.equal(remembers(voice, "make:axe"), false);
  assert.equal(remembers(voice, `make:thing${MEMORY_MAX + 4}`), true);
  assert.ok(MEMORY_BASE < 1);
});

test("cleanParasite keeps good memory and drops junk, dupes and overflow", () => {
  const cleaned = cleanParasite({ memory: ["make:axe", "make:axe", 7, "", "x".repeat(80), "use:rope"] });
  assert.deepEqual(cleaned.memory, ["make:axe", "use:rope"]);
  assert.deepEqual(cleanParasite({ memory: "make:axe" }).memory, []);
  const many = Array.from({ length: MEMORY_MAX + 10 }, (_, n) => `make:t${n}`);
  const capped = cleanParasite({ memory: many }).memory;
  assert.equal(capped.length, MEMORY_MAX);
  assert.equal(capped[capped.length - 1], `make:t${MEMORY_MAX + 9}`);
});

test("the quieter perk scales suspicion gained, and only gains", () => {
  const low = createState(11);
  const high = createState(11);
  high.parasite.level = LEVEL_CAP;
  const lowMind = low.actors[0]?.mind;
  const highMind = high.actors[0]?.mind;
  assert.ok(lowMind && highMind);
  lowMind.suspicion = 0;
  highMind.suspicion = 0;
  gainSuspicion(low, lowMind, 10);
  gainSuspicion(high, highMind, 10);
  assert.equal(lowMind.suspicion, 10);
  assert.ok(highMind.suspicion > 0 && highMind.suspicion < lowMind.suspicion);
  const held = highMind.suspicion;
  gainSuspicion(high, highMind, 0);
  gainSuspicion(high, highMind, -5);
  assert.equal(highMind.suspicion, held);
});

test("memory is part of the determinism hash", () => {
  const a = createState(3);
  const b = createState(3);
  assert.equal(hashState(a), hashState(b));
  remember(a.parasite, "make:axe");
  assert.notEqual(hashState(a), hashState(b));
});
