// The Purger's four answers (P7g-2, plan.md 8c): soften, scare, forget
// and infect, a whole hunt through step, and the save.
import assert from "node:assert/strict";
import { test } from "node:test";
import { clearInfection } from "../../src/rules/infection.ts";
import {
  FORGET_CORRUPTION, FORGET_FOCUS, INFECT_FOCUS, SCARE_BOND, SCARE_FOCUS, SCARE_GRIEVANCE, SOFTEN_FOCUS,
} from "../../src/rules/purger.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { hashState } from "../../src/sim/hash.ts";
import { applyPurger, updatePurger } from "../../src/sim/purger.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { step } from "../../src/sim/step.ts";
import { hourAt, hunting, levelTo, party, rejected } from "./purger-helpers.ts";

test("the answers need a hunter the player knows, a host, a real answer and the focus", () => {
  const { state, crew } = hunting(47);
  const purger = state.parasite.purger;
  purger.known = false;
  assert.match(applyPurger(state, "soften", []) ?? "", /no hunter/);
  purger.known = true;
  assert.match(applyPurger(state, "dance", []) ?? "", /no such answer/);
  state.parasite.focus = 0;
  clearInfection(crew[1].mind.infection); // room for a thread, so only the focus refuses
  const rng = state.rng;
  for (const action of ["soften", "scare", "forget", "infect"] as const) {
    levelTo(state, 4);
    assert.match(applyPurger(state, action, []) ?? "", /focus/, action);
  }
  assert.equal(state.rng, rng, "a refusal draws nothing");
  state.parasite.adrift = { sinceStep: 0 };
  assert.match(applyPurger(state, "soften", []) ?? "", /no host/);
  state.parasite.adrift = null;
  crew[0].dead = true;
  assert.match(applyPurger(state, "soften", []) ?? "", /no hunter/);
  const wired = party(48);
  assert.match(rejected(step(wired.state, [{ kind: "purger", action: "soften" }]))[0] ?? "", /no hunter/);
  assert.equal(rejected(step(wired.state, [{ kind: "purger", action: "dance" as never }])).length, 1);
});

test("soften: a win ends the hunt for good, a loss sharpens him", () => {
  let won = 0;
  let lost = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { state, host, crew } = hunting(seed);
    levelTo(state, 4);
    state.parasite.focus = 80;
    const sus = host.mind.suspicion;
    const bond = crew[0].rel.bond;
    assert.equal(applyPurger(state, "soften", []), null, `seed ${seed}`);
    assert.equal(state.parasite.focus, 80 - SOFTEN_FOCUS);
    const purger = state.parasite.purger;
    if (purger.hunter === null) {
      won += 1;
      assert.deepEqual(purger.calm, [crew[0].id]);
      assert.ok(purger.restUntil > 0);
      assert.ok(crew[0].rel.bond > bond);
    } else {
      lost += 1;
      assert.ok(purger.heat > 0);
      assert.ok(host.mind.suspicion > sus);
    }
  }
  assert.ok(won > 0 && lost > 0, `won ${won}, lost ${lost}`);
});

test("scare: a win silences him for a day and costs him, a loss makes the host wonder", () => {
  let won = 0;
  let lost = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { state, host, crew } = hunting(seed);
    state.parasite.focus = 80;
    state.parasite.purger.heat = 40;
    const sus = host.mind.suspicion;
    const grievance = crew[0].rel.grievance;
    const bond = crew[0].rel.bond;
    assert.equal(applyPurger(state, "scare", []), null, `seed ${seed}`);
    assert.equal(state.parasite.focus, 80 - SCARE_FOCUS);
    const purger = state.parasite.purger;
    if (purger.silencedUntil !== null) {
      won += 1;
      assert.equal(purger.silencedUntil, state.step + STEPS_PER_DAY);
      assert.ok(purger.heat < 40);
      assert.equal(crew[0].rel.grievance, Math.min(100, grievance + SCARE_GRIEVANCE));
      assert.equal(crew[0].rel.bond, Math.max(0, bond - SCARE_BOND));
      assert.match(applyPurger(state, "scare", []) ?? "", /already/, "not twice in a day");
      assert.equal(state.parasite.focus, 80 - SCARE_FOCUS, "nothing spent on the refusal");
    } else {
      lost += 1;
      assert.ok(purger.heat > 40);
      assert.ok(host.mind.suspicion > sus);
    }
    assert.equal(purger.hunter, crew[0].id, "a scare does not end the hunt");
  }
  assert.ok(won > 0 && lost > 0, `won ${won}, lost ${lost}`);
});

