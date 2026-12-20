// Mood/dreams/escape/character rules (S6-T1 part B): bands
// and modifier clamps, effect grant/refresh/opposites, meal
// variety, mood drivers, milestones, dream/omen picks,
// raft/ship/mirror numbers, character sheet budget.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cleanSheet, defaultSheet, gritOf, learnMulOf, sheetMaxHp,
  sheetPointsLeft, sheetProblem,
} from "../../src/rules/character.ts";
import {
  awardMilestone, cleanMilestones, nextMilestones, pickDream,
  pickOmen, prophecyAccuracy,
} from "../../src/rules/dreams.ts";
import { cureSaltNeeded, dryRate } from "../../src/rules/drying.ts";
import {
  endingText, mirrorOdds, mirrorSky,
  raftCapacity, raftLostOdds, raftOdds, shipDay, shipHint,
} from "../../src/rules/escape.ts";
import {
  expireEffects, grantEffect, hasEffect, mealAfter, mealVariety,
  moodBandFx, moodModifiers, moodTargetFull,
} from "../../src/rules/mood.ts";
import { seeded } from "../../src/rules/weather.ts";

test("mood bands and modifier clamps", () => {
  assert.equal(moodBandFx(10).kind, "despairing");
  assert.equal(moodBandFx(55).kind, "steady");
  assert.equal(moodBandFx(90).kind, "elated");
  const fx = moodModifiers(95, [
    { kind: "wellFed", untilStep: 99999 },
    { kind: "inspired", untilStep: 99999 },
    { kind: "hopeful", untilStep: 99999 },
  ], 0);
  assert.ok(fx.odds <= 0.08 && fx.pace >= 0.85 && fx.xp <= 1.3);
  const low = moodModifiers(5, [{ kind: "homesick", untilStep: 99999 }], 0);
  assert.ok(low.odds >= -0.08 && low.drain <= 1.25 && low.rest >= 0.7);
});

test("effects refresh, cancel opposites, cap active, expire", () => {
  let out = grantEffect([], "rested", 0);
  assert.equal(out.notes.length, 1, "gain line once");
  out = grantEffect(out.effects, "rested", 100);
  assert.equal(out.notes.length, 0, "refresh is silent");
  out = grantEffect(out.effects, "sore", 200);
  assert.ok(!hasEffect(out.effects, 200, "rested"), "opposite cancels");
  assert.ok(hasEffect(out.effects, 200, "sore"));
  let list = out.effects;
  for (const k of ["wellFed", "inspired", "hopeful", "warmed", "remembered", "feverish"]) {
    list = grantEffect(list, k, 300).effects;
  }
  assert.ok(list.length <= 6, "max active");
  assert.equal(expireEffects(list, 10_000_000).effects.length, 0);
});

test("meal variety grants well-fed, monotony homesick", () => {
  let meals: { kind: string; atStep: number }[] = [];
  let grants: string[] = [];
  for (const [i, kind] of ["berries", "cooked", "dried"].entries()) {
    const out = mealAfter(meals, kind, i * 750, undefined);
    meals = out.meals;
    grants = out.grants.map((g) => g.kind);
  }
  assert.ok(grants.includes("wellFed"), "three kinds well-feed");
  assert.equal(mealVariety(meals, 3 * 750), 3);
  const stew = mealAfter([], "stew", 0, 48);
  assert.ok(stew.grants.some((g) => g.kind === "wellFed" && g.durTicks === 48));
  let mono: { kind: string; atStep: number }[] = [];
  let last: string[] = [];
  for (let i = 0; i < 5; i++) {
    const out = mealAfter(mono, "berries", i * 750, undefined);
    mono = out.meals;
    last = out.grants.map((g) => g.kind);
  }
  assert.ok(last.includes("homesick"), "five same meals homesick");
});

test("mood target drivers: cover, meals, signals, alone", () => {
  const base = {
    weather: "clear", fire: false, hut: false, sheltered: false,
    bed: false, discoveries: 0, signals: 0, raft: 0,
    day: 1, dog: false, party: 1, sharedMeal: false,
    traits: [] as string[], losses: 0, grit: 1,
    injury: 0, illness: 0,
    needs: { hunger: 80, thirst: 80, warmth: 80, energy: 80 },
    meals: [] as { kind: string; atStep: number }[],
    effects: [] as { kind: string; untilStep: number }[], step: 0,
  };
  const rough = moodTargetFull(base).target;
  const homely = moodTargetFull({ ...base, hut: true, sheltered: true,
    bed: true, fire: true, discoveries: 2, signals: 2, raft: 1, dog: true,
    meals: [{ kind: "berries", atStep: 0 }, { kind: "cooked", atStep: 0 },
      { kind: "dried", atStep: 0 }] }).target;
  assert.ok(homely > rough + 25, `${homely} vs ${rough}`);
  const alone = moodTargetFull({ ...base, day: 30 }).target;
  assert.ok(alone < rough, "days alone drag");
  const hurt = moodTargetFull({ ...base, injury: 3, illness: 2,
    needs: { hunger: 10, thirst: 10, warmth: 10, energy: 10 } }).target;
  assert.ok(hurt < rough - 15);
});

