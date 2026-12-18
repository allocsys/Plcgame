// Bonds, conduct, mood and persuasion rules (S4-T3), ported
// numbers from engine/actors/bond.js, conduct.js, talk.js and
// character/mood.js.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bondLabel, charisma, fightChance, leading, moodBand, moodPace,
  moodRefusalChance, moodTarget, relAfterEvent, startRel, willingness,
  willShareLast,
} from "../../src/rules/bonds.ts";
import type { PersonLike } from "../../src/rules/bonds.ts";
import {
  cleanConduct, conductLabel, crisisLoyalty, extremeKind, grievanceFactor,
  justified, maskShare, perceivedConduct, shareOutShares, startConduct,
} from "../../src/rules/conduct.ts";
import {
  acceptChance, counterFor, makeProposal, needFit, persuasionReasons,
  persuasionTerms, reactionLine,
} from "../../src/rules/persuasion.ts";
import { candidatePool, candidateSpent } from "../../src/rules/companions.ts";

const person = (
  traits: string[] = [], background = "castaway",
  stats = { int: 3, intuition: 3, strength: 3, endurance: 3, dex: 3, will: 3 },
): PersonLike => ({ traits, background, stats });

test("startRel: traits and backgrounds move bond/respect from 45/45", () => {
  assert.deepEqual(startRel(person(), person()),
    { bond: 51, respect: 45, grievance: 0, together: 0, meals: 0 },
    "shared castaway background bonds +6");
  const loyal = startRel(person(["loyal"], "office"), person(["fairMinded"], "survivalist"));
  assert.equal(loyal.bond, 45 + 12 + 5);
  assert.equal(loyal.respect, 45 + 4 + 3 + 8 + 3);
  const wary = startRel(person(["wary", "proud"], "survivalist"), person(["proud"], "office"));
  assert.ok(wary.bond < 30 && wary.respect < 35, "wary/proud start strained");
  assert.equal(startRel(null, null).bond, 45);
});

test("rel events: deltas, grievance raise/amend, meals counted", () => {
  const rel = startRel(person(), person());
  const meal = relAfterEvent(rel, "sharedMeal", 0.5);
  assert.equal(meal.bond, rel.bond + 1.5);
  assert.equal(meal.meals, 1);
  const hurt = relAfterEvent({ ...rel, grievance: 10 }, "injuryCaused");
  assert.equal(hurt.bond, rel.bond - 10);
  assert.equal(hurt.grievance, 16);
  const amended = relAfterEvent(hurt, "rescue");
  assert.ok(amended.grievance < hurt.grievance, "amends decay grievance faster");
  assert.equal(relAfterEvent(rel, "nonsense"), rel);
});

test("leading/charisma derive from stats, traits, background", () => {
  assert.equal(leading(person()), 3);
  assert.equal(charisma(person()), 3);
  const leader = person(["loyal", "fairMinded"], "survivalist",
    { int: 3, intuition: 5, strength: 3, endurance: 3, dex: 3, will: 5 });
  assert.ok(leading(leader) > 5 && charisma(leader) > 5);
  assert.ok(leading(person([], "office")) < 3);
});

test("willingness, sharing, fight chance and labels", () => {
  const close = { bond: 80, respect: 70, grievance: 0, together: 0, meals: 0 };
  const estranged = { bond: 10, respect: 20, grievance: 60, together: 0, meals: 0 };
  assert.ok(willingness(close, []) > willingness(estranged, []));
  assert.equal(willShareLast(close, []), true);
  assert.equal(willShareLast(estranged, ["loyal"]), false);
  assert.equal(fightChance(close, [], 20), 0);
  assert.ok(fightChance(estranged, ["proud"], 20) > 0.2);
  assert.equal(bondLabel(80), "devoted");
  assert.equal(bondLabel(10), "done with you");
});

test("mood bands bend pace and refusal; party drivers move target", () => {
  assert.equal(moodBand(55).kind, "steady");
  assert.equal(moodPace(55), 1);
  assert.ok(moodPace(10) > 1 && moodPace(90) < 1, "low mood slows, elated speeds");
  assert.ok(moodRefusalChance(10) > 0.2 && moodRefusalChance(80) === 0);
  const base = {
    weather: "clear", fire: false, party: 1, traits: [] as string[],
    injury: 0, illness: 0,
    needs: { hunger: 80, thirst: 80, warmth: 80, energy: 80 },
  };
  const lone = moodTarget(base);
  const trusted = moodTarget({ ...base, party: 3, bond: 85, conduct: 75, sharedMeal: true });
  const strained = moodTarget({ ...base, party: 3, bond: 20, grievance: 40, conduct: 25 });
  assert.ok(trusted > lone && lone > strained, "company/bond/conduct drive mood");
});

test("conduct: labels, mask, justified, grievance factors, loyalty", () => {
  const conduct = startConduct();
  assert.equal(conductLabel(conduct), "rough");
  conduct.masked = 20;
  assert.equal(perceivedConduct(conduct), 70);
  assert.equal(conductLabel(conduct), "selfless", "mask lifts the read");
  assert.equal(maskShare(conduct, 5), 0.6);
  conduct.exposures = 1;
  assert.equal(maskShare(conduct, 5), 0, "exposed mask never shields again");
  assert.equal(justified("feedSelfFirst", { heroNeed: 10, compNeed: 60 }), true);
  assert.equal(justified("feedSelfFirst", { heroNeed: 70, compNeed: 20 }), false);
  assert.equal(justified("riskyJobCompanion", { heroOnly: true }), true);
  assert.ok(grievanceFactor(person(["fairMinded"]), "rationHeroFirst") > 1.5);
  assert.ok(grievanceFactor(person(["proud"]), "riskyJobCompanion") > 1.4);
  assert.ok(grievanceFactor(person(["loyal"]), "hoardLoot") < 0.6);
  const rel = { bond: 80, respect: 70, grievance: 0, together: 0, meals: 0 };
  assert.ok(crisisLoyalty({ ...startConduct(), score: 85 }, rel, ["loyal"]) > 5);
  assert.equal(crisisLoyalty(startConduct(), rel, []), 0);
  assert.deepEqual(cleanConduct({ score: 999, pending: "junk" }).pending, null);
  assert.equal(cleanConduct({ score: 999 }).score, 100);
});

