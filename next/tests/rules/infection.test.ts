// Infection rules (plan.md 8b, P7c-1): cap by level, contact, the roll,
// incubation, upkeep, tells, and the save backfill.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CARRIER_SHOCK_MULT, CONTACT_BOND_MIN, EXPOSURE_MAX, EXPOSURE_NEEDED, INFECT_MAX, INFECT_MIN,
  INCUBATION_HOURS, TELL_MAX, addExposure, canSeed, carrierCap, cleanInfection, clearInfection,
  contactGain, incubationSteps, infectChance, isCarrier, isInfected, mature, matured, missedRoll,
  nudgeUpkeep, readyToRoll, seed, startInfection, tellChance, xpUpkeep,
} from "../../src/rules/infection.ts";
import { cleanMind, startMind } from "../../src/rules/mind.ts";
import { ticksToSteps } from "../../src/rules/time-scale.ts";

const near = { bond: 50, near: true, sharedFood: false, sharedCamp: false, sleepingNear: false };

test("the carrier cap: none before level 3, then one more every three levels", () => {
  const caps = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(carrierCap);
  assert.deepEqual(caps, [0, 0, 1, 1, 1, 2, 2, 2, 3, 3]);
  assert.equal(carrierCap(Number.NaN), 0);
  assert.equal(canSeed(0, 2), false);
  assert.equal(canSeed(0, 3), true);
  assert.equal(canSeed(1, 3), false);
  assert.equal(canSeed(1, 6), true);
});

test("contact needs presence and a real bond", () => {
  assert.equal(contactGain({ ...near, near: false }), 0);
  assert.equal(contactGain({ ...near, bond: CONTACT_BOND_MIN - 1 }), 0);
  assert.ok(contactGain(near) > 0);
});

test("sharing food, camp and sleep add exposure; a closer bond adds more", () => {
  const plain = contactGain(near);
  assert.ok(contactGain({ ...near, sharedFood: true }) > plain);
  assert.ok(contactGain({ ...near, sharedCamp: true }) > plain);
  assert.ok(contactGain({ ...near, sleepingNear: true }) > contactGain({ ...near, sharedFood: true }));
  assert.ok(contactGain({ ...near, bond: 90 }) > plain);
});

test("exposure builds to a roll, caps, and only counts while uninfected", () => {
  const inf = startInfection();
  assert.equal(readyToRoll(inf), false);
  addExposure(inf, EXPOSURE_NEEDED);
  assert.equal(readyToRoll(inf), true);
  addExposure(inf, 10_000);
  assert.equal(inf.exposure, EXPOSURE_MAX);
  addExposure(inf, -5);
  assert.equal(inf.exposure, EXPOSURE_MAX);
  missedRoll(inf);
  assert.equal(inf.exposure, 0);
  seed(inf, 10);
  addExposure(inf, 5);
  assert.equal(inf.exposure, 0);
});

test("infection odds: low will and a low mood help, a stubborn rested one resists", () => {
  const base = { open: 0, mood: 50, tired: 0, level: 3 };
  const mid = infectChance(base);
  assert.ok(infectChance({ ...base, open: 0.2 }) > mid);
  assert.ok(infectChance({ ...base, open: -0.2 }) < mid);
  assert.ok(infectChance({ ...base, mood: 10 }) > mid);
  assert.ok(infectChance({ ...base, mood: 90 }) < mid);
  assert.ok(infectChance({ ...base, tired: 100 }) > mid);
  assert.ok(infectChance({ ...base, level: 9 }) > mid);
});

test("infection odds stay inside the clamp", () => {
  const hi = infectChance({ open: 0.25, mood: 0, tired: 100, level: 10 });
  const lo = infectChance({ open: -0.25, mood: 100, tired: 0, level: 3 });
  assert.equal(hi, INFECT_MAX);
  assert.equal(lo, INFECT_MIN);
});

test("seeded matures into a carrier after the incubation, not before", () => {
  const inf = startInfection();
  seed(inf, 100);
  assert.equal(inf.stage, "seeded");
  assert.equal(isInfected(inf), true);
  assert.equal(isCarrier(inf), false);
  assert.equal(incubationSteps(), ticksToSteps(INCUBATION_HOURS));
  assert.equal(matured(inf, 100 + incubationSteps() - 1), false);
  assert.equal(matured(inf, 100 + incubationSteps()), true);
  mature(inf, 100 + incubationSteps());
  assert.equal(isCarrier(inf), true);
  assert.equal(matured(inf, 1e9), false); // only a seed matures
});

test("clearing a thread returns to the start state", () => {
  const inf = startInfection();
  seed(inf, 5);
  mature(inf, 9);
  clearInfection(inf);
  assert.deepEqual(inf, startInfection());
});

test("upkeep: more carriers make nudges dearer and xp slower; none changes nothing", () => {
  assert.equal(nudgeUpkeep(0), 1);
  assert.equal(xpUpkeep(0), 1);
  assert.ok(nudgeUpkeep(2) > nudgeUpkeep(1));
  assert.ok(xpUpkeep(2) < xpUpkeep(1));
  assert.equal(nudgeUpkeep(-3), 1);
  assert.equal(xpUpkeep(-3), 1);
});

test("tells: none when uninfected, worse for a carrier, outside the party and keen eyes", () => {
  assert.equal(tellChance("none", true, 5), 0);
  const seeded = tellChance("seeded", true, 3);
  const carrier = tellChance("carrier", true, 3);
  assert.ok(seeded > 0 && carrier > seeded);
  assert.ok(tellChance("carrier", false, 3) > carrier);
  assert.ok(tellChance("carrier", true, 5) > carrier);
  assert.ok(tellChance("carrier", false, 10) <= TELL_MAX);
});

test("a carrier leap costs a smaller shock", () => {
  assert.ok(CARRIER_SHOCK_MULT > 0 && CARRIER_SHOCK_MULT < 1);
});

test("cleanInfection backfills and drops junk", () => {
  assert.deepEqual(cleanInfection(undefined), startInfection());
  assert.deepEqual(cleanInfection("carrier"), startInfection());
  assert.deepEqual(cleanInfection({ stage: "nope", sinceStep: 4 }), startInfection());
  assert.deepEqual(cleanInfection({ stage: "carrier", sinceStep: 40, exposure: 70 }),
    { stage: "carrier", sinceStep: 40, exposure: 0 });
  assert.deepEqual(cleanInfection({ stage: "seeded", sinceStep: -9 }),
    { stage: "seeded", sinceStep: 0, exposure: 0 });
  assert.equal(cleanInfection({ stage: "none", exposure: 999 }).exposure, EXPOSURE_MAX);
  assert.equal(cleanInfection({ stage: "none", exposure: Number.NaN }).exposure, 0);
});

test("a mind round-trips its infection, and an old mind loads clean", () => {
  const mind = startMind();
  seed(mind.infection, 77);
  assert.deepEqual(cleanMind(JSON.parse(JSON.stringify(mind))).infection, mind.infection);
  const old = JSON.parse(JSON.stringify(startMind())) as Record<string, unknown>;
  delete old.infection;
  assert.deepEqual(cleanMind(old).infection, startInfection());
  const live = startMind();
  addExposure(live.infection, 7);
  assert.deepEqual(cleanMind(JSON.parse(JSON.stringify(live))), live);
});
