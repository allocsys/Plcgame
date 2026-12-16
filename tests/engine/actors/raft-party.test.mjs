import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import T from "../../../engine/story/turn.js";
import I from "../../../engine/planning/intent.js";

// A shore tile and a party standing on it, raft ready. Weather is picked by
// scanning seeds for the wanted sky on day 4, like the items-flow tests.
const world0 = S.genWorld(7);
const shore = (() => { for (let y = 0; y < world0.rows.length; y++)
  for (let x = 0; x < world0.rows[0].length; x++)
    if (S.tile(world0, x, y) === "S") return [x, y]; })();
function party(specs, weather = "clear", size = 1) {
  let seed = 1;
  while (S.weatherOfDay(seed, 4) !== weather) seed++;
  const world = S.genWorld(seed);
  const g = S.newGame(world, { name: "Hero", bg: "castaway" }, specs);
  g.time = 3 * 24 + 6;
  for (const a of g.actors) { a.x = shore[0]; a.y = shore[1]; }
  g.raft = { x: shore[0], y: shore[1], hull: 100, size };
  return { world, g };
}
const trio = (weather, size) => party([{ name: "Mara", bg: "hunter" }, { name: "Ivo", bg: "fisher" }], weather, size);
const duo = (weather, size) => party([{ name: "Mara", bg: "hunter" }], weather, size);
const rolls = list => () => list.length ? list.shift() : 0.5;

test("raft capacity: base room for two, enlarge for three, old saves load base", () => {
  const { world, g } = trio("clear", 1);
  assert.equal(S.raftCapacity(g), 2);
  assert.deepEqual(S.raftBoarding(g, [0, 1]), { capacity: 2, boarded: [0, 1], left: [2] });
  // Ambiguous default launch refuses and asks for the choice, spending nothing.
  const t0 = g.time;
  const amb = S.doAct(g, world, "launch", () => 0);
  assert.equal(amb.ok, false); assert.match(amb.msg, /room for 2 of 3.*Choose who boards/);
  assert.equal(g.time, t0); assert.ok(g.raft);
  // Enlarge: 2 parts + rope at a sound raft.
  Object.assign(g.inv, { raftpart: 2, rope: 1 });
  assert.ok(S.doAct(g, world, "enlarge", () => 0.5).ok);
  assert.equal(g.raft.size, 2); assert.equal(S.raftCapacity(g), 3);
  assert.equal(g.inv.raftpart, 0); assert.equal(g.inv.rope, 0);
  assert.match(S.doAct(g, world, "enlarge", () => 0.5).msg, /already has room for three/);
  // Old save: raft without size, actor without fateAt.
  const raw = JSON.parse(JSON.stringify(g));
  delete raw.raft.size; for (const a of raw.actors) delete a.fateAt;
  const back = S.cleanState(raw, world);
  assert.equal(back.raft.size, 1); assert.equal(S.raftCapacity(back), 2);
  assert.equal(back.actors[1].fateAt, null);
  assert.deepEqual(I.parse("enlarge the raft").steps, [{ act: "enlarge" }]);
  assert.deepEqual(S.sanitizePlan({ steps: [{ act: "launch", boarded: [0, 2, 2, 9], supplies: 2 }] }, world).steps,
    [{ act: "launch", boarded: [0, 2, 9], supplies: 2 }], "boarded/supplies survive sanitizing, bounded");
});

test("departure choice: hero sails, one stays at conduct cost; ending names both", () => {
  const { world, g } = trio("calm", 1);
  g.actors[0].inv.salted = 4; g.actors[0].water = { clean: 4, dirty: 0, risk: 0 };
  g.actors[2].inv.salted = 3; // Ivo's supplies stay with Ivo
  const score = S.conductOf(g);
  const ev = S.doAct(g, world, "launch", rolls([0, 0]), { boarded: [0, 1], supplies: 4 });
  assert.ok(ev.ok, ev.msg);
  assert.equal(g.over, true); assert.equal(g.escaped, true); assert.equal(g.raft, null);
  assert.equal(g.actors[1].fate, "rescued");
  assert.equal(g.actors[2].fate, null);
  assert.equal(g.actors[2].inv.salted, 3, "the stayed pack is untouched");
  assert.ok(S.conductOf(g) < score, "leaving Ivo costs conduct");
  assert.ok(g.actors[2].rel.grievance > 0);
  assert.match(T.endText(g), /Mara boarded with you/);
  assert.match(T.endText(g), /Ivo was left behind/);
  assert.ok(g.partyLog.some(e => e.kind === "left" && /Ivo/.test(e.text)));
});

