import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import T from "../../../engine/story/turn.js";

const world = { rows: ["FFFFFFFF", "FFFFFFFF", "GGGGGGGG", "WWWWWWWW"], start: [1, 1], seed: 1 };
const party = n => S.newGame(world, { name: "Hero", bg: "castaway" },
  [{ name: "Mara", bg: "hunter" }, { name: "Ivo", bg: "fisher" }, { name: "Extra", bg: "office" }].slice(0, n - 1));

test("actors: hero is actors[0], mirrored on the root; party is capped at 3", () => {
  const g = party(3);
  assert.equal(g.actors.length, 3, "a fourth companion is refused at creation");
  assert.equal(S.heroOf(g), g.actors[0]);
  assert.equal(g.inv, g.actors[0].inv, "root pack is the hero's pack, not a copy");
  g.hunger = 42; assert.equal(g.actors[0].hunger, 42, "root writes land on the hero");
  Object.assign(g, { thirst: 33 }); assert.equal(g.actors[0].thirst, 33);
  assert.equal(g.actors[1].hunger, 80, "companions start with their own needs");
  assert.notEqual(g.actors[1].inv, g.actors[0].inv, "each actor has their own pack");
  assert.deepEqual(g.actors.map(a => a.id), [0, 1, 2]);
  assert.equal(S.partySize(g), 3);
  g.actors[2].hp = 0; assert.equal(S.partySize(g), 2, "the dead do not draw on stocks");
  // Living cap (C3b decision): a death frees a slot; the dead stay in actors[].
  assert.ok(S.addActor(g, S.makeActor({ name: "New" }, 1, 1)), "a death frees a party slot");
  assert.equal(g.actors.length, 4); assert.equal(S.partySize(g), 3);
  assert.equal(S.addActor(g, S.makeActor({}, 1, 1)), null, "addActor respects the living cap");
});

test("actors: a companion view writes personal fields to the actor, shared to the state", () => {
  const g = party(2), v = S.actorView(g, 1);
  v.x = 3; v.inv.wood = 5; v.hunger = 10;
  assert.equal(g.actors[1].x, 3); assert.equal(g.actors[1].inv.wood, 5); assert.equal(g.actors[1].hunger, 10);
  assert.equal(g.x, 1, "hero position untouched"); assert.equal(g.inv.wood, 0, "hero pack untouched");
  v.fires = [{ x: 1, y: 1, until: 99 }]; v.time = 7;
  assert.equal(g.fires.length, 1, "fires are shared"); assert.equal(g.time, 7, "the clock is shared");
  assert.equal(S.actorView(g, 0), g, "the hero's view is the state itself");
  // The same act logic runs per actor: Mara chops into her own pack, off the shared stock.
  const ev = S.doAct(v, world, "chop", () => 0.5);
  assert.ok(ev.ok, ev.msg);
  assert.ok(g.actors[1].inv.wood > 5, "haul lands in the companion's pack");
  assert.equal(g.inv.wood, 0);
  assert.ok(S.usedAt(g, "chop", 3, 1) > 0, "the tile stock is shared");
});

test("actors: tick advances the shared clock once and every living actor's needs", () => {
  const g = party(3);
  g.actors[2].hp = 0; // dead: no tick, no drain
  const before = g.actors.map(a => a.hunger);
  S.tick(g, "work", () => 0.99, world);
  assert.equal(g.time, 1, "one tick of shared time, not one per actor");
  assert.ok(g.actors[0].hunger < before[0] && g.actors[1].hunger < before[1], "hero and companion both get hungry");
  assert.equal(g.actors[2].hunger, before[2], "the dead do not");
});

test("actors: companion death is not game over; hero death hands over control", () => {
  const g = party(2);
  Object.assign(g.actors[1], { hp: 1, thirst: 0, hunger: 90, warmth: 90 });
  const notes = S.tick(g, "work", () => 0.99, world);
  assert.equal(g.actors[1].hp, 0);
  assert.equal(g.actors[1].deathCause, "died of thirst");
  assert.equal(g.over, false, "the hero plays on");
  assert.ok(notes.some(n => n.startsWith("Mara dies:")), notes.join(" | "));

  const h = party(2);
  Object.assign(h.actors[0], { hp: 1, thirst: 0, hunger: 90, warmth: 90 });
  const hn = S.tick(h, "work", () => 0.99, world);
  assert.equal(h.over, false, "a living companion carries on");
  assert.equal(h.char.name, "Mara", "control passes to the companion");
  assert.equal(h.actors[1].deathCause, "died of thirst", "the dead hero stays in the party, dead");
  assert.ok(hn.some(n => n.includes("carries on")), hn.join(" | "));

  const lone = party(1);
  Object.assign(lone.actors[0], { hp: 1, thirst: 0, hunger: 90, warmth: 90 });
  S.tick(lone, "work", () => 0.99, world);
  assert.equal(lone.over, true, "nobody left is game over, as before");
  assert.equal(lone.cause, "died of thirst");
});

