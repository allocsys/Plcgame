import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DMG,
  LOW,
  RATE,
  WARM,
  clampNeed,
  damagePerTick,
  daylightAtStep,
  daylightAtTick,
  deathCause,
  needDeltasPerTick,
  regenPerStep,
  startingNeeds,
  vitals,
  weakCount,
} from "../../src/rules/needs.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK, perStep } from "../../src/rules/time-scale.ts";

const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-12;

test("starting needs match the old makeActor (80/80/80, energy 90, full hp)", () => {
  assert.deepEqual(startingNeeds(), {
    hunger: 80,
    thirst: 80,
    warmth: 80,
    energy: 90,
    hp: 20,
    maxHp: 20,
  });
});

test("awake drain rates are the RATE values per tick (retuned S3-T6)", () => {
  const deltas = needDeltasPerTick({ daylight: 1 });
  assert.equal(deltas.hunger, -RATE.hunger); // 1.7 since S3-T6
  assert.equal(deltas.thirst, -RATE.thirst); // 2.1 since S3-T6
  assert.equal(deltas.energy, -RATE.energy); // 1.25 since S3-T6
  assert.equal(deltas.warmth, WARM.day); // +1 in full daylight
});

test("moving and overheating bend energy and thirst (old tickOne)", () => {
  assert.ok(near(needDeltasPerTick({ moving: true }).energy, -RATE.energy * 1.2));
  const hot = needDeltasPerTick({ overheating: true });
  assert.ok(near(hot.thirst, -RATE.thirst * 1.25));
  assert.ok(near(hot.energy, -RATE.energy * 1.2));
});

test("sleep halves hunger/thirst drain and restores energy by rest quality", () => {
  const rough = needDeltasPerTick({ sleeping: true, daylight: 0 });
  assert.ok(near(rough.hunger, -RATE.hunger / 2));
  assert.ok(near(rough.thirst, -RATE.thirst / 2));
  assert.ok(near(rough.energy, RATE.sleepEnergy * RATE.sleepRough)); // 2 on bare ground since S3-T6
  const snug = needDeltasPerTick({ sleeping: true, restQuality: 1.25 });
  assert.ok(near(snug.energy, RATE.sleepEnergy * 1.25));
  // Weather rest penalty applies unsheltered only.
  const wet = needDeltasPerTick({ sleeping: true, weatherRestMul: 0.5 });
  assert.ok(near(wet.energy, RATE.sleepEnergy * RATE.sleepRough * 0.5));
  const covered = needDeltasPerTick({ sleeping: true, weatherRestMul: 0.5, sheltered: true });
  assert.ok(near(covered.energy, RATE.sleepEnergy * RATE.sleepRough));
});

test("warmth follows daylight, fire, shelter and clothing (old WARM formula)", () => {
  assert.equal(needDeltasPerTick({ daylight: 1 }).warmth, 1);
  assert.equal(needDeltasPerTick({ daylight: 0 }).warmth, -3);
  assert.equal(needDeltasPerTick({ daylight: 0.5 }).warmth, -1);
  // A fire adds 4 on top, even at night; a torch adds 1.
  assert.equal(needDeltasPerTick({ daylight: 0, nearFire: true }).warmth, 1);
  assert.equal(needDeltasPerTick({ daylight: 0, torchLit: true }).warmth, -2);
  // Shelter keeps 40% of the cold; clothing keeps its share of what is left.
  assert.ok(near(needDeltasPerTick({ daylight: 0, sheltered: true }).warmth, -1.2));
  assert.ok(near(needDeltasPerTick({ daylight: 0, clothingWarm: 0.5 }).warmth, -1.5));
  // Cover and clothing never blunt actual warmth.
  assert.equal(needDeltasPerTick({ daylight: 1, sheltered: true, clothingWarm: 0.5 }).warmth, 1);
  // Weather chill and wet clothes pull heat away.
  assert.equal(needDeltasPerTick({ daylight: 1, chill: -2 }).warmth, -1);
  assert.equal(needDeltasPerTick({ daylight: 1, wetChill: 0.5 }).warmth, 0.5);
});

