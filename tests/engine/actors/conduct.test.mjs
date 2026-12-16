import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import Mood from "../../../engine/character/mood.js";
import Hud from "../../../engine/story/hud.js";

const world = { rows: ["FFFFFFFF", "FFFFFFFF", "GGGGGGGG", "WWWWWWWW"], start: [1, 1], seed: 1 };
const party = (hero = {}, comps = [{ name: "Mara", bg: "hunter" }]) =>
  S.newGame(world, { name: "Hero", bg: "castaway", ...hero }, comps);

test("conduct: selfish acts lower the score slowly and raise grievance by traits", () => {
  const g = party({}, [{ name: "Fair", traits: ["fairMinded"] }, { name: "Loyal", traits: ["loyal"] }]);
  const r = S.recordConduct(g, "hoardLoot");
  assert.equal(r.delta, -4);
  assert.equal(g.conduct.score, 46, "one act moves it a little, not to an extreme");
  const [fair, loyal] = g.actors.slice(1);
  assert.ok(fair.rel.grievance > loyal.rel.grievance * 2,
    `fair-minded judges favoritism hardest (${fair.rel.grievance} vs ${loyal.rel.grievance})`);
  const before = fair.rel.grievance;
  S.recordConduct(g, "shareLoot");
  assert.ok(g.conduct.score > 46 && fair.rel.grievance < before, "sharing amends it");
  assert.equal(S.conductLabel(g), "rough");
  const prag = party({}, [{ name: "Prag", traits: ["pragmatic"] }]);
  S.recordConduct(prag, "riskyJobCompanion", { worked: true });
  const proud = party({}, [{ name: "Proud", traits: ["proud"] }]);
  S.recordConduct(proud, "riskyJobCompanion", { worked: true });
  assert.ok(proud.actors[1].rel.grievance > prag.actors[1].rel.grievance * 2,
    "proud resents orders; pragmatic forgives what works");
});

test("conduct: necessity is not selfishness — justified vs unjustified, same act", () => {
  const unjust = party();
  const r1 = S.recordConduct(unjust, "feedSelfFirst", { heroNeed: 70, compNeed: 20 });
  assert.equal(r1.justified, false);
  assert.ok(unjust.conduct.score < 50 && unjust.actors[1].rel.grievance > 0,
    "eating first while she starves costs conduct and grievance");

  const just = party();
  const r2 = S.recordConduct(just, "feedSelfFirst", { heroNeed: 15, compNeed: 60 });
  assert.equal(r2.justified, true);
  assert.equal(just.conduct.score, 50, "the hero is hungrier: justified, costs nothing");
  assert.equal(just.actors[1].rel.grievance, 0);

  const sick = party();
  assert.equal(S.recordConduct(sick, "healSelfFirst", { heroWorst: true }).justified, true,
    "healing first when sickest is necessity");
  const only = party();
  assert.equal(S.recordConduct(only, "restSelfFirst", { heroOnly: true }).justified, true,
    "resting first because only the hero can signal is necessity");
  assert.equal(S.justified("leftBehind", { heroNeed: 1, compNeed: 99 }), false,
    "leaving someone behind is never justified by need alone");
});

test("conduct: charisma masks selfishness until exposure removes the shield", () => {
  const g = party({ intuition: 5 });
  for (let i = 0; i < 4; i++) S.recordConduct(g, "hoardLoot");
  assert.ok(g.conduct.masked > 0, "good words hide some of it");
  assert.ok(S.perceivedConduct(g) > S.conductOf(g), "companions believe better than the truth");
  const bond0 = g.actors[1].rel.bond, griev0 = g.actors[1].rel.grievance;
  const seen = S.exposureCheck(g, () => 0);
  assert.equal(seen.exposed, true);
  assert.equal(g.conduct.masked, 0);
  assert.equal(g.conduct.exposures, 1);
  assert.equal(g.actors[1].rel.bond, bond0, "exposure is not a second penalty (#178)");
  assert.equal(g.actors[1].rel.grievance, griev0, "nor does it raise grievance again");
  assert.equal(S.exposureCheck(g, () => 0).exposed, false, "nothing left to expose");
  const plain = party({ intuition: 1, will: 1 });
  S.recordConduct(plain, "hoardLoot");
  assert.equal(plain.conduct.masked, 0, "no charisma, no mask");
});

