import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import T from "../../../engine/story/turn.js";
import Hud from "../../../engine/story/hud.js";

// A dry ship day and the rocks to signal from, like the golden rescue.
function setup(partySpecs) {
  let seed = 1, day = 3;
  outer: for (; seed < 500; seed++) for (day = 3; day < 60; day++)
    if (S.shipDay(seed, day) && !["rain", "storm", "thunder"].includes(S.weatherOfDay(seed, day))) break outer;
  const world = S.genWorld(seed);
  const rocks = (() => { for (let y = 0; y < world.rows.length; y++)
    for (let x = 0; x < world.rows[0].length; x++) if (world.rows[y][x] === "R") return [x, y]; })();
  const g = S.newGame(world, { name: "Hero", bg: "castaway" }, partySpecs);
  for (const a of g.actors) { a.x = rocks[0]; a.y = rocks[1]; a.inv.wood = 20; }
  g.time = (day - 1) * 24 + 6; g.signalDays = [day - 4, day - 2];
  return { world, g, rocks, day };
}
const duo = () => setup([{ name: "Mara", bg: "hunter" }]);
const trio = () => setup([{ name: "Mara", bg: "hunter" }, { name: "Ivo", bg: "fisher" }]);

test("companion-lit signal counts, and the third opens a boat window instead of ending a party game", () => {
  const { world, g } = trio();
  const ev = S.doAct(S.actorView(g, 1), world, "signal", () => 0.99); // Mara lights it; room roll: not full
  assert.ok(ev.ok, ev.msg);
  assert.equal(g.signalDays.length, 3, "a companion's signal counts like the hero's");
  assert.equal(g.over, false, "the party game does not end on the spot");
  assert.equal(g.rescue.room, 2, "room for all but one (seeded roll)");
  assert.ok(g.rescue.until > g.time);
  assert.match(ev.msg, /room for 2 of 3/);
  assert.ok(g.partyLog.some(e => e.kind === "signal") && g.partyLog.some(e => e.kind === "rescue"));
  // Ordered to signal, a companion travels to the rocks (planner approach).
  const { world: w2, g: g2, rocks } = duo();
  g2.actors[1].x = g2.actors[0].x = rocks[0]; g2.actors[1].y = g2.actors[0].y = rocks[1];
  const cand = S.candidatesFor(g2, g2.actors[1], w2);
  assert.ok(Array.isArray(cand));
  const job = (() => { g2.actors[1].order = { kind: "do", act: "signal", to: null, at: g2.time };
    return S.candidatesFor(g2, g2.actors[1], w2).find(c => c.act === "signal"); })();
  assert.ok(job && job.x === rocks[0] && job.y === rocks[1], "ordered signal targets the rocks");
});

test("boarding: hero leaves someone behind at conduct/bond cost; ending names them", () => {
  const { world, g } = trio();
  S.doAct(g, world, "signal", () => 0.99);
  const bondBefore = g.actors[2].rel.bond, scoreBefore = S.conductOf(g);
  const res = S.boardRescue(g, [g.actors[0].id, g.actors[1].id]);
  assert.ok(res.ok, res.msg);
  assert.equal(g.over, true); assert.equal(g.escaped, true);
  assert.equal(g.actors[1].fate, "rescued");
  assert.ok(S.conductOf(g) < scoreBefore, "leaving Ivo costs conduct");
  assert.ok(g.actors[2].rel.bond < bondBefore && g.actors[2].rel.grievance > 0, "and bond/grievance");
  assert.match(T.endText(g), /Mara boarded with you/);
  assert.match(T.endText(g), /Ivo was left behind/);
  assert.ok(g.partyLog.some(e => e.kind === "left" && /Ivo/.test(e.text)));
});

test("boarding: hero stays, companions sail, game goes on and needs another signal", () => {
  const { world, g } = trio();
  S.doAct(g, world, "signal", () => 0.99);
  const res = S.boardRescue(g, [g.actors[1].id, g.actors[2].id]);
  assert.ok(res.ok, res.msg);
  assert.equal(g.over, false); assert.equal(g.escaped, false);
  assert.equal(S.partySize(g), 1, "the rescued no longer draw on the island");
  assert.equal(g.signalDays.length, 2, "one more seen signal for the hero");
  assert.equal(S.conductLabel(g) === "tyrannical", false);
  const back = S.cleanState(JSON.parse(JSON.stringify(g)), world);
  assert.equal(back.actors[1].fate, "rescued", "fate survives a save");
  assert.equal(S.partySize(back), 1);
});

test("boarding rules: room, gathering point, waving off and the window expiring", () => {
  const { world, g } = trio();
  S.doAct(g, world, "signal", () => 0.99); // room 2
  assert.equal(S.boardRescue(g, [0, 1, 2]).ok, false, "over room refused");
  g.actors[2].x += 10;
  assert.match(S.boardRescue(g, [0, 2]).msg, /not at the signal point/);
  const waved = S.dismissRescue(g);
  assert.match(waved, /wave the boat off/);
  assert.equal(g.rescue, null); assert.equal(g.signalDays.length, 2);
  // Expiry: reopen and let the window run out in ticks.
  g.signalDays = [g.signalDays[0], g.signalDays[1]];
  S.openRescue(g, "signal", g.x, g.y, () => 0.99);
  g.time = g.rescue.until;
  const notes = S.tick(g, "wait", () => 0.99, world);
  assert.equal(g.rescue, null);
  assert.ok(notes.some(n => /boat waited/.test(n)), notes.join(" | "));
});

