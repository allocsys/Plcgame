import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url), S = require("../survival.js"), Ch = require("../character.js"), I = require("../intent.js");
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
const OK = () => 0.99, SICK = () => 0;
// Lake top-left, forest top-right, one swamp far away (clean shore at (1,1)); (4,3) is swamp, (3,3) next to it.
const W = { start: [2, 2], seed: 1, rows: ["WWGFFF", "WSGFFF", "GGGGGG", "GGGGMG", "GGGGGG", "GGGGGG"] };
const V = { start: [1, 1], seed: 1, rows: ["WWMM", "WSMM", "GGGG"] }; // shore with a swamp two tiles away
const game = (o = {}, w = W, char) => Object.assign(S.newGame(w, char), o);
const dayOf = kind => { for (let d = 2; d < 500; d++) if (S.weatherOfDay(W.seed, d) === kind) return d; throw new Error(kind); };
const hour = (d, h) => (d - 1) * S.DAY_LEN + h;

test("water sources: lake, murky runoff next to a swamp, foul swamp water, none inland", () => {
  assert.equal(S.waterSource(game({ x: 1, y: 1 }), W).kind, "lake");
  assert.equal(S.waterSource(game({ x: 1, y: 1 }, V), V).kind, "runoff");
  assert.equal(S.waterSource(game({ x: 4, y: 3 }), W).kind, "swamp");
  assert.equal(S.waterSource(game({ x: 3, y: 5 }), W), null);
  const [a, b, c] = ["lake", "runoff", "swamp"].map(k => S.POLLUTION[k]);
  assert.ok(S.POLLUTION.rain < a && a < b && b < c);
});
test("rain is clean water anywhere; no rain and no shore means no drink", () => {
  const rainy = game({ x: 3, y: 5, time: hour(dayOf("rain"), 4), thirst: 20 }), r = S.doAct(rainy, W, "drink", OK);
  assert.equal(r.ok, true); assert.match(r.msg, /rain/); assert.ok(rainy.thirst > 20);
  const dry = game({ x: 3, y: 5 }), d = S.doAct(dry, W, "drink", OK);
  assert.equal(d.ok, false); assert.match(d.msg, /no water/);
  assert.equal(S.approach(rainy, W, "drink"), null, "no walk to the lake when it rains");
});
test("drinking makes you ill in proportion to the source, and never when boiled", () => {
  const sicken = (o, w = W) => { const s = game(o, w); return S.doAct(s, w, "drink", seq(0.3)); };
  // lake 25%: a roll of 0.3 is safe; runoff 40% and swamp 60% catch it.
  assert.doesNotMatch(sicken({ x: 1, y: 1 }).msg, /ill/);
  assert.match(sicken({ x: 1, y: 1 }, V).msg, /ill/);
  assert.match(sicken({ x: 4, y: 3 }).msg, /ill.*|foul/);
  assert.match(sicken({ x: 4, y: 3 }).msg, /foul swamp/);
  const lit = game({ x: 1, y: 1, fires: [{ x: 1, y: 1, until: 99 }] }); assert.doesNotMatch(S.doAct(lit, W, "drink", SICK).msg, /ill/);
  assert.match(S.doAct(lit, W, "drink", SICK).msg, /boiled/);
});
test("sickness odds: iron gut and weak stomach, low health and cooking skill all move them", () => {
  const base = S.sickRisk(game(), 0.4, true);
  assert.ok(Math.abs(base - 0.4) < 1e-9);
  assert.ok(S.sickRisk(game({}, W, { traits: ["ironGut"] }), 0.4, true) < base);
  assert.ok(S.sickRisk(game({}, W, { traits: ["weakStomach"] }), 0.4, true) > base);
  const weak = game(); weak.hp = Math.ceil(weak.max / 2);
  assert.ok(S.sickRisk(weak, 0.4, true) > base && S.sickRisk(weak, 0.4, true) < base * 1.3);
  const cook = game(); cook.xp = { ...cook.xp, cooking: Ch.xpFor(5) };
  assert.ok(Math.abs(S.sickRisk(cook, 0.4, true) - 0.4 * 0.7) < 1e-9);
  assert.equal(S.sickRisk(cook, 0.4, false), 0.4, "cooking skill does not clean water");
  assert.ok(S.sickRisk(game({}, W, { traits: ["weakStomach"] }), 0.95, false) <= 0.95);
});

