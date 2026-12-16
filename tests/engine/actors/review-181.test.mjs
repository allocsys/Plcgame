import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";

// Regression tests for the bugs found reviewing #181.
const world = { rows: ["FFFFFFFF", "FFFFFFFF", "GGGGGGGG", "WWWWWWWW"], start: [1, 1], seed: 1 };
function party(score, rel, comps = [{ name: "Mara", bg: "hunter" }]) {
  const g = S.newGame(world, { name: "Hero", bg: "castaway" }, comps);
  g.time = 48; g.conduct.score = score;
  if (rel) g.actors[1].rel = { together: 0, meals: 0, ...rel };
  return g;
}
const angry = { bond: 20, respect: 25, grievance: 60 };

// Raft helpers, as in raft-party.test.mjs.
const world0 = S.genWorld(7);
const shore = (() => { for (let y = 0; y < world0.rows.length; y++)
  for (let x = 0; x < world0.rows[0].length; x++)
    if (S.tile(world0, x, y) === "S") return [x, y]; })();
function raftParty(specs, weather) {
  let seed = 1;
  while (S.weatherOfDay(seed, 4) !== weather) seed++;
  const w = S.genWorld(seed);
  const g = S.newGame(w, { name: "Hero", bg: "castaway" }, specs);
  g.time = 3 * 24 + 6;
  for (const a of g.actors) { a.x = shore[0]; a.y = shore[1]; }
  g.raft = { x: shore[0], y: shore[1], hull: 100, size: 1 };
  return { world: w, g };
}
const rolls = list => () => list.length ? list.shift() : 0.5;

test("raft refusal cannot be re-rolled: the same ask at the same tick gets the same answer", () => {
  const { world: w, g } = raftParty([{ name: "Mara", bg: "hunter" }], "storm");
  g.actors[1].char.traits = ["cautious"];
  g.actors[1].rel = { bond: 10, respect: 20, grievance: 70, together: 0, meals: 0 };
  g.conduct.score = 15;
  const first = S.doAct(g, w, "launch", () => 0.5, { boarded: [0, 1] });
  assert.equal(first.ok, false); assert.match(first.msg, /Mara refuses to sail/);
  const rel = { ...g.actors[1].rel }, log = g.partyLog.length;
  for (let i = 0; i < 5; i++) {
    const again = S.doAct(g, w, "launch", () => 0, { boarded: [0, 1] }); // a roll that would accept
    assert.equal(again.ok, false, "pressing Launch again does not work");
    assert.equal(again.msg, first.msg);
  }
  assert.deepEqual(g.actors[1].rel, rel, "and costs no more bond or grievance");
  assert.equal(g.partyLog.length, log, "nor logs more refusals");
  assert.ok(g.raft);
  // A different ask (fewer supplies) is a new question.
  const other = S.planRaftLaunch(g, { boarded: [0, 1], supplies: 2 }, () => 0);
  assert.equal(other.ok, true, other.msg);
  // And once time passes, she is asked afresh.
  g.time += 1;
  assert.equal(S.planRaftLaunch(g, { boarded: [0, 1] }, () => 0).ok, true);
});

test("confront: a failed press cannot be repeated in the same tick", () => {
  const g = party(15, angry);
  S.dailyExtremes(g, () => 0.5);
  assert.equal(S.resolveCrisis(g, "confront", () => 0.99).outcome, "worse");
  const rel = { ...g.actors[1].rel }, until = g.crisis.until;
  for (let i = 0; i < 5; i++) {
    const again = S.resolveCrisis(g, "confront", () => 0);
    assert.equal(again.ok, false);
    assert.match(again.msg, /Give it time/);
  }
  assert.deepEqual(g.actors[1].rel, rel, "no stacked cost");
  assert.equal(g.crisis.until, until);
  // The seeded path (no rng) is guarded too, and time lifts the guard.
  const h = party(15, angry);
  S.dailyExtremes(h, () => 0.5);
  h.actors[1].rel = { ...h.actors[1].rel, bond: 5, grievance: 90 };
  while (S.resolveCrisis(h, "confront").outcome !== "worse") h.time++;
  const bond = h.actors[1].rel.bond;
  assert.equal(S.resolveCrisis(h, "confront").ok, false);
  assert.equal(h.actors[1].rel.bond, bond);
  h.time++;
  assert.ok(S.resolveCrisis(h, "confront", () => 0.99).ok, "a later tick may try again");
  // The guard survives a save.
  const raw = JSON.parse(JSON.stringify(g));
  assert.equal(S.cleanState(raw, world).crisis.triedAt, g.time);
});

test("share: giving nothing never counts, even after a theft", () => {
  const g = party(25, { bond: 30, respect: 35, grievance: 50 });
  g.inv.salted = 5; g.inv.rope = 2; g.water = { clean: 3, dirty: 0, risk: 0 }; g.inv.pot = 1;
  S.dailyExtremes(g, () => 0.5);
  g.time = g.crisis.until;
  S.expireCrisis(g, () => 0.5);
  assert.equal(g.crisis.stage, "done");
  for (const k of Object.keys(g.inv)) g.inv[k] = 0;
  g.water = { clean: 0, dirty: 0, risk: 0 };
  const rel = { ...g.actors[1].rel }, score = S.conductOf(g);
  const res = S.resolveCrisis(g, "share", () => 0.5);
  assert.equal(res.ok, false); assert.match(res.msg, /no food or clean water/);
  assert.deepEqual(g.actors[1].rel, rel, "no grievance relief for nothing");
  assert.equal(S.conductOf(g), score);
  assert.equal(g.crisis.stage, "done", "the crisis is still open");
});

test("double loss at sea: nobody doomed is promoted, and \"You die\" prints once", () => {
  const { world: w, g } = raftParty([{ name: "Mara", bg: "hunter" }, { name: "Ivo", bg: "fisher" }], "storm");
  for (const a of g.actors.slice(1)) a.rel = { bond: 90, respect: 80, grievance: 0, together: 0, meals: 0 };
  g.conduct.score = 85;
  // Consent accepts, voyage fails, then hero and Mara are both lost.
  const ev = S.doAct(g, w, "launch", rolls([0, 0.99, 0, 0]), { boarded: [0, 1] });
  assert.equal(ev.ok, false);
  assert.match(ev.msg, /sea takes Hero and Mara/);
  assert.equal(g.over, false, "Ivo is ashore and carries on");
  assert.equal(g.char.name, "Ivo", "the companion left ashore takes over, not one who is drowning");
  const text = [ev.msg, ...(ev.notes || [])].join(" ");
  assert.equal((text.match(/You die/g) || []).length, 1, text);
  assert.equal(g.actors.filter(a => a.deathCause === "lost at sea").length, 2);
});
