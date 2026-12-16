import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import Intent from "../../../engine/planning/intent.js";

const world = { rows: ["FFFFFFFF", "FFFFFFFF", "GGGGGGGG", "WWWWWWWW"], start: [1, 1], seed: 1 };
const party = (hero = {}, comp = {}) => S.newGame(world, { name: "Hero", bg: "castaway", ...hero },
  [{ name: "Mara", bg: "hunter", ...comp }]);

test("bond: starting relation comes from traits and background", () => {
  const loyal = S.startRel({ bg: "castaway", traits: ["loyal"] }, { bg: "castaway", traits: [] });
  const wary = S.startRel({ bg: "castaway", traits: ["wary", "proud"] }, { bg: "office", traits: [] });
  assert.ok(loyal.bond > 55 && loyal.bond > wary.bond + 20, JSON.stringify({ loyal, wary }));
  assert.ok(wary.respect < 35, "proud companion, office leader: little respect");
  const sameBg = S.startRel({ bg: "fisher", traits: [] }, { bg: "fisher", traits: [] });
  assert.ok(sameBg.bond > 45, "shared background warms the start");
  const g = party({}, { traits: ["loyal"] });
  assert.ok(g.actors[1].rel.bond > 45, "newGame companions start with a relation toward the hero");
  assert.equal(g.rel, g.actors[0].rel, "rel is personal: mirrored on the root, per actor in the view");
  assert.equal(S.actorView(g, 1).rel, g.actors[1].rel);
});

test("bond: events move bond/respect and grievance, clamped", () => {
  const g = party(), m = g.actors[1], start = { ...m.rel };
  S.applyRelEvent(m, "sharedMeal");
  assert.equal(m.rel.bond, start.bond + 3); assert.equal(m.rel.meals, 1);
  S.applyRelEvent(m, "rescue");
  assert.ok(m.rel.bond > start.bond + 10 && m.rel.respect > start.respect);
  S.applyRelEvent(m, "brokenPromise");
  assert.ok(m.rel.grievance > 0, "a broken promise is held against the hero");
  const g0 = m.rel.grievance;
  S.applyRelEvent(m, "promiseKept");
  assert.ok(m.rel.grievance < g0, "amends decay grievance");
  for (let i = 0; i < 20; i++) S.applyRelEvent(m, "fight");
  assert.equal(m.rel.bond, 0); assert.equal(m.rel.respect, 0);
  assert.deepEqual(S.applyRelEvent(m, "nonsense"), { bond: 0, respect: 0 });
});

test("bond: effect helpers read relation and traits", () => {
  const g = party(), m = g.actors[1];
  m.rel = { bond: 80, respect: 70, grievance: 0, together: 0, meals: 0 };
  assert.ok(S.willingness(m) > 0.8 && S.willShareLast(m) && S.willHelp(m) && S.refusesToLeave(m));
  assert.equal(S.fightChance(m, 10), 0, "no fights at high bond");
  m.rel = { bond: 10, respect: 10, grievance: 40, together: 0, meals: 0 };
  assert.ok(S.willingness(m) < 0.35 && !S.willShareLast(m) && !S.refusesToLeave(m));
  assert.ok(S.fightChance(m, 20) > 0.1, "low bond and low mood can turn to a fight");
  assert.equal(S.fightChance(m, 80), 0, "good mood holds it together");
  assert.equal(S.bondLabel(m), "done with you");
});

