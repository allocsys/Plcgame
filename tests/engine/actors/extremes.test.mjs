import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import T from "../../../engine/story/turn.js";

const world = { rows: ["FFFFFFFF", "FFFFFFFF", "GGGGGGGG", "WWWWWWWW"], start: [1, 1], seed: 1 };
function party(score, rel, comps = [{ name: "Mara", bg: "hunter" }], hero = {}) {
  const g = S.newGame(world, { name: "Hero", bg: "castaway", ...hero }, comps);
  g.time = 48; g.conduct.score = score;
  if (rel) g.actors[1].rel = { together: 0, meals: 0, ...rel };
  return g;
}
const angry = { bond: 20, respect: 25, grievance: 60 };

test("warning first: thresholds create a saved crisis, nothing lands for two days", () => {
  const g = party(15, angry);
  assert.equal(S.extremeKind(g, g.actors[1]), "desertion");
  const notes = S.dailyExtremes(g, () => 0.5);
  assert.equal(g.crisis.kind, "desertion");
  assert.equal(g.crisis.until, g.time + 48);
  assert.match(notes.join(" "), /may desert/);
  assert.match(S.reactionLine(g, g.actors[1]), /^Mara: "/, "warning sign in dialogue");
  assert.ok(g.partyLog.some(e => e.kind === "warning"));
  assert.equal(g.actors[1].fate, null, "not gone yet");
  assert.deepEqual(S.expireCrisis(g, () => 0.5), [], "deadline not reached");
  // Ordinary conduct: no crisis at all.
  const fair = party(50, { bond: 45, respect: 45, grievance: 0 });
  assert.deepEqual(S.dailyExtremes(fair, () => 0), []);
  assert.equal(fair.crisis, null);
  // Loyal forgives longest: same numbers, loyal trait, lower risk.
  const loyal = party(15, angry, [{ name: "Mara", traits: ["loyal"] }]);
  assert.ok(S.extremeRisk(loyal, loyal.actors[1]) < S.extremeRisk(g, g.actors[1]) - 10);
  // Crisis survives a save; an old save without one loads clean.
  const back = S.cleanState(JSON.parse(JSON.stringify(g)), world);
  assert.equal(back.crisis.kind, "desertion");
  const raw = JSON.parse(JSON.stringify(g)); delete raw.crisis;
  assert.equal(S.cleanState(raw, world).crisis, null);
});

test("share amends a warning; confront can ease or worsen it", () => {
  const g = party(15, angry);
  S.dailyExtremes(g, () => 0.5);
  g.inv.salted = 3; g.water = { clean: 2, dirty: 0, risk: 0 }; g.inv.pot = 1;
  const griev = g.actors[1].rel.grievance;
  const res = S.resolveCrisis(g, "share", () => 0.5);
  assert.ok(res.ok, res.msg);
  assert.equal(g.actors[1].inv.salted, 2, "hero's own food handed over");
  assert.ok(g.actors[1].rel.grievance < griev - 10);
  assert.equal(g.crisis.kind, "cooldown");
  assert.equal(g.actors[1].fate, null);
  // Confront success and failure, seeded.
  const h = party(15, { bond: 45, respect: 45, grievance: 55 });
  S.dailyExtremes(h, () => 0.5);
  assert.equal(S.resolveCrisis(h, "confront", () => 0).outcome, "eased");
  const k = party(15, angry);
  S.dailyExtremes(k, () => 0.5);
  const until = k.crisis.until;
  assert.equal(S.resolveCrisis(k, "confront", () => 0.99).outcome, "worse");
  assert.ok(k.crisis.until < until, "a bad confrontation brings the deadline closer");
});

test("theft: warning, ignored theft takes supplies, confront returns half", () => {
  const g = party(25, { bond: 30, respect: 35, grievance: 50 });
  g.inv.salted = 5; g.inv.rope = 2; g.water = { clean: 3, dirty: 0, risk: 0 }; g.inv.pot = 1;
  assert.equal(S.extremeKind(g, g.actors[1]), "theft");
  S.dailyExtremes(g, () => 0.5);
  assert.equal(g.crisis.kind, "theft");
  g.time = g.crisis.until;
  const notes = S.expireCrisis(g, () => 0.5);
  assert.match(notes.join(" "), /Supplies are missing/);
  assert.equal(g.crisis.stage, "done");
  assert.ok(g.actors[1].inv.salted >= 3, "food moved to the thief");
  assert.ok(g.inv.salted <= 2);
  assert.ok(g.partyLog.some(e => e.kind === "theft"));
  const res = S.resolveCrisis(g, "confront", () => 0);
  assert.equal(res.outcome, "returned");
  assert.ok(g.inv.salted >= 3, "half handed back");
  // Letting a theft go forgives it.
  const h = party(25, { bond: 30, respect: 35, grievance: 50 });
  h.inv.salted = 5;
  S.dailyExtremes(h, () => 0.5);
  h.time = h.crisis.until; S.expireCrisis(h, () => 0.5);
  assert.equal(S.resolveCrisis(h, "letGo", () => 0.5).outcome, "forgiven");
  assert.equal(h.actors[1].fate, null);
});

test("desertion: ignored warning leaves with own pack; return when leadership improves", () => {
  const g = party(15, angry);
  g.actors[1].inv.wood = 4;
  S.dailyExtremes(g, () => 0.5);
  g.time = g.crisis.until;
  const notes = S.expireCrisis(g, () => 0.5);
  assert.match(notes.join(" "), /deserts/);
  assert.equal(g.actors[1].fate, "deserted");
  assert.equal(g.actors[1].inv.wood, 4, "their own pack goes with them");
  assert.equal(S.partySize(g), 1);
  assert.equal(g.over, false, "no soft-lock: the hero carries on");
  // No return while conduct stays tyrannical.
  g.time += 96; g.crisis = null;
  S.dailyExtremes(g, () => 0);
  assert.equal(g.actors[1].fate, "deserted");
  // Improved conduct: they come back.
  g.conduct.score = 60;
  const back = S.dailyExtremes(g, () => 0);
  assert.match(back.join(" "), /comes back to camp/);
  assert.equal(g.actors[1].fate, null);
  assert.equal(S.partySize(g), 2);
  assert.ok(g.partyLog.some(e => e.kind === "return"));
  // Fate survives a save.
  const h = party(15, angry);
  S.dailyExtremes(h, () => 0.5); h.time = h.crisis.until; S.expireCrisis(h, () => 0.5);
  const loaded = S.cleanState(JSON.parse(JSON.stringify(h)), world);
  assert.equal(loaded.actors[1].fate, "deserted");
  assert.equal(S.partySize(loaded), 1);
});

test("mutiny: takeover hands control to the mutineer, game continues sane", () => {
  const g = party(8, { bond: 15, respect: 20, grievance: 70 },
    [{ name: "Mara", bg: "survivalist", traits: ["proud"] }, { name: "Ivo", bg: "fisher" }]);
  g.actors[2].rel = { bond: 25, respect: 30, grievance: 50, together: 0, meals: 0 };
  assert.equal(S.extremeKind(g, g.actors[1]), "mutiny");
  S.dailyExtremes(g, () => 0.5);
  assert.equal(g.crisis.kind, "mutiny");
  g.time = g.crisis.until;
  const notes = S.expireCrisis(g, () => 0.99); // old hero stays subordinate
  assert.match(notes.join(" "), /takes over the party/);
  assert.equal(g.char.name, "Mara", "player continues as the mutineer");
  assert.equal(g.over, false);
  assert.equal(S.conductOf(g), 50, "new leader judged afresh");
  assert.equal(S.partySize(g), 3);
  assert.ok(g.partyLog.some(e => e.kind === "mutiny"));
  assert.ok(g.partyLog.some(e => e.kind === "takeover"));
  // The game still ticks and acts under the new hero.
  const ev = S.doAct(g, world, "wait", () => 0.99);
  assert.ok(ev.ok);
  // Letting a mutiny go: they leave instead of taking over.
  const h = party(8, { bond: 15, respect: 20, grievance: 70 },
    [{ name: "Mara", traits: ["proud"] }, { name: "Ivo" }]);
  h.actors[2].rel = { bond: 25, respect: 30, grievance: 50, together: 0, meals: 0 };
  S.dailyExtremes(h, () => 0.5);
  const res = S.resolveCrisis(h, "letGo", () => 0.5);
  assert.equal(res.outcome, "deserted");
  assert.equal(h.char.name, "Hero");
  assert.equal(h.actors[1].fate, "deserted");
  assert.equal(h.over, false);
});

test("tick wiring: warning appears at a day boundary and lands after the deadline", () => {
  const g = party(15, angry);
  g.time = 47;
  for (const a of g.actors) Object.assign(a, { hunger: 90, thirst: 90, warmth: 90, energy: 90 });
  const notes = S.tick(g, "wait", () => 0.99, world);
  assert.equal(g.time, 48);
  assert.equal(g.crisis?.kind, "desertion");
  assert.ok(notes.some(n => /may desert/.test(n)), notes.join(" | "));
  g.time = g.crisis.until - 1;
  const landed = S.tick(g, "wait", () => 0.99, world);
  assert.equal(g.actors[1].fate, "deserted");
  assert.ok(landed.some(n => /deserts/.test(n)), landed.join(" | "));
});

test("high conduct loyalty: persuasion bonus, risky orders, predator backing", () => {
  const g = party(85, { bond: 85, respect: 75, grievance: 0 },
    [{ name: "Mara", traits: ["loyal"] }]);
  assert.ok(S.crisisLoyalty(g, g.actors[1]) > 8);
  const loyal = S.persuasionTerms(g, g.actors[1], S.makeProposal("do", { act: "hunt", risk: 0.8 }));
  const fair = party(50, { bond: 85, respect: 75, grievance: 0 }, [{ name: "Mara", traits: ["loyal"] }]);
  const plain = S.persuasionTerms(fair, fair.actors[1], S.makeProposal("do", { act: "hunt", risk: 0.8 }));
  assert.ok(loyal.pull > plain.pull + 8, "loyalty pull " + loyal.pull + " vs " + plain.pull);
  assert.equal(S.crisisLoyalty(fair, fair.actors[1]), 0, "ordinary conduct earns no bonus");
  // Ending text names a deserter separately from the left-behind.
  const h = party(15, angry);
  S.dailyExtremes(h, () => 0.5); h.time = h.crisis.until; S.expireCrisis(h, () => 0.5);
  h.escaped = h.over = true; h.cause = "rescued"; h.actors[0].fate = "rescued";
  assert.match(T.endText(h), /Mara had already deserted/);
});