test("a scared hunter's heat is frozen until the day is out", () => {
  let found = false;
  for (let seed = 1; seed <= 60 && !found; seed++) {
    const { state } = hunting(seed);
    state.parasite.focus = 80;
    state.parasite.purger.heat = 40;
    applyPurger(state, "scare", []);
    const purger = state.parasite.purger;
    if (purger.silencedUntil === null) continue;
    found = true;
    const heat = purger.heat;
    hourAt(state, 1);
    updatePurger(state, []);
    assert.equal(purger.heat, heat, "frozen");
    hourAt(state, STEPS_PER_DAY / STEPS_PER_OLD_TICK + 1); // the day is out
    updatePurger(state, []);
    assert.equal(purger.silencedUntil, null);
    assert.ok(purger.heat > heat, "the hunt picks up again");
  }
  assert.ok(found);
});

test("forget: a win ends this hunt (he may rise again later) and leaves taint, a loss sharpens him", () => {
  let won = 0;
  let lost = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { state, host, crew } = hunting(seed);
    levelTo(state, 4);
    crew[0].stats.int = 3;
    state.parasite.focus = 80;
    const sus = host.mind.suspicion;
    assert.equal(applyPurger(state, "forget", []), null, `seed ${seed}`);
    assert.equal(state.parasite.focus, 80 - FORGET_FOCUS);
    const purger = state.parasite.purger;
    if (purger.hunter === null) {
      won += 1;
      assert.equal(state.parasite.taint.corruption, FORGET_CORRUPTION);
      assert.deepEqual(purger.calm, [], "he is not calmed, only rested");
      assert.ok(purger.restUntil > 0);
    } else {
      lost += 1;
      assert.ok(purger.heat > 0);
      assert.ok(host.mind.suspicion > sus);
    }
  }
  assert.ok(won > 0 && lost > 0, `won ${won}, lost ${lost}`);
});

test("infect: needs a level and room, a win turns him into a carrier, a loss sharpens him", () => {
  const weak = hunting(49);
  weak.state.parasite.focus = 80;
  levelTo(weak.state, 2);
  assert.match(applyPurger(weak.state, "infect", []) ?? "", /too weak/);
  const full = hunting(50);
  full.state.parasite.focus = 80;
  levelTo(full.state, 3);
  assert.match(applyPurger(full.state, "infect", []) ?? "", /another thread/, "the one slot is taken by crew[1]");
  assert.equal(full.state.parasite.focus, 80, "nothing spent on a refusal");

  let won = 0;
  let lost = 0;
  for (let seed = 1; seed <= 80; seed++) {
    const { state, host, crew } = hunting(seed);
    clearInfection(crew[1].mind.infection); // room for one thread
    levelTo(state, 4);
    state.parasite.focus = 80;
    crew[0].mood = 0;
    crew[0].needs.energy = 0;
    const sus = host.mind.suspicion;
    assert.equal(applyPurger(state, "infect", []), null, `seed ${seed}`);
    assert.equal(state.parasite.focus, 80 - INFECT_FOCUS);
    const purger = state.parasite.purger;
    if (crew[0].mind.infection.stage === "seeded") {
      won += 1;
      assert.equal(purger.hunter, null);
      assert.deepEqual(purger.calm, [crew[0].id]);
    } else {
      lost += 1;
      assert.equal(purger.hunter, crew[0].id);
      assert.ok(purger.heat > 0);
      assert.ok(host.mind.suspicion > sus);
    }
  }
  assert.ok(won > 0 && lost > 0, `won ${won}, lost ${lost}`);
});

test("a whole hunt runs through step until it ends one way or the other", () => {
  const { state, crew } = hunting(51);
  levelTo(state, 4);
  state.parasite.purger.known = false;
  crew[1].stats.will = 1;
  for (let n = 0; n < 60 * STEPS_PER_OLD_TICK && state.parasite.purger.purged === 0; n++) step(state, []);
  const purger = state.parasite.purger;
  assert.ok(purger.purged > 0 || purger.hunter === crew[0].id, "he purged someone or is still at it");
  assert.ok(purger.known || purger.hunter === null, "the player saw him watching");
});

test("the hunt survives a save and is in the hash", () => {
  const a = hunting(52).state;
  const purger = a.parasite.purger;
  purger.heat = 61;
  purger.lastTest = 750;
  purger.marked = 2;
  purger.told = true;
  purger.silencedUntil = 9000;
  purger.restUntil = 40;
  purger.purged = 2;
  purger.calm = [5];
  const loaded = parseSave(serializeSave(a));
  assert.ok(loaded.ok);
  assert.deepEqual(loaded.state.parasite.purger, a.parasite.purger);
  assert.equal(hashState(loaded.state), hashState(a));
  const b = hunting(52).state;
  assert.notEqual(hashState(b), hashState(a), "the hunt is in the hash");
});
