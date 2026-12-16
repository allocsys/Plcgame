import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";

// Regression tests for the party-UI issue batch (#168-#172, #186).
// Each was confirmed failing before its fix.
const world = { rows: ["FFFFFFFFFFFF", "FFFFFFFFFFFF", "GGGGGGGGGGGG", "GGGGGGGGGGGG", "WWWWWWWWWWWW"],
  start: [2, 2], seed: 1 };
const party = (comps = [{ name: "Mara", bg: "fisher" }], hero = { name: "Hero", bg: "castaway" }) =>
  S.newGame(world, hero, comps);
const newcomer = (g, over = {}) => {
  g.newcomer = { kind: "ashore", char: { name: "Ivo", bg: "fisher", age: 41, traits: [] },
    x: 2, y: 2, arrivedAt: g.time, leavesAt: g.time + 48, rel: null, ...over };
  return g.newcomer;
};

test("#168 a refused proposal cannot be re-rolled in the same tick, and repeats cost no relation", () => {
  const g = party();
  const mara = g.actors[1];
  const first = S.persuade(g, mara, S.makeProposal("split"), () => 0.999);
  assert.equal(first.outcome, "refuse");
  const bondAfterFirst = mara.rel.bond;
  // Same tick, even a roll that would accept: no re-roll, no extra cost.
  const again = S.persuade(g, mara, S.makeProposal("split"), () => 0);
  assert.equal(again.outcome, "wait", "same-tick repeat is turned away, not re-rolled");
  assert.equal(mara.rel.bond, bondAfterFirst, "the repeat charges no relation");
  const other = S.persuade(g, mara, S.makeProposal("rest"), () => 0);
  assert.equal(other.outcome, "wait", "any repeat proposal waits, not just the same one");
  assert.equal(mara.rel.bond, bondAfterFirst);
  // Once time passes the question can be asked again.
  g.time += 1;
  const later = S.persuade(g, mara, S.makeProposal("rest"), () => 0);
  assert.equal(later.outcome, "accept", "after a tick the roll happens again");
  // An acceptance does not block the next proposal in the same tick.
  const next = S.persuade(g, mara, S.makeProposal("stance", { stance: "follow" }), () => 0);
  assert.equal(next.outcome, "accept");
});

test("#168 a refused join offer cannot be re-rolled in the same tick either", () => {
  const g = party([]);
  newcomer(g);
  const first = S.offerJoin(g, () => 0.999);
  assert.equal(first.outcome, "refuse");
  const bond = g.newcomer.rel.bond;
  const again = S.offerJoin(g, () => 0);
  assert.equal(again.outcome, "wait", "Offer again in the same tick does not re-roll");
  assert.equal(g.newcomer.rel.bond, bond, "and costs no more relation");
  assert.ok(g.newcomer, "they are still waiting");
  g.time += 1;
  assert.equal(S.offerJoin(g, () => 0).outcome, "accept", "a tick later the offer lands");
});

test("#168 askWaitAt survives a save and defaults on old saves", () => {
  const g = party();
  S.persuade(g, g.actors[1], S.makeProposal("split"), () => 0.999);
  const saved = JSON.parse(JSON.stringify(g));
  const loaded = S.cleanState(saved, world);
  assert.equal(loaded.actors[1].askWaitAt, g.time, "the wait is saved");
  assert.equal(S.persuade(loaded, loaded.actors[1], S.makeProposal("rest"), () => 0).outcome, "wait",
    "reloading does not reset the same-tick guard");
  const old = JSON.parse(JSON.stringify(party()));
  for (const a of old.actors) delete a.askWaitAt; // pre-#168 save
  const fromOld = S.cleanState(old, world);
  assert.equal(fromOld.actors[1].askWaitAt, null, "old saves default to no wait");
  const junk = JSON.parse(JSON.stringify(party()));
  junk.actors[1].askWaitAt = "soon";
  assert.equal(S.cleanState(junk, world).actors[1].askWaitAt, null, "junk askWaitAt is dropped");
});

test("#169 accepting a join counter brings them in on their terms", () => {
  const g = party([]);
  newcomer(g);
  // A mid roll counters; a healthy newcomer counters with camp-at-the-edge.
  let counter = null;
  for (let r = 0.05; r < 1 && !counter; r += 0.05) {
    const h = party([]); newcomer(h);
    const res = S.offerJoin(h, () => r);
    if (res.outcome === "counter") { counter = res.counter; Object.assign(g, h); }
  }
  assert.ok(counter, "some roll counters the join offer");
  assert.equal(counter.kind, "join");
  const res = S.acceptJoinCounter(g, counter);
  assert.equal(res.outcome, "accept");
  assert.equal(g.newcomer, null, "no longer waiting outside");
  assert.equal(g.actors.length, 2, "they joined");
  assert.equal(res.actor.char.name, "Ivo");
  assert.equal(res.actor.stance, "guard", "camp at the edge first: they guard, not follow");
});

test("#169 a need-first join counter is applied as their first order", () => {
  const g = party([]);
  newcomer(g, { kind: "wreck" }); // wreck survivors arrive hungry
  const res = S.acceptJoinCounter(g, S.makeProposal("feed"));
  assert.equal(res.outcome, "accept");
  assert.equal(res.actor.order?.kind, "feed", "eat first, as countered");
  assert.equal(S.acceptJoinCounter(g, S.makeProposal("feed")).outcome, "none",
    "nobody waiting, nothing to accept");
  const full = party([{ name: "Mara" }, { name: "Sana" }]);
  newcomer(full);
  assert.equal(S.acceptJoinCounter(full, S.makeProposal("join", { risk: 0.1 })).outcome, "full",
    "the living cap still applies");
  assert.ok(full.newcomer, "they keep waiting when there is no room");
});