test("departure choice: hero stays, companions sail, game goes on; supplies cap honoured", () => {
  const { world, g } = trio("calm", 1);
  g.actors[1].inv.salted = 4; g.actors[2].inv.salted = 4;
  const ev = S.doAct(g, world, "launch", rolls([0, 0, 0]), { boarded: [1, 2], supplies: 2 });
  assert.ok(ev.ok, ev.msg);
  assert.equal(g.over, false); assert.equal(g.raft, null);
  assert.equal(S.partySize(g), 1);
  assert.equal(g.actors[1].inv.salted + g.actors[2].inv.salted, 6, "only the capped 2 portions went aboard");
  assert.match(ev.msg, /Mara and Ivo sail away/);
  assert.ok(S.conductOf(g) > 50, "sending them first is credited");
});

test("consent: storm refusal holds the launch; bond and conduct earn a storm sailing", () => {
  const { world, g } = duo("storm", 1);
  g.actors[1].char.traits = ["cautious"];
  g.actors[1].rel = { bond: 20, respect: 20, grievance: 50, together: 0, meals: 0 };
  g.conduct.score = 15;
  const t0 = g.time;
  const ev = S.doAct(g, world, "launch", () => 0.5, { boarded: [0, 1] });
  assert.equal(ev.ok, false); assert.match(ev.msg, /Mara refuses to sail/);
  assert.equal(g.time, t0, "no time spent"); assert.ok(g.raft);
  assert.ok(g.partyLog.some(e => e.kind === "refuse" && /refused to sail/.test(e.text)));
  // Same storm, devoted companion and a selfless hero: she sails.
  const h = duo("storm", 1);
  h.g.actors[1].char.traits = ["loyal"];
  h.g.actors[1].rel = { bond: 90, respect: 80, grievance: 0, together: 0, meals: 0 };
  h.g.conduct.score = 85;
  assert.ok(S.crisisLoyalty(h.g, h.g.actors[1]) > 0);
  const plan = S.planRaftLaunch(h.g, { boarded: [0, 1] }, () => 0.5);
  assert.ok(plan.ok, plan.msg);
  assert.ok(plan.odds < 0.2, "it really is a foul sea: " + plan.odds);
});

test("refuses to be left: devoted companion climbs aboard; devoted will not sail without the hero", () => {
  const { world, g } = trio("calm", 2);
  g.actors[2].rel = { bond: 90, respect: 80, grievance: 0, together: 0, meals: 0 };
  const ev = S.doAct(g, world, "launch", rolls([0, 0, 0]), { boarded: [0, 1] });
  assert.ok(ev.ok, ev.msg);
  assert.equal(g.actors[2].fate, "rescued", "Ivo would not be left and there was room");
  assert.ok(ev.notes.some(n => /will not be left behind/.test(n)));
  const h = duo("calm", 1);
  h.g.actors[1].rel = { bond: 90, respect: 80, grievance: 0, together: 0, meals: 0 };
  const plan = S.planRaftLaunch(h.g, { boarded: [1] }, () => 0.5);
  assert.equal(plan.ok, false);
  assert.match(plan.msg, /refuses to sail.*will not leave the hero/);
});

test("voyage outcomes per actor: one lost, one washed back, ashore companion takes over", () => {
  const { world, g } = trio("storm", 1);
  for (const a of g.actors.slice(1)) a.rel = { bond: 90, respect: 80, grievance: 0, together: 0, meals: 0 };
  g.conduct.score = 85;
  // Consent rolls accept, voyage fails, hero lost, Mara washed back.
  const ev = S.doAct(g, world, "launch", rolls([0, 0.99, 0, 0.99]), { boarded: [0, 1] });
  assert.equal(ev.ok, false);
  assert.equal(g.over, false, "Ivo ashore carries on");
  assert.equal(g.char.name, "Mara", "first living companion in fixed order takes over");
  assert.ok(g.actors.some(a => a.char.name === "Hero" && a.deathCause === "lost at sea"));
  const mara = g.actors.find(a => a.char.name === "Mara");
  assert.ok(mara.hp > 0 && mara.injury >= 1 && mara.wet === 100, "washed back hurt and soaked");
  assert.equal(g.raft.hull, 65, "raft battered but afloat");
  assert.match(ev.msg, /sea takes Hero/);
  assert.match(ev.msg, /throws Mara back/);
});

test("lone hero launch is the old launch: odds, supplies, words", () => {
  const { world, g } = party([], "clear", 1);
  Object.assign(g.inv, { salted: 4, pot: 1 });
  g.water = { clean: 4, dirty: 0, risk: 0 };
  const odds = S.raftOdds(g);
  assert.ok(Math.abs(odds - (0.45 + 0.24)) < 1e-9, "base raft, lone load: old formula");
  const ev = S.doAct(g, world, "launch", () => 0);
  assert.ok(ev.ok);
  assert.equal(ev.msg, "You push the raft out through the surf and sail. Days later, a ship's lookout spots your sail. You are rescued!");
  assert.equal(g.inv.salted, 0); assert.equal(g.water.clean, 0);
  assert.deepEqual(g.partyLog, [], "lone play keeps an empty party log");
});
