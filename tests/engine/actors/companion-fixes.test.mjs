import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import Intent from "../../../engine/planning/intent.js";

// Regression tests for the companion-engine issue batch (#167, #174,
// #182-#185, #187). Each was confirmed failing before its fix.
const world = { rows: ["FFFFFFFFFFFF", "FFFFFFFFFFFF", "GGGGGGGGGGGG", "GGGGGGGGGGGG", "WWWWWWWWWWWW"],
  start: [2, 2], seed: 1 };
const party = (comps = [{ name: "Mara", bg: "fisher" }], hero = { name: "Hero", bg: "castaway" }) =>
  S.newGame(world, hero, comps);
const task = over => ({ act: "share", reason: "as asked", claim: null, x: null, y: null, item: null,
  phase: "work", left: 1, wait: 0, trek: 0, at: 0, until: 99, ordered: true, helpId: 0, ...over });

test("#167 help/share to an unreachable target gives up instead of freezing", () => {
  const cut = { rows: ["GGGGGG", "WWWWWW", "GGGGGG"], start: [2, 2], seed: 1 };
  const g = S.newGame(cut, { name: "Hero" }, [{ name: "Mara" }]);
  g.actors[1].x = 2; g.actors[1].y = 0; // water between her and the hero
  g.actors[1].task = task({});
  const notes = S.tick(g, "work", () => 0.99, cut);
  assert.equal(g.actors[1].task, null, "the share task is dropped, not retried forever");
  assert.ok(notes.some(n => /Mara: can't reach Hero/.test(n)), notes.join(" | "));

  // A reachable target who keeps moving still cannot hold the task past its deadline.
  const h = party();
  h.actors[1].x = 10; h.actors[1].y = 2;
  h.actors[1].task = task({ act: "help", until: h.time - 1 });
  const hn = S.tick(h, "work", () => 0.99, world);
  assert.equal(h.actors[1].task, null, "past-deadline help is dropped");
  assert.ok(hn.some(n => /can't reach Hero/.test(n)), hn.join(" | "));
});

test("#174 promotion clears the new hero's task, order and stance, and re-bases relations", () => {
  const g = party([{ name: "Mara", bg: "fisher" }, { name: "Ivo", bg: "hunter" }]);
  const mara = g.actors[1], ivo = g.actors[2];
  mara.task = task({ act: "fish", claim: "fish:1,1", ordered: false });
  mara.order = { kind: "rest", act: null, to: null, at: 0 };
  mara.stance = "guard";
  ivo.rel = { bond: 99, respect: 99, grievance: 40, together: 50, meals: 3 };
  g.actors[0].hp = 0;
  assert.equal(S.promoteNext(g), mara);
  assert.equal(g.actors[0], mara, "Mara leads now");
  assert.equal(mara.task, null, "stale task (and its claim) released");
  assert.equal(mara.order, null, "stale order dropped");
  assert.equal(mara.stance, "follow", "stance reset for the new hero");
  assert.ok(!S.freshClaims(g).has("fish:1,1"), "the claim no longer blocks the others");
  const fresh = S.startRel(ivo.char, mara.char);
  assert.equal(ivo.rel.bond, fresh.bond, "bond is toward the new leader, not the dead hero");
  assert.equal(ivo.rel.respect, fresh.respect, "respect likewise");
  assert.equal(ivo.rel.together, 50, "shared history is kept");
  assert.equal(ivo.rel.meals, 3, "shared meals are kept");
  assert.ok(ivo.rel.grievance < 40, "grievance is softened, not carried whole");
});

test("#182 a hungry companion counters with being fed, not with feeding the hero", () => {
  let counter = null;
  for (let r = 0.05; r < 1 && !counter; r += 0.05) {
    const g = party();
    g.actors[1].hunger = 20; g.actors[1].energy = 90;
    const res = S.persuade(g, g.actors[1], S.makeProposal("do", { act: "chop" }), () => r);
    if (res.outcome === "counter") counter = res.counter;
  }
  assert.ok(counter, "some roll counters");
  assert.equal(counter.kind, "feed", "the counter asks to be fed first");
  const starving = { hunger: 15, thirst: 80, warmth: 80, energy: 80, injury: 0, illness: 0 };
  assert.ok(S.needFit(starving, S.makeProposal("share")) < 0,
    "giving food away does not fit a starving companion");
  assert.ok(S.needFit(starving, S.makeProposal("feed")) > 0, "being fed does");
  assert.equal(Intent.parseProposal("share food with Mara", ["Mara"]).proposal.kind, "feed",
    "\"share food with Mara\" feeds Mara");
  assert.equal(Intent.parseProposal("Mara, give me food", ["Mara"]).proposal.kind, "share",
    "\"give me food\" still asks Mara to give");
});

test("#182 an accepted feed order moves the hero's food to the companion", () => {
  const g = party();
  g.inv.cooked = 1; g.actors[1].inv.cooked = 0;
  S.applyProposal(g.actors[1], S.makeProposal("feed"), g.time);
  assert.equal(g.actors[1].order?.kind, "feed");
  assert.equal(S.cleanOrder(g.actors[1].order, g.time)?.kind, "feed", "feed orders survive a save");
  assert.equal(S.cleanOrder({ kind: "share", act: null, to: null, at: 0 }, 0)?.kind, "share",
    "old share orders still load");
  S.tick(g, "work", () => 0.99, world);
  S.tick(g, "work", () => 0.99, world);
  assert.equal(g.actors[1].inv.cooked, 1, "Mara received the hero's food");
  assert.equal(g.inv.cooked, 0, "and it left the hero's pack");
});

test("#183 an order with no reachable target is dropped with a note, and stale orders expire", () => {
  const g = party();
  g.actors[1].order = { kind: "go", act: null, to: "wreck", at: g.time }; // wreck never found
  const notes = S.tick(g, "work", () => 0.99, world);
  assert.equal(g.actors[1].order, null, "the impossible order does not linger");
  assert.ok(notes.some(n => /Mara: can't/.test(n)), notes.join(" | "));

  const h = party();
  h.time = 100;
  h.actors[1].order = { kind: "rest", act: null, to: null, at: 0 }; // never taken up
  const hn = S.tick(h, "work", () => 0.99, world);
  assert.equal(h.actors[1].order, null, "a long-untaken order expires");
  assert.ok(hn.some(n => /Mara: .*order/.test(n)), hn.join(" | "));
});

test("#184 a generated newcomer never duplicates a party name", () => {
  const g = party([{ name: "Ivo", bg: "hunter" }], { name: "Mara", bg: "castaway" });
  // First draw passes the arrival chance; the name draw lands on "Mara".
  const draws = [0, 0];
  const rng = () => draws.length ? draws.shift() : 0.5;
  const n = S.rollArrival(g, "wreck", rng, world);
  assert.ok(n, "someone arrives");
  assert.notEqual(n.char.name, "Mara", "not the hero's name");
  assert.notEqual(n.char.name, "Ivo", "not a companion's name");
});

test("#185 death notes are attributed once, to the right person", () => {
  const g = party([{ name: "Mara", bg: "fisher" }, { name: "Ivo", bg: "hunter" }]);
  Object.assign(g.actors[2], { hp: 1, thirst: 0, hunger: 90, warmth: 90 });
  const notes = S.tick(g, "work", () => 0.99, world);
  assert.ok(notes.some(n => n.startsWith("Ivo dies:")), notes.join(" | "));
  assert.ok(!notes.some(n => /^Ivo: (Ivo:|A cairn|Homesickness)/.test(n)),
    "no double prefix, no grief/cairn blamed on the dead: " + notes.join(" | "));
  assert.ok(notes.some(n => n === "Homesickness settles over you."),
    "the hero's grief is the hero's: " + notes.join(" | "));
  assert.ok(notes.some(n => n.startsWith("A cairn will mark where Ivo fell")), notes.join(" | "));
});

test("#187 a fresh party grave is not discovered as ruins and looted in the same tick", () => {
  const g = party([{ name: "Mara", bg: "fisher" }, { name: "Ivo", bg: "hunter" }]);
  g.actors[2].inv.wood = 5;
  g.actors[1].task = task({ act: "sleep", left: 5, ordered: false, helpId: null });
  Object.assign(g.actors[2], { hp: 1, thirst: 0, hunger: 90, warmth: 90 });
  const notes = S.tick(g, "work", () => 0.99, world);
  const grave = g.camps.find(c => c.who === "Ivo");
  assert.ok(grave, "the grave exists");
  assert.ok(!notes.some(n => /ruins of an old camp/.test(n)), notes.join(" | "));
  // Standing beside it in the death tick does not loot it as a ruin.
  const events = [];
  S.discover(g, events, world);
  assert.equal(grave.found, false, "not 'found' in the tick he died");
  assert.equal(grave.loot.inv.wood, 5, "his pack is untouched that tick");
  assert.ok(!events.some(e => /ruins of an old camp/.test(e.msg || "")), JSON.stringify(events));
  // Later, the party recovers the pack from their own grave, worded as such.
  g.time += 2;
  const later = [];
  const wood0 = g.inv.wood;
  S.discover(g, later, world);
  assert.equal(grave.found, true);
  assert.ok(g.inv.wood > wood0, "the pack is recovered");
  assert.ok(later.some(e => /Ivo's grave/.test(e.msg || "")), JSON.stringify(later));
  assert.ok(!later.some(e => /ruins of an old camp/.test(e.msg || "")), JSON.stringify(later));
  // The party-grave flag survives a save round-trip.
  const h = party([{ name: "Mara", bg: "fisher" }, { name: "Ivo", bg: "hunter" }]);
  Object.assign(h.actors[2], { hp: 0 });
  S.handleDeath(h, h.actors[2], "starved");
  const loaded = S.cleanState(JSON.parse(JSON.stringify(h)), world);
  assert.equal(loaded.camps.find(c => c.who === "Ivo")?.party, true, "party grave flag is saved");
});