test("actors: old flat v7 save migrates to one actor and plays identically", () => {
  const save = T.fresh(42, { bg: "hunter" });
  save.g.time = 50; save.g.inv.wood = 7; save.g.hunger = 61; save.g.xp.hunting = 123;
  const flat = JSON.parse(JSON.stringify(save));
  flat.v = 7;
  flat.g = { ...flat.g, ...flat.g.actors[0] }; delete flat.g.actors; delete flat.g.id; delete flat.g.deathCause;
  const back = T.cleanSave(flat);
  assert.equal(back.v, 8);
  assert.equal(back.g.actors.length, 1);
  assert.equal(back.g.inv.wood, 7); assert.equal(back.g.hunger, 61); assert.equal(back.g.xp.hunting, 123);
  assert.equal(back.g.time, 50);
  // Identical play: the migrated hero and a fresh equivalent chop the same.
  outer: for (let y = 0; y < back.world.rows.length; y++) for (let x = 0; x < back.world.rows[0].length; x++)
    if (S.tile(back.world, x, y) === "F") { back.g.x = x; back.g.y = y; break outer; }
  const a = S.doAct(back.g, back.world, "chop", () => 0.5);
  assert.ok(a.ok, a.msg); assert.ok(back.g.inv.wood > 7);
  // cleanState alone also accepts the flat shape (no migration step needed).
  const direct = S.cleanState(flat.g, back.world);
  assert.equal(direct.actors.length, 1); assert.equal(direct.inv.wood, 7);
});

test("actors: cleanState validates the party (cap, junk, ids, clamps, promotion)", () => {
  const g = party(3), raw = JSON.parse(JSON.stringify(g));
  raw.actors.push({ ...raw.actors[0], id: 9 }, "junk", null);
  raw.actors[1].hunger = 9999; raw.actors[1].x = 999; raw.actors[2].id = raw.actors[1].id;
  const c = S.cleanState(raw, world);
  assert.equal(c.actors.length, 3, "capped at PARTY_CAP, junk dropped");
  assert.equal(c.actors[1].hunger, 100, "needs clamped per actor");
  assert.deepEqual([c.actors[1].x, c.actors[1].y], [1, 1], "off-map companion returns to the start");
  assert.deepEqual(c.actors.map(a => a.id), [0, 1, 2], "duplicate ids renumbered in party order");
  const dead = JSON.parse(JSON.stringify(party(2)));
  dead.actors[0].hp = 0;
  const promoted = S.cleanState(dead, world);
  assert.equal(promoted.char.name, "Mara", "a hero saved dead hands over on load");
  assert.equal(promoted.over, false);
  // Serialized state carries personal fields once, inside actors[].
  const text = JSON.stringify(party(2)), parsed = JSON.parse(text);
  assert.equal(parsed.inv, undefined); assert.equal(parsed.actors.length, 2);
  assert.deepEqual(S.cleanState(parsed, world).actors.map(a => a.char.name), ["Hero", "Mara"]);
});

test("balance: stock capacity and regrowth scale with the living party", () => {
  for (const [n, capMul, backMul] of [[1, 1, 1], [2, 2, 1.75], [3, 3, 2.5]]) {
    const g = party(n);
    for (const act of Object.keys(S.STOCKS)) {
      assert.equal(S.stockCap(g, act), S.STOCKS[act].cap * capMul, `${act} cap x${capMul} at party ${n}`);
      assert.ok(Math.abs(S.stockBack(g, act) - S.STOCKS[act].back / backMul) < 1e-9, `${act} regrowth x${backMul} at party ${n}`);
      // Per-capita sustainable draw stays within [0.8, 1] of lone-hero: neither impossible nor trivial.
      const perCapita = backMul / n;
      assert.ok(perCapita >= 0.8 && perCapita <= 1, `per-capita draw ${perCapita} at party ${n}`);
    }
  }
  // Behaviour: a tile feeds the whole party before it is spent, then regrows at the scaled rate.
  const g = party(3);
  for (let i = 0; i < S.STOCKS.forage.cap * 3; i++) S.take(g, "forage");
  assert.ok(S.spent(g, "forage", g.x, g.y), "spent after cap x party takes");
  g.time += S.stockBack(g, "forage");
  assert.equal(S.spent(g, "forage", g.x, g.y), false, "one unit back after the scaled regrowth time");
  const lone = party(1);
  for (let i = 0; i < S.STOCKS.forage.cap; i++) S.take(lone, "forage");
  assert.ok(S.spent(lone, "forage", lone.x, lone.y), "lone hero: the old cap, unchanged");
});

test("balance: haul is per actor, so total haul scales with who works", () => {
  const g = party(3);
  for (const a of g.actors.slice(1)) a.stance = "follow"; // the mirroring below is follow behaviour
  let total = 0;
  for (let i = 0; i < 3; i++) {
    const v = S.actorView(g, i), ev = S.doAct(v, world, "chop", () => 0.5);
    assert.ok(ev.ok, ev.msg);
    assert.ok(g.actors[i].inv.wood > 0, `actor ${i} hauls into their own pack`);
    total += g.actors[i].inv.wood;
  }
  assert.ok(total >= 3, "three workers bring in at least three hauls");
  // C4 coordination: companions mirror the hero's chopping on other tiles
  // (task claims), so the party draws on shared stocks without stripping
  // the one spot the hero stands on.
  const drawn = Object.keys(g.used).filter(k => k.startsWith("chop:"));
  assert.ok(drawn.length >= 2, "work spread over more than one tile: " + drawn.join(", "));
  assert.equal(S.spent(g, "chop", 1, 1), false, "and the scaled stock is not spent by one round of work");
});