test("lone hero rescue is instant and unchanged; raft seam and lost-at-sea takeover", () => {
  const { world, g } = setup([]);
  const ev = S.doAct(g, world, "signal", () => 0.99);
  assert.ok(ev.ok && g.escaped && g.over && !g.rescue);
  assert.match(ev.msg, /You are rescued!/);
  const { world: w2, g: g2 } = duo();
  g2.raft = { x: g2.x, y: g2.y, hull: 100, size: 1 };
  assert.deepEqual(S.raftBoarding(g2), { capacity: 2, boarded: [0, 1], left: [] },
    "M2: a base raft has room for the duo");
  // Hero lost at sea beside a companion: control passes, raft gone.
  const shore = (() => { for (let y = 0; y < w2.rows.length; y++)
    for (let x = 0; x < w2.rows[0].length; x++) if (S.tile(w2, x, y) === "S") return [x, y]; })();
  for (const a of g2.actors) { a.x = shore[0]; a.y = shore[1]; }
  g2.raft = { x: shore[0], y: shore[1], hull: 100 };
  const rolls = [0, 0.99, 0, 0.99]; // Mara consents, voyage fails, hero lost, Mara washed back
  const lost = S.doAct(g2, w2, "launch", () => rolls.length ? rolls.shift() : 0.5);
  assert.equal(lost.ok, false);
  assert.equal(g2.over, false, "Mara carries on");
  assert.equal(g2.char.name, "Mara", "washed back, she takes over");
  assert.equal(g2.raft.hull, 65, "the raft is battered, not gone, when someone washes back");
  assert.ok(g2.actors.some(a => a.deathCause === "lost at sea"));
});

test("death end-to-end: grave, grief, takeover sheet/strip, game over only when none live", () => {
  const world = { rows: ["FFFFFFFF", "FFFFFFFF", "GGGGGGGG", "WWWWWWWW"], start: [1, 1], seed: 1 };
  const g = S.newGame(world, { name: "Hero" }, [{ name: "Mara" }, { name: "Ivo" }]);
  g.actors[2].inv.wood = 5;
  Object.assign(g.actors[2], { hp: 1, thirst: 0, hunger: 90, warmth: 90 });
  const notes = S.tick(g, "work", () => 0.99, world);
  assert.equal(g.over, false);
  assert.ok(notes.some(n => n.startsWith("Ivo: dies:")), notes.join(" | "));
  const grave = g.camps.find(c => c.who === "Ivo");
  assert.ok(grave && grave.loot.inv.wood === 5, "grave with their pack as loot");
  assert.ok(g.actors[0].effects.some(e => e.kind === "homesick"), "survivors grieve");
  assert.ok(g.partyLog.some(e => e.kind === "death" && /Ivo/.test(e.text)));
  // Hero dies: Mara takes over; HUD party/strip read her as hero.
  Object.assign(g.actors[0], { hp: 1, thirst: 0, hunger: 90, warmth: 90 });
  S.tick(g, "work", () => 0.99, world);
  assert.equal(g.over, false); assert.equal(g.char.name, "Mara");
  const hud = Hud.party(g);
  assert.equal(hud.actors[0].name, "Mara"); assert.equal(hud.actors[0].hero, true);
  assert.ok(g.partyLog.some(e => e.kind === "takeover"));
  // Last one dies: game over, permadeath locks only now.
  Object.assign(g.actors[0], { hp: 1, thirst: 0, hunger: 90, warmth: 90 });
  S.tick(g, "work", () => 0.99, world);
  assert.equal(g.over, true);
  assert.equal(T.isLocked({ mode: "permadeath", g }), true);
  assert.match(T.endText(g, "permadeath"), /party is gone for good/);
  assert.match(T.journalOf({ g, log: [] }).join(" "), /Ivo died of thirst/);
});

test("hero-caused companion death costs conduct; necessity and plain loss do not", () => {
  const world = { rows: ["FFFFFFFF", "FFFFFFFF", "GGGGGGGG", "WWWWWWWW"], start: [1, 1], seed: 1 };
  const g = S.newGame(world, { name: "Hero" }, [{ name: "Mara" }, { name: "Ivo" }]);
  g.ration = "heroFirst"; g.actors[0].hunger = 90;
  Object.assign(g.actors[2], { hp: 1, hunger: 0, thirst: 90, warmth: 90 });
  const score = S.conductOf(g), bond = g.actors[1].rel.bond;
  S.tick(g, "work", () => 0.99, world);
  assert.ok(S.conductOf(g) < score, "starved under hero-first: blamed");
  assert.ok(g.actors[1].rel.grievance > 0 && g.actors[1].rel.bond < bond);
  const h = S.newGame(world, { name: "Hero" }, [{ name: "Mara" }, { name: "Ivo" }]);
  Object.assign(h.actors[2], { hp: 1, hunger: 0, thirst: 90, warmth: 90 });
  const hScore = S.conductOf(h);
  S.tick(h, "work", () => 0.99, world);
  assert.equal(S.conductOf(h), hScore, "equal rations: grief, not blame");
});

test("permadeath: hero death beside a companion does not lock; the party run continues", () => {
  const world = { rows: ["FFFFFFFF", "FFFFFFFF", "GGGGGGGG", "WWWWWWWW"], start: [1, 1], seed: 1 };
  const g = S.newGame(world, { name: "Hero" }, [{ name: "Mara" }]);
  Object.assign(g.actors[0], { hp: 1, thirst: 0, hunger: 90, warmth: 90 });
  S.tick(g, "work", () => 0.99, world);
  assert.equal(g.char.name, "Mara");
  assert.equal(T.isLocked({ mode: "permadeath", g }), false, "party permadeath: not locked while Mara lives");
  assert.equal(g.actors[1].deathCause, "died of thirst", "the dead stay dead");
});
