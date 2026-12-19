// The Purger (P7g-2, plan.md 8c): a keen companion who sees the tells
// hunts the carriers. Rules, the rise, heat, tests, the warning and the
// purge. The four answers are in purger-answers.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { clearInfection } from "../../src/rules/infection.ts";
import { XP_AT } from "../../src/rules/parasite.ts";
import {
  AFTER_PURGE_HEAT, EXPOSE_HEAT, EXPOSE_SUSPICION, HEAT_FADE, HEAT_MAX, PURGE_BOND, PURGE_HEAT, PURGE_MOOD,
  PURGE_XP_SHARE, TEST_HEAT, WATCH_HEAT, ZEAL_MIN, cleanPurger, eligible, forgetChance, heatGain, hunterInfectChance,
  isPurgerAction, scareChance, softenChance, spawnChance, startPurger, testFail, zeal,
} from "../../src/rules/purger.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { updatePurger } from "../../src/sim/purger.ts";
import { hourAt, hunting, keen, levelTo, makeCarrier, notes, party } from "./purger-helpers.ts";
import type { Events } from "./purger-helpers.ts";

test("rules: zeal wants sharp eyes and a distrustful nature", () => {
  assert.equal(zeal(3, []), 0);
  assert.ok(zeal(5, []) >= ZEAL_MIN, "intuition 5 alone is enough");
  assert.equal(eligible(zeal(3, ["wary"])), false, "wary alone is not");
  assert.equal(eligible(zeal(4, ["wary"])), true);
  assert.ok(zeal(5, ["wary", "stubborn"]) > zeal(5, ["wary"]));
  assert.ok(zeal(4, ["reckless"]) < zeal(4, []));
  for (const z of [zeal(99, ["wary", "stubborn", "fairMinded"]), zeal(-9, ["reckless"]), zeal(Number.NaN, [])]) {
    assert.ok(z >= 0 && z <= 1, `${z}`);
  }
});

test("rules: odds and heat stay in bounds and move the right way", () => {
  assert.ok(spawnChance(0.8, 2) > spawnChance(0.8, 1));
  assert.ok(spawnChance(0.8, 1) > spawnChance(0.4, 1));
  assert.equal(spawnChance(1, 99), 0.4, "capped");
  assert.equal(spawnChance(Number.NaN, 1), 0);
  assert.ok(heatGain(2, 0.5) > heatGain(1, 0.5));
  assert.ok(heatGain(1, 0.9) > heatGain(1, 0.1));
  assert.equal(heatGain(0, 1), 0);
  assert.ok(testFail(true, 3, 3) > testFail(false, 3, 3), "a full carrier gives himself away more");
  assert.ok(testFail(true, 1, 3) > testFail(true, 5, 3), "a strong will helps");
  assert.ok(testFail(true, 3, 5) > testFail(true, 3, 1), "a keen hunter hurts");
  assert.ok(softenChance(5, 80, 0.4) > softenChance(2, 20, 0.9));
  assert.ok(scareChance(1, 0.4) > scareChance(5, 0.4));
  assert.ok(forgetChance(6, 1) > forgetChance(2, 5));
  assert.ok(hunterInfectChance(0.5) < 0.5, "a hunter takes the thread less readily");
  for (const c of [softenChance(1, 0, 1), softenChance(10, 100, 0), scareChance(1, 0), scareChance(5, 1), forgetChance(1, 5), forgetChance(10, 1), hunterInfectChance(2), hunterInfectChance(0), softenChance(Number.NaN, Number.NaN, Number.NaN)]) {
    assert.ok(c >= 0.05 && c <= 0.9, `${c}`);
  }
  assert.equal(isPurgerAction("soften"), true);
  assert.equal(isPurgerAction("dance"), false);
  assert.equal(isPurgerAction(null), false);
});

test("rules: no hunter by default, old saves start without one, junk drops", () => {
  const start = startPurger();
  assert.equal(start.hunter, null);
  assert.equal(start.heat, 0);
  assert.deepEqual(cleanPurger(undefined), start);
  assert.deepEqual(cleanPurger("purger"), start);
  assert.deepEqual(cleanPurger([]), start);
  const idle = cleanPurger({ hunter: null, heat: 80, known: true, marked: 2, told: true, restUntil: 500, purged: 3, calm: [4, 4, "x", -1, 6] });
  assert.equal(idle.heat, 0, "a hunt that is not running is wiped");
  assert.equal(idle.known, false);
  assert.equal(idle.marked, null);
  assert.equal(idle.restUntil, 500);
  assert.equal(idle.purged, 3);
  assert.deepEqual(idle.calm, [4, 6]);
  const messy = cleanPurger({ hunter: 5.9, heat: 900, known: "yes", lastTest: "x", marked: -1, told: true, silencedUntil: Number.NaN, restUntil: -4, purged: -2 });
  assert.equal(messy.hunter, 5);
  assert.equal(messy.heat, HEAT_MAX);
  assert.equal(messy.known, false);
  assert.equal(messy.lastTest, null);
  assert.equal(messy.marked, null);
  assert.equal(messy.told, false, "told needs a marked man");
  assert.equal(messy.silencedUntil, null);
  assert.equal(messy.restUntil, 0);
  assert.equal(messy.purged, 0);
});