test("rationing: policies share out food and water, sums exact", () => {
  const g = party({}, [{ name: "A" }, { name: "B" }]);
  assert.deepEqual(S.shareOut(g, 7).map(x => x.share), [3, 2, 2], "equal, remainder in actor order");
  g.actors[1].hunger = 10; g.actors[2].hunger = 90; g.actors[0].hunger = 80;
  S.setRation(g, "need");
  const byNeed = S.shareOut(g, 9, "hunger").map(x => x.share);
  assert.ok(byNeed[1] > byNeed[0] && byNeed[1] > byNeed[2], "the hungriest gets most: " + byNeed);
  assert.equal(byNeed.reduce((a, b) => a + b, 0), 9);
  const set = S.setRation(g, "heroFirst");
  assert.ok(set.objectors.length >= 1, "companions object to hero-first at ordinary bond");
  const heroFirst = S.shareOut(g, 8).map(x => x.share);
  assert.ok(heroFirst[0] > heroFirst[1], "hero takes the larger share");
  assert.equal(heroFirst.reduce((a, b) => a + b, 0), 8);
  assert.equal(S.setRation(g, "nonsense"), null);
  assert.equal(g.conduct.score, 50, "declaring hero-first is words until a meal is shared (#176)");
  S.applyRation(g, 8, "hunger", () => 0.99);
  assert.ok(g.conduct.score < 50, "hero-first rationing at a shared meal feeds conduct");
});

test("rationing: applied sharing warms or wounds relation; low bond may ignore it", () => {
  const g = party();
  const bond0 = g.actors[1].rel.bond;
  const fair = S.applyRation(g, 4, "hunger", () => 0.99);
  assert.equal(fair.shares.reduce((a, x) => a + x.share, 0), 4);
  assert.ok(g.actors[1].rel.bond > bond0, "a fair shared meal warms bond");
  assert.deepEqual(fair.ignored, []);

  const h = party();
  h.actors[1].hunger = 20; h.hunger = 85;
  S.setRation(h, "heroFirst");
  const griev0 = h.actors[1].rel.grievance;
  S.applyRation(h, 3, "hunger", () => 0.99);
  assert.ok(h.actors[1].rel.grievance > griev0, "short-changed while hungry: grievance");

  const estranged = party();
  estranged.actors[1].rel = { bond: 5, respect: 5, grievance: 80, together: 0, meals: 0 };
  const ignored = S.applyRation(estranged, 4, "hunger", () => 0);
  assert.deepEqual(ignored.ignored, [estranged.actors[1].id], "estranged companions ignore the policy");
});

test("morale: party drivers move the mood target; lone hero unchanged", () => {
  const base = { hunger: 80, thirst: 80, warmth: 80, energy: 80, mood: 55, effects: [], meals: [], time: 48, char: { traits: [] } };
  const lone = Mood.target(base, { weather: "clear", sheltered: true });
  const loneParty1 = Mood.target(base, { weather: "clear", sheltered: true, party: 1, bond: 90, grievance: 50, conduct: 90 });
  assert.equal(loneParty1.target, lone.target, "party facts do not touch a lone hero");
  const happy = Mood.target(base, { weather: "clear", sheltered: true, party: 3, bond: 85, grievance: 0, sharedMeal: true, conduct: 75 });
  const strained = Mood.target(base, { weather: "clear", sheltered: true, party: 3, bond: 20, grievance: 60, conduct: 25 });
  assert.ok(happy.target > lone.target + 8, `company and trust lift morale (${happy.target} vs ${lone.target})`);
  assert.ok(strained.target < happy.target - 15, "grievance and an unfair leader drag it down");
  const loss = Mood.target(base, { weather: "clear", sheltered: true, party: 2, bond: 60, losses: 1 });
  assert.ok(loss.drivers.some(d => d.label === "companions lost" && d.delta === -8));
  assert.ok(Mood.refusalChance({ mood: 10 }) > Mood.refusalChance({ mood: 80 }));
  assert.ok(Mood.followWillingness({ mood: 90 }) > Mood.followWillingness({ mood: 10 }));
  assert.ok(Mood.modifiers({ mood: 10, effects: [], time: 0 }).pace > 1, "low morale slows work");
  assert.ok(Mood.modifiers({ mood: 95, effects: [], time: 0 }).pace < 1, "high morale speeds it");
});