test("spring daylight ramps match the old clock (full to tick 14, dark 17..21.5)", () => {
  assert.equal(daylightAtTick(0), 1);
  assert.equal(daylightAtTick(14), 1);
  assert.equal(daylightAtTick(15.5), 0.5);
  assert.equal(daylightAtTick(17), 0);
  assert.equal(daylightAtTick(21.5), 0);
  assert.equal(daylightAtTick(22.75), 0.5);
  assert.equal(daylightAtTick(24), 1);
  assert.equal(daylightAtStep(0), 1);
  assert.equal(daylightAtStep(STEPS_PER_DAY / 2), daylightAtTick(12));
});

test("damage per tick stacks empty needs, bleeding and sickness (old DMG)", () => {
  const needs = startingNeeds();
  assert.equal(damagePerTick(needs, {}), 0);
  assert.equal(damagePerTick({ ...needs, hunger: 0 }, {}), DMG.hunger);
  assert.equal(damagePerTick({ ...needs, thirst: 0 }, {}), DMG.thirst);
  assert.equal(damagePerTick({ ...needs, warmth: 0 }, {}), DMG.cold);
  assert.equal(
    damagePerTick({ ...needs, hunger: 0, thirst: 0, warmth: 0 }, { injury: 2, illness: 3 }),
    DMG.hunger + DMG.thirst + DMG.cold + DMG.bleed + DMG.sick,
  );
  // Mild injury and illness do not damage.
  assert.equal(damagePerTick(needs, { injury: 1, illness: 2 }), 0);
});

test("regen is 1 hp per 3 old ticks, only when fed, watered, warm and unhurt", () => {
  const hurt = { ...startingNeeds(), hp: 10 };
  assert.ok(near(regenPerStep(hurt, {}), perStep(1 / 3)));
  // Over 3 old ticks of steps that is exactly the old +1 hp.
  assert.ok(near(regenPerStep(hurt, {}) * 3 * STEPS_PER_OLD_TICK, 1));
  assert.equal(regenPerStep({ ...hurt, hunger: 39 }, {}), 0);
  assert.equal(regenPerStep({ ...hurt, thirst: 0 }, {}), 0); // damage instead
  assert.equal(regenPerStep(hurt, { injury: 1 }), 0);
  assert.equal(regenPerStep(hurt, { illness: 1 }), 0);
  assert.equal(regenPerStep(startingNeeds(), {}), 0); // already full
  // Slow healer: heal multiplier stretches the interval (old REGEN_EVERY * heal).
  assert.ok(near(regenPerStep(hurt, { healMul: 2 }), perStep(1 / 6)));
});

test("weak count and vitals port health.js", () => {
  const needs = { ...startingNeeds(), energy: LOW - 1, hunger: LOW - 1, thirst: LOW };
  assert.equal(weakCount(needs), 2);
  assert.equal(weakCount(startingNeeds()), 0);
  assert.deepEqual(vitals(needs), {
    hp: needs.hp,
    hunger: needs.hunger,
    thirst: needs.thirst,
    warmth: needs.warmth,
    energy: needs.energy,
  });
});

test("death cause follows the old priority: thirst, cold, hunger, bleed, illness", () => {
  const needs = { ...startingNeeds(), hunger: 0, thirst: 0, warmth: 0 };
  assert.equal(deathCause(needs, { injury: 3, illness: 3 }), "thirst");
  assert.equal(deathCause({ ...needs, thirst: 5 }, {}), "cold");
  assert.equal(deathCause({ ...needs, thirst: 5, warmth: 5 }, {}), "hunger");
  assert.equal(deathCause(startingNeeds(), { injury: 2 }), "bleed");
  assert.equal(deathCause(startingNeeds(), { illness: 3 }), "illness");
  assert.equal(deathCause(startingNeeds(), {}), "unknown");
});

test("needs clamp to 0..100", () => {
  assert.equal(clampNeed(-5), 0);
  assert.equal(clampNeed(105), 100);
  assert.equal(clampNeed(42), 42);
});