test("no carriers, no hunter, and the rng is never touched", () => {
  const { state, crew } = party(31);
  keen(crew[0]);
  const rng = state.rng;
  for (let h = 1; h <= 60; h++) {
    hourAt(state, h);
    updatePurger(state, []);
  }
  assert.equal(state.parasite.purger.hunter, null);
  assert.equal(state.rng, rng);
});

test("a keen man rises when there is something to see", () => {
  const { state, crew } = party(32);
  keen(crew[0]);
  makeCarrier(crew[1]);
  const events: Events = [];
  for (let h = 1; h <= 400 && state.parasite.purger.hunter === null; h++) {
    hourAt(state, h);
    updatePurger(state, events);
  }
  const purger = state.parasite.purger;
  assert.equal(purger.hunter, crew[0].id);
  assert.equal(purger.heat, 0);
  assert.equal(purger.known, false, "he rises unseen");
  assert.equal(events.length, 0, "no word of it");
});

test("nobody rises who is infected, calmed, dull, or while the camp rests", () => {
  const both = party(33);
  keen(both.crew[0]);
  keen(both.crew[1]);
  makeCarrier(both.crew[0]);
  makeCarrier(both.crew[1]);
  const dull = party(34);
  makeCarrier(dull.crew[1]);
  const calm = party(35);
  keen(calm.crew[0]);
  makeCarrier(calm.crew[1]);
  calm.state.parasite.purger.calm = [calm.crew[0].id];
  const resting = party(36);
  keen(resting.crew[0]);
  makeCarrier(resting.crew[1]);
  resting.state.parasite.purger.restUntil = 500 * STEPS_PER_OLD_TICK;
  for (const { state } of [both, dull, calm, resting]) {
    for (let h = 1; h <= 200; h++) {
      hourAt(state, h);
      updatePurger(state, []);
    }
    assert.equal(state.parasite.purger.hunter, null);
  }
  for (let h = 501; h <= 900 && resting.state.parasite.purger.hunter === null; h++) {
    hourAt(resting.state, h);
    updatePurger(resting.state, []);
  }
  assert.equal(resting.state.parasite.purger.hunter, resting.crew[0].id, "once the camp has rested");
});

test("heat rises with what he sees: a seed shows half as much, and the player notices at the watch line", () => {
  const { state, crew } = hunting(37);
  crew[1].mind.infection.stage = "seeded";
  state.parasite.purger.known = false;
  hourAt(state, 1);
  const events: Events = [];
  updatePurger(state, events);
  assert.equal(state.parasite.purger.heat, heatGain(0.5, zeal(5, ["wary"])));
  assert.equal(state.parasite.purger.known, false);
  state.parasite.purger.heat = WATCH_HEAT;
  hourAt(state, 2);
  updatePurger(state, events);
  assert.equal(state.parasite.purger.known, true);
  assert.ok(notes(events).some((t) => /watching the others/.test(t)));
});

test("with nothing left to see his heat fades and he lets it go", () => {
  const { state, crew } = hunting(38);
  clearInfection(crew[1].mind.infection);
  const purger = state.parasite.purger;
  purger.heat = HEAT_FADE + 1;
  hourAt(state, 1);
  updatePurger(state, []);
  assert.equal(purger.hunter, crew[0].id);
  assert.equal(purger.heat, 1);
  hourAt(state, 2);
  updatePurger(state, []);
  assert.equal(purger.hunter, null, "he gave up");
  assert.ok(purger.restUntil > state.step, "and nobody rises for a while");
  assert.equal(purger.known, false);
});

test("a hunter who dies, leaves or takes the thread ends the hunt", () => {
  const dead = hunting(39);
  dead.crew[0].dead = true;
  hourAt(dead.state, 1);
  updatePurger(dead.state, []);
  assert.equal(dead.state.parasite.purger.hunter, null);
  const gone = hunting(40);
  gone.crew[0].fate = "deserted";
  hourAt(gone.state, 1);
  updatePurger(gone.state, []);
  assert.equal(gone.state.parasite.purger.hunter, null);
  const caught = hunting(41);
  makeCarrier(caught.crew[0]);
  hourAt(caught.state, 1);
  updatePurger(caught.state, []);
  assert.equal(caught.state.parasite.purger.hunter, null);
});

