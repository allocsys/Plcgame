import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActionDef } from "../../src/rules/actions.ts";
import {
  ACTION_DEFS,
  actionDef,
  actionDurationSteps,
  paceFactor,
  skillLevelFromXp,
  strainFactor,
} from "../../src/rules/actions.ts";

function def(id: string): ActionDef {
  const found = actionDef(id);
  assert.ok(found, `no action def ${id}`);
  return found;
}

test("duration table: 12.5 starting values retuned in S3-T6 (12.3)", () => {
  // Quick 7s, short 20s, long 26s, hunt 12s (a short stalk, todo #4),
  // shelter 52s: work takes long enough that keeping alive fills 40-70%
  // of waking time in the balance harness (tools/balance-report.md).
  const expected: Record<string, number> = {
    drink: 7, eat: 7, stoke: 7, fill: 7,
    forage: 20, gather: 20, dig: 20, boil: 20, cook: 20,
    chop: 26, fish: 26, fire: 26,
    hunt: 12,
    shelter: 52,
    // No 12.5 row: make takes the long tier (old 3 ticks), pickup and
    // light the quick tier, treat the short tier (old 2 ticks).
    make: 26, pickup: 7, light: 7, treat: 20,
    // Traps/clothing/dog (S3-T3/T4): set old 3 ticks, check old 2.
    settrap: 26, checktrap: 20, wear: 7, feeddog: 7, dogstay: 7, dogfollow: 7,
    // Tools/buildings/sites (S6-T1): old ticks at the shelter tier.
    repair: 20, search: 26, hut: 72, expand: 45, insulate: 45,
    storage: 52, stash: 7, retrieve: 7, firepit: 36, hearth: 52,
    lookout: 72, climb: 20, garden: 45, bench: 45, kiln: 72, wellhouse: 96, mill: 84, rack: 36, chest: 36, cookpot: 36, wall: 20, gate: 36, well: 96, forge: 96,
    plant: 20, harvest: 20, inspect: 7,
    // Drying/curing, bed, raft, rescue (S6-T1 part B).
    bed: 36, dry: 20, collect: 7, salt: 26, cure: 20,
    raft: 72, enlarge: 72, launch: 52,
  };
  assert.deepEqual(Object.keys(ACTION_DEFS).sort(), Object.keys(expected).sort());
  for (const [id, seconds] of Object.entries(expected)) {
    assert.equal(def(id).seconds, seconds, id);
    // At base skill in fair conditions the action takes exactly that long.
    assert.equal(actionDurationSteps(def(id), 0), seconds * 20, id);
  }
});

test("old tick costs and skills are ported from the old action tables", () => {
  assert.equal(def("chop").oldTicks, 3);
  assert.equal(def("chop").skill, "building"); // old tables: chop draws on building
  assert.equal(def("gather").skill, "foraging");
  assert.equal(def("fire").skill, "firemaking");
  assert.equal(def("hunt").oldTicks, 4);
  assert.equal(def("shelter").oldTicks, 6);
  assert.equal(def("drink").skill, null);
  assert.equal(actionDef("teleport"), undefined);
  assert.equal(actionDef("constructor"), undefined);
});

test("keepProgress is per-action data: standing work keeps, fleeting work does not", () => {
  for (const id of ["forage", "gather", "dig", "boil", "cook", "chop", "shelter"]) {
    assert.equal(def(id).keepProgress, true, id);
  }
  for (const id of ["drink", "eat", "stoke", "fill", "fish", "fire", "hunt"]) {
    assert.equal(def(id).keepProgress, false, id);
  }
});

test("each skill level takes 5% off the time, floored at half (old ticksFor)", () => {
  const chop = def("chop");
  const base = chop.seconds * 20;
  assert.equal(actionDurationSteps(chop, 1), Math.round(base * 0.95));
  assert.equal(actionDurationSteps(chop, 4), Math.round(base * 0.8));
  // Level 10 would be exactly half; beyond that the floor holds.
  assert.equal(actionDurationSteps(chop, 10), base / 2);
  assert.equal(actionDurationSteps(chop, 20), base / 2);
  // No skill helps a drink.
  assert.equal(actionDurationSteps(def("drink"), 10), def("drink").seconds * 20);
});

test("skill levels come from xp at 10 * level^2, capped at 10 (old character.js)", () => {
  assert.equal(skillLevelFromXp(undefined), 0);
  assert.equal(skillLevelFromXp(0), 0);
  assert.equal(skillLevelFromXp(9), 0);
  assert.equal(skillLevelFromXp(10), 1);
  assert.equal(skillLevelFromXp(40), 2);
  assert.equal(skillLevelFromXp(1000), 10);
  assert.equal(skillLevelFromXp(99999), 10);
});

test("pace: strain, gloom and weather slow worky actions, bounded 0.7..2 (old pace)", () => {
  const chop = def("chop");
  assert.equal(paceFactor(chop, {}), 1);
  assert.equal(paceFactor(def("drink"), { injury: 3, gloom: 1 }), 1); // not worky
  // Freezing (warmth below LOW) strains by WEAK_COST, doubled in pace.
  assert.ok(Math.abs(strainFactor({ warmth: 10 }) - 0.05) < 1e-12);
  assert.ok(Math.abs(paceFactor(chop, { warmth: 10 }) - 1.1) < 1e-12);
  assert.equal(strainFactor({ warmth: 20 }), 0);
  // Injury 3: strain 0.3, pace 1.6.
  assert.ok(Math.abs(paceFactor(chop, { injury: 3 }) - 1.6) < 1e-12);
  // Weather work penalty applies unsheltered, not under cover.
  assert.ok(Math.abs(paceFactor(chop, { weatherWork: 0.1 }) - 1.2) < 1e-12);
  assert.equal(paceFactor(chop, { weatherWork: 0.1, sheltered: true }), 1);
  // Bounds hold however bad or good it gets.
  assert.equal(paceFactor(chop, { injury: 3, gloom: 1, weatherWork: 1 }), 2);
  assert.equal(paceFactor(chop, { workMod: 1 }), 0.7);
});

test("bad conditions stretch an action at most to double (old ticksFor cap)", () => {
  const chop = def("chop");
  const base = chop.seconds * 20;
  assert.equal(actionDurationSteps(chop, 0, { injury: 3, gloom: 1, weatherWork: 1 }), base * 2);
  // Skill and pace combine as (1 - 0.05 * level) * pace.
  assert.equal(actionDurationSteps(chop, 2, { injury: 3 }), Math.round(base * 0.9 * 1.6));
});

test("quick actions keep the old one-tick rule: only a heavy drag doubles them", () => {
  const stoke = def("stoke");
  const base = stoke.seconds * 20;
  assert.equal(actionDurationSteps(stoke, 0, { injury: 3 }), base); // not worky, pace 1
  // A worky quick action would double at factor >= 1.5; none exist yet, so
  // exercise the rule through a synthetic def.
  const workyQuick: ActionDef = { ...stoke, id: "synthetic", worky: true };
  assert.equal(actionDurationSteps(workyQuick, 0, { injury: 2 }), base); // pace 1.4
  assert.equal(actionDurationSteps(workyQuick, 0, { injury: 3 }), base * 2); // pace 1.6
});