test("shareOut: equal, need and heroFirst shares sum to total", () => {
  assert.deepEqual(shareOutShares("equal", 7, [80, 80, 80]), [3, 2, 2]);
  const byNeed = shareOutShares("need", 9, [90, 20, 80]);
  assert.ok((byNeed[1] as number) > (byNeed[0] as number), "worst off gets most");
  assert.equal(byNeed.reduce((a, b) => a + b, 0), 9);
  assert.deepEqual(shareOutShares("heroFirst", 8, [80, 80, 80]), [4, 2, 2]);
  assert.deepEqual(shareOutShares("equal", 0, [80, 80]), [0, 0]);
});

test("extreme kinds: theft earlier, desertion lower, loyal spared", () => {
  const base = {
    mood: 35, traits: [] as string[], worstNeed: 25, hunger: 25, thirst: 60,
    heroSuppliesMore: true,
  };
  const angry = { bond: 25, respect: 30, grievance: 55, together: 0, meals: 0 };
  assert.equal(extremeKind({ ...startConduct(), score: 25 }, { ...base, rel: angry }), "theft");
  assert.equal(extremeKind({ ...startConduct(), score: 15 }, { ...base, rel: angry }), "desertion");
  assert.equal(extremeKind(startConduct(), { ...base, rel: angry }), null);
  const milder = { bond: 30, respect: 30, grievance: 45, together: 0, meals: 0 };
  assert.equal(extremeKind({ ...startConduct(), score: 25 },
    { ...base, mood: 40, rel: milder }), "theft");
  assert.equal(extremeKind({ ...startConduct(), score: 25 },
    { ...base, mood: 40, rel: milder, traits: ["loyal"] }), null,
    "loyal forgives longest");
});

test("persuasion terms: bond/grievance/risk/traits move the chance", () => {
  const needs = { hunger: 80, thirst: 80, warmth: 80, energy: 80 };
  const proposal = makeProposal("do", { act: "hunt", risk: 0.55 });
  assert.ok(proposal);
  const input = (bond: number, grievance: number, traits: string[] = []) => ({
    hero: person(), companion: person(traits),
    rel: { bond, respect: bond, grievance, together: 0, meals: 0 },
    mood: 55, needs, hurt: 0, conduct: startConduct(), proposal, storm: false,
  });
  const trusted = acceptChance(persuasionTerms(input(85, 0)));
  const estranged = acceptChance(persuasionTerms(input(15, 70, ["stubborn", "proud"])));
  assert.ok(trusted > 0.6 && estranged < 0.2, `${trusted} vs ${estranged}`);
  const reasons = persuasionReasons(input(15, 70, ["proud"]), -0.5);
  assert.ok(reasons.some((r) => r.includes("grievances")));
  assert.ok(reasons.some((r) => r.includes("dangerous")));
  // Need fit: rest answers exhaustion, share resists starvation.
  assert.equal(needFit({ ...needs, energy: 20 }, 0, makeProposal("rest") as never), 1);
  assert.equal(needFit({ ...needs, hunger: 20 }, 0, makeProposal("share") as never), -1);
  // Counters are need-first / safer.
  assert.equal(counterFor({ ...needs, energy: 20 }, proposal).kind, "rest");
  assert.equal(counterFor({ ...needs, hunger: 20 }, proposal).kind, "feed");
  assert.ok(counterFor(needs, proposal).risk < proposal.risk);
  assert.equal(makeProposal("do", {}), null);
});

test("reaction lines follow grievance and trust bands", () => {
  const line = (bond: number, grievance: number, traits: string[] = []) => reactionLine({
    name: "Mara", traits,
    rel: { bond, respect: 45, grievance, together: 0, meals: 0 },
    conduct: startConduct(), crisisKind: null, seed: 7, step: 100, actorId: 3,
  });
  assert.match(line(30, 40, ["fairMinded"]), /Mara: "/);
  assert.match(line(85, 0), /Mara: "/);
  assert.equal(line(50, 0), "");
});

test("a reaction line holds all day instead of flipping every step", () => {
  const at = (step: number) => reactionLine({
    name: "Mara", traits: [],
    rel: { bond: 85, respect: 45, grievance: 0, together: 0, meals: 0 },
    conduct: startConduct(), crisisKind: null, seed: 7, step, actorId: 3,
  });
  const first = at(0);
  assert.match(first, /Mara: "/);
  for (let step = 1; step < 200; step++) assert.equal(at(step), first);
});

test("candidates carry age and stats inside the old budget", () => {
  for (const candidate of candidatePool(7)) {
    assert.ok(candidate.age >= 18 && candidate.age <= 60);
    assert.ok(candidateSpent(candidate.traits, candidate.stats) <= 4,
      `${candidate.name} within budget`);
    for (const value of Object.values(candidate.stats)) {
      assert.ok(value >= 1 && value <= 5);
    }
  }
});