test("morale: tick feeds party context; HUD exposes party data", () => {
  const g = party();
  g.actors[1].rel.bond = 90;
  const ctx = S.moodContext(g, world);
  assert.equal(ctx.party, 2);
  assert.ok(ctx.bond > 80, "hero reads the companions' bond");
  const lone = S.newGame(world, { name: "Hero" });
  assert.equal(S.moodContext(lone, world).party, 1);
  assert.equal(S.moodContext(lone, world).bond, undefined, "no party drivers alone");
  const hud = Hud.party(g);
  assert.equal(hud.actors.length, 2);
  assert.equal(hud.actors[1].bond, 90);
  assert.equal(hud.actors[0].bond, null, "the hero has no bond toward themselves");
  assert.ok(hud.conduct && hud.ration === "equal");
  assert.equal(hud.newcomer, null);
});

test("conduct: hero eating beside a hungry companion under hero-first is judged", () => {
  const g = party();
  g.inv.cooked = 2; g.hunger = 85;
  g.actors[1].hunger = 20;
  S.setRation(g, "heroFirst");
  const griev0 = g.actors[1].rel.grievance, score0 = g.conduct.score;
  const ev = S.doAct(g, world, "eat", () => 0.5, { item: "cooked" });
  assert.ok(ev.ok, ev.msg);
  assert.ok(g.actors[1].rel.grievance > griev0, "she watched him eat first while hungry");
  assert.ok(g.conduct.score < score0);
  // Same meal, hero hungrier: necessity, no cost.
  const h = party();
  h.inv.cooked = 2; h.hunger = 15; h.actors[1].hunger = 70;
  S.setRation(h, "heroFirst");
  const hg = h.actors[1].rel.grievance, hs = h.conduct.score;
  assert.ok(S.doAct(h, world, "eat", () => 0.5, { item: "cooked" }).ok);
  assert.ok(h.actors[1].rel.grievance <= hg, "no grievance added (a shared meal may amend)");
  assert.equal(h.conduct.score, hs, "no conduct cost");
});