test("food spoils with age: raw goes off first, cooked and berries later", () => {
  const s = game({ inv: { ...S.newGame(W).inv, fish: 1, cooked: 1, berries: 1 } });
  S.restock(s); assert.deepEqual(s.stale, { raw: 0, cooked: 0, berries: 0 });
  for (const [t, raw, cooked, berries] of [[10, 0, 0, 0], [24, 0.2, 0, 0], [48, 0.4, 0.15, 0.1], [96, 0.4, 0.3, 0.25]]) {
    s.time = t;
    assert.equal(S.spoilRisk(s, "raw"), raw, "raw at " + t); assert.equal(S.spoilRisk(s, "cooked"), cooked, "cooked at " + t); assert.equal(S.spoilRisk(s, "berries"), berries, "berries at " + t);
  }
});
test("stale stamps follow the pack: set when food arrives, cleared when it is gone, kept for the oldest", () => {
  const s = game({ x: 1, y: 1, time: 5 });
  S.doAct(s, W, "fish", () => 0); assert.equal(s.inv.fish, 1); assert.ok(s.stale.raw >= 5);
  const t = s.stale.raw; s.time += 30; S.doAct(s, W, "fish", () => 0);
  assert.equal(s.stale.raw, t, "the oldest portion sets the age");
  s.hunger = 10; s.inv.fish = 1; S.doAct(s, W, "eat", () => 0.99); assert.equal(s.inv.fish, 0); assert.equal(s.stale.raw, null);
});
test("eating old food can make you ill even when it was cooked; fresh cooked food is always safe", () => {
  const eat = (age, rng) => { const s = game({ time: 200, hunger: 30, inv: { ...S.newGame(W).inv, cooked: 1 } }); s.stale = { raw: null, cooked: 200 - age, berries: null }; return { s, r: S.doAct(s, W, "eat", rng) }; };
  assert.doesNotMatch(eat(10, SICK).r.msg, /ill/);
  const old = eat(60, SICK); assert.match(old.r.msg, /gone off/); assert.equal(old.s.illness, 1);
  assert.doesNotMatch(eat(60, OK).r.msg, /ill/, "a lucky roll");
  assert.equal(old.s.lessons.cook, 0, "bad cooked food does not teach cooking");
});
test("old raw fish is worse than fresh, and cooking resets the clock", () => {
  const s = game({ time: 100, inv: { ...S.newGame(W).inv, fish: 1 }, fires: [{ x: 2, y: 2, until: 999 }] }); s.stale = { raw: 40, cooked: null, berries: null };
  const stale = S.foodRisk(s, "fish"); assert.equal(stale.spoil, 0.4); assert.ok(stale.p > S.EAT.fish.risk);
  S.doAct(s, W, "cook", OK); assert.equal(s.inv.cooked, 1); assert.equal(s.stale.raw, null); assert.ok(s.stale.cooked >= 100);
  assert.equal(S.foodRisk(s, "cooked").p, 0);
});
test("old saves and bad saves get sane stamps", () => {
  const s = S.cleanState({ time: 50, inv: { fish: 2 }, stale: { raw: 999, cooked: "x", berries: 3 } }, W);
  assert.equal(s.stale.raw, 50, "a future stamp becomes now"); assert.equal(s.stale.cooked, null); assert.equal(s.stale.berries, null, "no berries, no stamp");
  assert.equal(S.cleanState({ time: 70, inv: { fish: 1 }, stale: { raw: 20 } }, W).stale.raw, 20);
});

test("boil is an action name for the AI and means drink with boil", () => {
  assert.deepEqual(S.sanitizePlan({ steps: [{ act: "boil" }, "boil"] }, W).steps, [{ act: "drink", boil: true }, { act: "drink", boil: true }]);
  assert.ok(S.menuText().includes("boil - "));
});
test("a boil order uses rain as readily as the lake, and the knower skips the fire for rain", () => {
  const world = S.genWorld(7); let d = 2; while (S.weatherOfDay(world.seed, d) !== "rain") d++;
  const mk = bg => Object.assign(S.newGame(world, { bg }), { time: hour(d, 4), thirst: 40, inv: { ...S.newGame(world).inv, wood: 4 } });
  const run = (g, step) => S.runPlan(g, world, S.sanitizePlan({ steps: [step] }, world), OK).events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act);
  assert.deepEqual(run(mk("survivalist"), { act: "drink" }), ["drink"], "rain is clean: no kettle");
  assert.ok(run(mk("survivalist"), { act: "drink", boil: true }).includes("fire"), "but an order is an order");
});
test("the status line tells what the water looks like", () => {
  assert.match(S.statusText(game({ x: 1, y: 1 }), W), /water here looks clear/);
  assert.match(S.statusText(game({ x: 1, y: 1 }, V), V), /murky/);
  assert.match(S.statusText(game({ x: 4, y: 3 }), W), /foul/);
  assert.doesNotMatch(S.statusText(game({ x: 3, y: 5 }), W), /water here/);
});
test("intent: plain boil still parses locally", () => assert.deepEqual(I.parse("boil water").steps, [{ act: "drink", boil: true }]));