test("talk: seeded roll gives accept, counter and refuse; refusal costs relation", () => {
  const g = party(), m = g.actors[1];
  const p = S.makeProposal("do", { act: "fish" });
  assert.equal(S.persuade(g, m, p, () => 0).outcome, "accept");
  const before = m.rel.bond;
  const mid = S.persuade(g, m, p, () => 0.99);
  assert.equal(mid.outcome, "refuse");
  assert.equal(m.rel.bond, before - 2, "a refusal costs relation");
  g.time += 1; // same-tick re-asks wait instead of re-rolling (#168)
  // Counter band sits between accept and refuse for the same terms.
  const terms = S.persuasionTerms(g, m, p);
  const pAccept = Math.min(0.97, Math.max(0.03, 0.55 + (terms.pull - terms.resistance) / 90));
  const counter = S.persuade(g, m, p, () => Math.min(0.99, pAccept + 0.1));
  assert.equal(counter.outcome, "counter");
  assert.ok(counter.counter && counter.counter.kind, "counter-offer is a proposal");
  // Same seed, same answer: reproducible without a passed rng. Two fresh
  // identical parties, since a same-tick re-ask waits instead (#168).
  const a = party(), b = party();
  assert.equal(S.persuade(a, a.actors[1], p).outcome, S.persuade(b, b.actors[1], p).outcome);
  assert.equal(S.makeProposal("do"), null, "a do proposal needs an act");
  assert.equal(S.makeProposal("nonsense"), null);
});

test("talk: logic, traits and urgent needs move the terms", () => {
  const g = party({ int: 5, will: 5 }), m = g.actors[1];
  m.hunger = 20;
  const fits = S.persuasionTerms(g, m, S.makeProposal("do", { act: "fish" }));
  const ignores = S.persuasionTerms(g, m, S.makeProposal("split"));
  assert.ok(fits.fit > 0.9 && fits.pull > ignores.pull, "a plan that feeds her pulls harder");
  assert.ok(ignores.resistance > fits.resistance, "urgent hunger resists a plan that ignores it");
  const proud = party({}, { traits: ["proud", "stubborn"] });
  const plain = party();
  assert.ok(S.persuasionTerms(proud, proud.actors[1], S.makeProposal("do", { act: "chop" })).resistance
    > S.persuasionTerms(plain, plain.actors[1], S.makeProposal("do", { act: "chop" })).resistance,
    "proud and stubborn resist orders");
  m.energy = 15;
  const counter = S.persuade(g, m, S.makeProposal("split"), () => 0.8);
  if (counter.outcome === "counter") assert.equal(counter.counter.kind, "rest", "tired companions counter with rest");
});

test("intent: commands addressed to a companion parse as proposals, rationing as policy", () => {
  const names = ["Mara", "Ivo"];
  assert.deepEqual(Intent.parseProposal("ask Mara to fish", names).proposal, { kind: "do", act: "fish", risk: 0.2 });
  assert.equal(Intent.parseProposal("tell Ivo to rest", names).proposal.kind, "rest");
  assert.deepEqual(Intent.parseProposal("Mara, follow me", names).proposal, { kind: "stance", stance: "follow", risk: 0.1 });
  assert.equal(Intent.parseProposal("ask Mara to guard the camp", names).proposal.stance, "guard");
  assert.equal(Intent.parseProposal("ask Mara to go to the cave", names).proposal.to, "cave");
  assert.equal(Intent.parseProposal("share food with Mara", names).proposal.kind, "feed", "sharing with Mara feeds her (#182)");
  assert.equal(Intent.parseProposal("split up", names).proposal.kind, "split");
  assert.equal(Intent.parseProposal("share food equally", names).ration, "equal");
  assert.equal(Intent.parseProposal("ration by need", names).ration, "need");
  assert.equal(Intent.parseProposal("I eat first", names).ration, "heroFirst");
  assert.equal(Intent.parseProposal("ask Mara to sing", names), null, "not plain: the AI sorts it out");
  assert.equal(Intent.parseProposal("fish", names), null, "hero commands are not proposals");
  assert.equal(Intent.parse("fish").steps[0].act, "fish", "hero parsing unchanged");
});

test("bond: time together warms bond by the day, grievance cools", () => {
  const g = party(), m = g.actors[1];
  m.rel.grievance = 10;
  const bond0 = m.rel.bond;
  for (let i = 0; i < 24; i++) S.tick(g, "work", () => 0.99, world);
  assert.equal(m.rel.together, 24);
  assert.equal(m.rel.bond, bond0 + 1, "a day together adds a little bond");
  assert.ok(m.rel.grievance < 10, "grievance decays with time");
});