test("L2 reactions: grievance speaks by trait, trust praises, quiet when content-neutral; seeded", () => {
  const g = party({}, [{ name: "Fair", traits: ["fairMinded"] }, { name: "Loyal", traits: ["loyal"] }]);
  assert.equal(S.reactionLine(g, g.actors[1]), "", "nothing pressing, nothing said");
  g.actors[1].rel.grievance = 40;
  const line = S.reactionLine(g, g.actors[1]);
  assert.match(line, /^Fair: "/);
  assert.equal(line, S.reactionLine(g, g.actors[1]), "same moment, same line (seeded, no rng drawn)");
  g.actors[2].rel.bond = 85;
  assert.match(S.reactionLine(g, g.actors[2]), /^Loyal: "/, "devoted trust speaks too");
  assert.match(S.conductLine(g), /They read you as/);
  const res = S.persuade(g, g.actors[1], S.makeProposal("stance", { stance: "work" }), () => 0.999);
  assert.ok("reaction" in res, "dialogue result carries the reaction");
});

test("rationing: justification is judged on pre-meal needs, not after the hero ate (#175)", () => {
  const g = party();
  g.inv.cooked = 2; g.hunger = 20; // hungrier than her 30 before the meal...
  g.actors[1].hunger = 30;
  S.setRation(g, "heroFirst");
  const score0 = g.conduct.score, griev0 = g.actors[1].rel.grievance;
  assert.ok(S.doAct(g, world, "eat", () => 0.5, { item: "cooked" }).ok);
  assert.ok(g.hunger > 30, "the meal itself lifts him past her need: " + g.hunger);
  assert.equal(g.conduct.score, score0, "judged before the meal, eating first was necessity");
  assert.ok(g.actors[1].rel.grievance <= griev0, "no grievance for a justified meal");
  // Same for drink.
  const h = party();
  h.water = { clean: 1, dirty: 0, risk: 0 }; h.thirst = 20;
  h.actors[1].thirst = 30;
  S.setRation(h, "heroFirst");
  const hs = h.conduct.score, hg = h.actors[1].rel.grievance;
  assert.ok(S.doAct(h, world, "drink", () => 0.5).ok);
  assert.ok(h.thirst > 30, "the drink lifts him past her need: " + h.thirst);
  assert.equal(h.conduct.score, hs, "judged before the drink, drinking first was necessity");
  assert.ok(h.actors[1].rel.grievance <= hg, "no grievance for a justified drink");
});

test("rationing: toggling the policy farms nothing; conduct lands at the shared meal (#176)", () => {
  const g = party();
  g.actors[1].rel.grievance = 40;
  const bond0 = g.actors[1].rel.bond;
  for (let i = 0; i < 20; i++) { S.setRation(g, "need"); S.setRation(g, "equal"); }
  assert.equal(g.conduct.score, 50, "no food shared, no conduct farmed");
  assert.equal(g.actors[1].rel.grievance, 40, "grievance untouched by toggling");
  assert.equal(g.actors[1].rel.bond, bond0, "bond untouched by toggling");
  // The policy in force at an actual shared meal is judged once, then spent.
  S.setRation(g, "need");
  assert.equal(g.conduct.score, 50, "declaring need-based sharing is still just words");
  S.applyRation(g, 4, "hunger", () => 0.99);
  assert.equal(g.conduct.score, 50, "equal -> need is routine, not reform: no bonus (#194)");
  assert.ok(g.actors[1].rel.grievance < 40, "the shared meal still amends grievance");
  // Reform is credited: abandoning heroFirst for need, judged at the meal.
  g.hunger = 85; g.actors[1].hunger = 20; // unjustified: hero is better fed
  S.setRation(g, "heroFirst"); S.applyRation(g, 4, "hunger", () => 0.99);
  const penalised = g.conduct.score;
  assert.ok(penalised < 50, "heroFirst judged at the shared meal");
  S.setRation(g, "need"); S.applyRation(g, 4, "hunger", () => 0.99);
  assert.equal(g.conduct.score, penalised + 2, "switching away from heroFirst credits reform once");
  S.applyRation(g, 4, "hunger", () => 0.99);
  assert.equal(g.conduct.score, penalised + 2, "later meals under the same policy do not re-credit it");
  // Old saves: no pending policy; junk pending is dropped, a real one survives.
  const raw = JSON.parse(JSON.stringify(g)); delete raw.conduct.pending;
  assert.equal(S.cleanState(raw, world).conduct.pending, null, "old save defaults to no pending ration");
  const junk = JSON.parse(JSON.stringify(g)); junk.conduct.pending = "mine";
  assert.equal(S.cleanState(junk, world).conduct.pending, null, "junk pending ration is validated away");
  const kept = JSON.parse(JSON.stringify(g)); kept.conduct.pending = "need";
  assert.equal(S.cleanState(kept, world).conduct.pending, "need", "a pending ration survives a save round-trip");
});

test("rationing: one meal moves the conduct score once, grievance per companion (#177)", () => {
  const one = party();
  one.ration = "heroFirst"; one.hunger = 85; one.actors[1].hunger = 20;
  S.applyRation(one, 3, "hunger", () => 0.99);
  assert.equal(one.conduct.score, 48, "one hungry companion short-changed: -2");
  assert.ok(one.actors[1].rel.grievance > 0);
  const two = party({}, [{ name: "A" }, { name: "B" }]);
  two.ration = "heroFirst"; two.hunger = 85;
  two.actors[1].hunger = 20; two.actors[2].hunger = 20;
  S.applyRation(two, 6, "hunger", () => 0.99);
  assert.equal(two.conduct.score, 48, "two hungry companions short-changed: still -2 for the one meal");
  assert.ok(two.actors[1].rel.grievance > 0 && two.actors[2].rel.grievance > 0,
    "but each companion's grievance rises");
});

test("conduct: the charisma mask shields grievance and bond; exposure removes the shield only (#178)", () => {
  const masked = party({ intuition: 5 });
  const plain = party({ intuition: 1, will: 1 });
  const maskedBond0 = masked.actors[1].rel.bond, plainBond0 = plain.actors[1].rel.bond;
  S.recordConduct(masked, "hoardLoot");
  S.recordConduct(plain, "hoardLoot");
  assert.equal(masked.conduct.score, plain.conduct.score, "the true score moves the same either way");
  assert.ok(masked.conduct.masked > 0, "charisma builds the mask");
  assert.ok(masked.actors[1].rel.grievance < plain.actors[1].rel.grievance,
    `perceived conduct is what she reacts to (${masked.actors[1].rel.grievance} vs ${plain.actors[1].rel.grievance})`);
  assert.ok(maskedBond0 - masked.actors[1].rel.bond < plainBond0 - plain.actors[1].rel.bond,
    "the bond hit is shielded too");
  // Exposure itself is not a second, retroactive penalty for the masked act.
  const bondBefore = masked.actors[1].rel.bond, grievBefore = masked.actors[1].rel.grievance;
  assert.equal(S.exposureCheck(masked, () => 0).exposed, true);
  assert.equal(masked.conduct.masked, 0);
  assert.equal(masked.actors[1].rel.bond, bondBefore, "exposure does not re-penalize bond");
  assert.equal(masked.actors[1].rel.grievance, grievBefore, "exposure does not re-penalize grievance");
  // Going forward the shield is gone: the next selfish act hits in full.
  S.recordConduct(masked, "hoardLoot");
  const grievHit = masked.actors[1].rel.grievance - grievBefore;
  assert.ok(Math.abs(grievHit - plain.actors[1].rel.grievance) < 1e-9,
    `post-exposure act hits full (${grievHit} vs unmasked ${plain.actors[1].rel.grievance})`);
  assert.ok(Math.abs((bondBefore - masked.actors[1].rel.bond) - (plainBond0 - plain.actors[1].rel.bond)) < 1e-9,
    "post-exposure bond hit is full too");
  assert.equal(masked.conduct.masked, 0, "fine words no longer rebuild the mask");
});

test("rationing: toggle + one shared meal, repeated, farms no more than one bonus a day (#176 reopened)", () => {
  const run = toggles => {
    const g = party();
    g.actors[1].rel.bond = 40; g.actors[1].rel.grievance = 40;
    for (let i = 0; i < 20; i++) {
      if (toggles) S.setRation(g, i % 2 ? "equal" : "need");
      S.applyRation(g, 4, "hunger", () => 1);
    }
    return g;
  };
  const farmed = run(true), control = run(false);
  assert.ok(farmed.conduct.score <= control.conduct.score + 2,
    "one day's bonus at most: " + farmed.conduct.score + " vs control " + control.conduct.score);
  assert.ok(farmed.actors[1].rel.grievance >= control.actors[1].rel.grievance - 3,
    "grievance not farmed away: " + farmed.actors[1].rel.grievance + " vs " + control.actors[1].rel.grievance);
  assert.ok(farmed.actors[1].rel.bond <= control.actors[1].rel.bond + 1,
    "bond not farmed: " + farmed.actors[1].rel.bond + " vs " + control.actors[1].rel.bond);
  // Alternating once a day for 20 days farms nothing either (#194):
  // need/equal switches are routine, only reform from heroFirst credits.
  const daily = party();
  daily.actors[1].rel.bond = 40; daily.actors[1].rel.grievance = 40;
  for (let d = 0; d < 20; d++) {
    S.setRation(daily, d % 2 ? "equal" : "need");
    S.applyRation(daily, 4, "hunger", () => 1);
    daily.time += 48; // DAY_LEN ticks
  }
  assert.equal(daily.conduct.score, 50, "20 days of alternating fair policies: no bonus farmed");
  // The heroFirst penalty is never dodged by the cooldown.
  const selfish = party();
  selfish.hunger = 85; selfish.actors[1].hunger = 20;
  for (let i = 0; i < 3; i++) {
    S.setRation(selfish, "equal"); S.applyRation(selfish, 4, "hunger", () => 1);
    S.setRation(selfish, "heroFirst"); S.applyRation(selfish, 4, "hunger", () => 1);
  }
  assert.ok(selfish.conduct.score < 50, "hero-first judged every time: " + selfish.conduct.score);
});

test("rationing: the reform bonus needs a heroFirst that was actually penalized", () => {
  // Justified heroFirst (nobody better or worse off) costs nothing, so leaving it earns nothing.
  const g = party();
  g.hunger = 60; g.actors[1].hunger = 60;
  for (let d = 0; d < 20; d++) {
    S.setRation(g, d % 2 ? "need" : "heroFirst");
    S.applyRation(g, 4, "hunger", () => 1);
    g.time += 48;
  }
  assert.equal(g.conduct.score, 50, "20 days of justified heroFirst <-> need farms nothing");
  // A real penalty is owed, survives a save, and is credited once.
  const h = party();
  h.hunger = 85; h.actors[1].hunger = 20;
  S.setRation(h, "heroFirst"); S.applyRation(h, 4, "hunger", () => 1);
  const low = h.conduct.score;
  assert.ok(low < 50);
  assert.equal(S.cleanState(JSON.parse(JSON.stringify(h)), world).conduct.owed, true, "owed survives save/reload");
  h.time += 48; S.setRation(h, "need"); S.applyRation(h, 4, "hunger", () => 1);
  assert.equal(h.conduct.score, low + 2, "reform after a real penalty is credited");
  h.hunger = h.actors[1].hunger = 60;
  h.time += 48; S.setRation(h, "heroFirst"); S.applyRation(h, 4, "hunger", () => 1);
  h.time += 48; S.setRation(h, "need"); S.applyRation(h, 4, "hunger", () => 1);
  assert.equal(h.conduct.score, low + 2, "the credit is spent: a later justified round earns nothing");
});
