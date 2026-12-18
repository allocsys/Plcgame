// The voice's focus pool (P7d-1, plan.md 8c): cap by level, hourly
// regen (double while the host sleeps), spending, save backfill, hash.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FOCUS_CAP_BASE, FOCUS_MAX, FOCUS_REGEN_HOUR, FOCUS_SLEEP_MULT, canSpendFocus,
  cleanFocus, focusCap, hasFocus, regenFocus, spendFocus,
} from "../../src/rules/focus.ts";
import { LEVEL_CAP, cleanParasite, startParasite } from "../../src/rules/parasite.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { hashState } from "../../src/sim/hash.ts";
import { updateFocus } from "../../src/sim/parasite.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

test("cap starts at the base, rises with level, never passes the max", () => {
  assert.equal(focusCap(1), FOCUS_CAP_BASE);
  for (let level = 2; level <= LEVEL_CAP; level++) {
    assert.ok(focusCap(level) > focusCap(level - 1), `level ${level} holds more`);
  }
  assert.ok(focusCap(LEVEL_CAP) <= FOCUS_MAX);
  assert.equal(focusCap(99), Math.min(FOCUS_MAX, focusCap(99)));
  assert.equal(focusCap(0), FOCUS_CAP_BASE);
  assert.equal(focusCap(Number.NaN), FOCUS_CAP_BASE);
});

test("regen gives a steady amount, doubled asleep, and stops at the cap", () => {
  assert.equal(regenFocus(0, 1, false), FOCUS_REGEN_HOUR);
  assert.equal(regenFocus(0, 1, true), FOCUS_REGEN_HOUR * FOCUS_SLEEP_MULT);
  assert.equal(regenFocus(FOCUS_CAP_BASE - 1, 1, false), FOCUS_CAP_BASE);
  assert.equal(regenFocus(FOCUS_CAP_BASE, 1, true), FOCUS_CAP_BASE);
  // Above the cap (the level dropped): left alone, not pushed or cut.
  assert.equal(regenFocus(FOCUS_CAP_BASE + 10, 1, false), FOCUS_CAP_BASE + 10);
});

test("spending takes focus, and refuses (taking nothing) when short or insane", () => {
  const pool = { focus: 10 };
  assert.ok(canSpendFocus(10, 10));
  assert.equal(spendFocus(pool, 4), true);
  assert.equal(pool.focus, 6);
  assert.equal(spendFocus(pool, 7), false);
  assert.equal(pool.focus, 6);
  assert.equal(spendFocus(pool, -3), false);
  assert.equal(spendFocus(pool, Number.NaN), false);
  assert.equal(pool.focus, 6);
  assert.equal(spendFocus(pool, 6), true);
  assert.equal(pool.focus, 0);
  assert.equal(hasFocus(pool.focus), false);
  assert.equal(hasFocus(1), true);
});

test("a new voice starts with a full pool; saves backfill and repair it", () => {
  assert.equal(startParasite().focus, focusCap(1));
  assert.equal(cleanFocus(undefined, 1), focusCap(1));
  assert.equal(cleanFocus("lots", 1), focusCap(1));
  assert.equal(cleanFocus(Number.NaN, 1), focusCap(1));
  assert.equal(cleanFocus(-5, 1), 0);
  assert.equal(cleanFocus(1000, 1), focusCap(1));
  assert.equal(cleanFocus(12, 1), 12);
  assert.equal(cleanParasite({ xp: 0, focus: 7 }).focus, 7);
  assert.equal(cleanParasite({ xp: 0 }).focus, focusCap(1));
});

test("the host's world gives focus back once a game hour, twice as fast asleep", () => {
  const state = createState(11);
  const host = state.actors[0];
  assert.ok(host);
  state.parasite.focus = 0;
  host.asleep = false;
  state.step = STEPS_PER_OLD_TICK - 1;
  updateFocus(state);
  assert.equal(state.parasite.focus, 0, "not on the hour");
  state.step = STEPS_PER_OLD_TICK;
  updateFocus(state);
  assert.equal(state.parasite.focus, FOCUS_REGEN_HOUR);
  host.asleep = true;
  state.step = STEPS_PER_OLD_TICK * 2;
  updateFocus(state);
  assert.equal(state.parasite.focus, FOCUS_REGEN_HOUR * 3);
  state.step = 0;
  state.parasite.focus = 0;
  updateFocus(state);
  assert.equal(state.parasite.focus, 0, "step 0 is not an hour");
});

test("no regen while the host is dead or the voice is adrift", () => {
  const state = createState(12);
  const host = state.actors[0];
  assert.ok(host);
  state.parasite.focus = 0;
  state.step = STEPS_PER_OLD_TICK;
  state.parasite.adrift = { sinceStep: 0 };
  updateFocus(state);
  assert.equal(state.parasite.focus, 0);
  state.parasite.adrift = null;
  host.dead = true;
  updateFocus(state);
  assert.equal(state.parasite.focus, 0);
});

test("step refills the pool over a day and never passes the cap", () => {
  const state = createState(13);
  state.parasite.focus = 0;
  for (let n = 0; n < STEPS_PER_OLD_TICK * 3 + 1; n++) step(state, []);
  assert.ok(state.parasite.focus >= FOCUS_REGEN_HOUR * 3, "three hours passed");
  assert.ok(state.parasite.focus <= focusCap(state.parasite.level));
});

test("focus is in the hash, survives a save, and replays identically", () => {
  const a = createState(77);
  const b = createState(77);
  assert.equal(hashState(a), hashState(b));
  a.parasite.focus -= 10;
  assert.notEqual(hashState(a), hashState(b));
  for (let n = 0; n < STEPS_PER_OLD_TICK * 2; n++) step(a, []);
  const loaded = parseSave(serializeSave(a));
  assert.ok(loaded.ok);
  assert.equal(loaded.state.parasite.focus, a.parasite.focus);
  assert.equal(hashState(loaded.state), hashState(a));
  for (let n = 0; n < STEPS_PER_OLD_TICK * 2; n++) {
    step(a, []);
    step(loaded.state, []);
  }
  assert.equal(hashState(loaded.state), hashState(a));
});
