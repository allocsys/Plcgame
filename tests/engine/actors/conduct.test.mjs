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

test("conduct: charisma masks selfishness until exposure drops bond sharply", () => {
  const g = party({ intuition: 5 });
  for (let i = 0; i < 4; i++) S.recordConduct(g, "hoardLoot");
  assert.ok(g.conduct.masked > 0, "good words hide some of it");
  assert.ok(S.perceivedConduct(g) > S.conductOf(g), "companions believe better than the truth");
  const bond0 = g.actors[1].rel.bond;
  const seen = S.exposureCheck(g, () => 0);
  assert.equal(seen.exposed, true);
  assert.equal(g.conduct.masked, 0);
  assert.equal(g.conduct.exposures, 1);
  assert.ok(g.actors[1].rel.bond < bond0 - 3, "exposure drops bond sharply");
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
  assert.ok(g.conduct.score < 50, "hero-first rationing feeds conduct");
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