test("milestones award once and clean", () => {
  const first = awardMilestone([], "fire", 1);
  assert.ok(first.awarded);
  const again = awardMilestone(first.list, "fire", 2);
  assert.equal(again.awarded, null);
  assert.equal(cleanMilestones([{ kind: "fire", day: 1 },
    { kind: "fire", day: 3 }, { kind: "junk", day: 1 }], 5).length, 1);
  assert.ok(nextMilestones(first.list)[0]?.kind !== "fire");
});

test("dreams and omens are seeded and state-bent", () => {
  const ctx = {
    mood: 55, illness: 0, hunger: 80, thirst: 80, dog: "wild",
    injury: 0, intuition: 3, season: "spring",
  };
  const a = pickDream(ctx, seeded(42));
  const b = pickDream(ctx, seeded(42));
  assert.equal(a.kind, b.kind, "same seed same dream");
  const fever = pickDream({ ...ctx, illness: 3 }, seeded(1));
  assert.equal(fever.kind, "fever");
  assert.ok(prophecyAccuracy(5) > prophecyAccuracy(1));
  const omenCtx = {
    hour: 7, weather: "clear", code: "G", nearWater: false,
    signKnown: false, shipSoon: true, tomorrowFoul: false,
  };
  const omen = pickOmen(omenCtx, seeded(7));
  assert.ok(omen === null || typeof omen.kind === "string");
});

test("raft, ship, mirror and drying numbers", () => {
  assert.equal(raftCapacity(1), 2);
  assert.equal(raftCapacity(2), 3);
  const calm = raftOdds({ weather: "calm", hull: 100, size: 1, supplies: 8, boarded: 1 });
  const storm = raftOdds({ weather: "storm", hull: 40, size: 1, supplies: 0, boarded: 2 });
  assert.ok(calm > 0.6 && storm < 0.1, `${calm} ${storm}`);
  assert.ok(raftLostOdds("storm", 0) > raftLostOdds("calm", 8));
  assert.equal(shipDay(1, 1), false);
  assert.equal(shipDay(1, 2), false);
  const hint = shipHint({ seed: 5, day: 10, intuition: 5, lookout: false });
  assert.ok(hint.text.length > 0);
  assert.equal(mirrorSky("rain", false), false);
  assert.equal(mirrorSky("clear", true), false);
  assert.ok(mirrorOdds({ weather: "heat", night: false, lookout: true, craftingLevel: 2 }) >
    mirrorOdds({ weather: "calm", night: false, lookout: false, craftingLevel: 0 }));
  assert.equal(cureSaltNeeded(7), 3);
  assert.equal(dryRate({ weatherDry: 0, sunny: false, onSand: false, smokeFire: false, firepit: false }), 0);
  assert.equal(dryRate({ weatherDry: 1, sunny: false, onSand: false, smokeFire: true, firepit: false }), 3);
  assert.equal(dryRate({ weatherDry: 1, sunny: true, onSand: true, smokeFire: false, firepit: false }), 2);
});

test("ending text names boarded, left and died", () => {
  const text = endingText({
    via: "raft", day: 12, cause: "rescued by raft", dog: true,
    boarded: ["You", "Ana"], left: ["Bo"], deserted: [],
    died: [{ name: "Cy", cause: "lost at sea" }],
  });
  assert.match(text.title, /Rescued/);
  assert.ok(text.lines.some((l) => l.includes("Bo")));
  assert.ok(text.lines.some((l) => l.includes("Cy")));
});

test("character sheet budget, clean and derived numbers", () => {
  const sheet = defaultSheet();
  assert.equal(sheetPointsLeft(sheet), 4);
  sheet.stats.int = 5; // two steps up = 4 points
  assert.equal(sheetPointsLeft(sheet), 0);
  assert.equal(sheetProblem(sheet), null);
  sheet.traits = ["loyal"];
  assert.ok(sheetProblem(sheet), "overspent refused");
  const cleaned = cleanSheet({ name: "  Jo  ", age: 99, background: "junk",
    traits: ["loyal", "junk", "cautious", "reckless"],
    stats: { int: 9, will: 1 } });
  assert.equal(cleaned.name, "Jo");
  assert.equal(cleaned.age, 70);
  assert.equal(cleaned.background, "castaway");
  assert.ok(!cleaned.traits.includes("cautious"));
  assert.ok(sheetMaxHp({ ...defaultSheet(),
    stats: { ...defaultSheet().stats, endurance: 5 } }) > 20);
  assert.ok(gritOf({ ...defaultSheet().stats, will: 5 }) < 1);
  assert.ok(learnMulOf({ ...defaultSheet().stats, int: 5 }) > 1);
});