test("no hunting while the voice has no host", () => {
  const { state, host } = hunting(42);
  state.parasite.purger.heat = 20;
  host.dead = true;
  hourAt(state, 1);
  updatePurger(state, []);
  assert.equal(state.parasite.purger.heat, 20);
  host.dead = false;
  state.parasite.adrift = { sinceStep: 0 };
  updatePurger(state, []);
  assert.equal(state.parasite.purger.heat, 20);
});

test("a test either clears the carrier or marks him, and tests are spaced out", () => {
  let marked = 0;
  let passed = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const { state, crew } = hunting(seed);
    crew[1].stats.will = 1;
    const purger = state.parasite.purger;
    purger.heat = TEST_HEAT;
    hourAt(state, 1);
    const events: Events = [];
    updatePurger(state, events);
    assert.equal(purger.lastTest, state.step, `seed ${seed}`);
    if (purger.marked === crew[1].id) {
      marked += 1;
      assert.ok(purger.heat > TEST_HEAT, "a failed test sharpens his eye");
    } else {
      passed += 1;
      assert.equal(purger.marked, null);
      assert.ok(purger.heat < TEST_HEAT + heatGain(1, 0.8), "a passed one eases him");
    }
    assert.ok(notes(events).length >= 1);
    hourAt(state, 2);
    updatePurger(state, []);
    assert.equal(purger.lastTest, STEPS_PER_OLD_TICK, "not again so soon");
  }
  assert.ok(marked > 0 && passed > 0, `marked ${marked}, passed ${passed}`);
});

test("a marked man is reported to the host, once", () => {
  const { state, host, crew } = hunting(43);
  const purger = state.parasite.purger;
  purger.marked = crew[1].id;
  purger.heat = EXPOSE_HEAT;
  hourAt(state, 1);
  purger.lastTest = state.step; // no test this hour
  const sus = host.mind.suspicion;
  const events: Events = [];
  updatePurger(state, events);
  assert.equal(purger.told, true);
  assert.ok(host.mind.suspicion > sus);
  assert.ok(host.mind.suspicion <= sus + EXPOSE_SUSPICION);
  assert.ok(notes(events).some((t) => /takes the host aside/.test(t)));
  const after = host.mind.suspicion;
  hourAt(state, 2);
  purger.lastTest = state.step;
  updatePurger(state, []);
  assert.ok(host.mind.suspicion <= after, "he is not told twice");
});

test("a purge tears the thread out, costs xp but never a level, and bruises the man", () => {
  const { state, crew } = hunting(44);
  levelTo(state, 4);
  state.parasite.xp += 60;
  const xp = state.parasite.xp;
  const purger = state.parasite.purger;
  purger.marked = crew[1].id;
  purger.told = true;
  purger.heat = PURGE_HEAT;
  hourAt(state, 1);
  purger.lastTest = state.step;
  const mood = crew[1].mood;
  const bond = crew[1].rel.bond;
  const events: Events = [];
  updatePurger(state, events);
  assert.equal(crew[1].mind.infection.stage, "none");
  assert.equal(state.parasite.xp, xp - xp * PURGE_XP_SHARE);
  assert.equal(state.parasite.level, 4);
  assert.equal(crew[1].mood, Math.max(0, mood - PURGE_MOOD));
  assert.equal(crew[1].rel.bond, Math.max(0, bond - PURGE_BOND));
  assert.equal(purger.purged, 1);
  assert.equal(purger.marked, null);
  assert.equal(purger.told, false);
  assert.equal(purger.heat, AFTER_PURGE_HEAT);
  assert.equal(purger.hunter, crew[0].id, "he stays keen");
  assert.ok(notes(events).some((t) => /thread in him tears loose/.test(t)));
});

test("a purge at the bottom of a level takes no level", () => {
  const { state, crew } = hunting(45);
  levelTo(state, 4); // exactly at the floor
  const purger = state.parasite.purger;
  purger.marked = crew[1].id;
  purger.told = true;
  purger.heat = PURGE_HEAT;
  hourAt(state, 1);
  purger.lastTest = state.step;
  updatePurger(state, []);
  assert.equal(state.parasite.xp, XP_AT[3]);
  assert.equal(state.parasite.level, 4);
});

test("a marked man who is cured drops the mark", () => {
  const { state, crew } = hunting(46);
  const purger = state.parasite.purger;
  purger.marked = crew[1].id;
  purger.told = true;
  clearInfection(crew[1].mind.infection);
  hourAt(state, 1);
  purger.heat = 10;
  updatePurger(state, []);
  assert.equal(purger.marked, null);
  assert.equal(purger.told, false);
});
