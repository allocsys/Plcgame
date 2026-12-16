import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url), S = require("../engine/survival.js"), T = require("../engine/turn.js"), I = require("../engine/intent.js");
const world = S.genWorld(7), OK = () => 0.3, SICK = () => 0, NEVER = () => 0.999;
const shore = (() => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.atKind({}, world, "water", x, y)) return [x, y]; })();
const man = (o = {}, char = {}) => Object.assign(S.newGame(world, { bg: "office", ...char }), o);
const at = (x, y, o = {}, char = {}) => man({ x, y, ...o }, char);
const rainDay = () => { let d = 2; while (S.weatherOfDay(world.seed, d) !== "rain") d++; return d; };
const rainy = o => at(...shore, { time: (rainDay() - 1) * 24 + 2, ...o });
const swampTile = (() => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.tile(world, x, y) === "M" && !S.nearTile(world, x, y, "W")) return [x, y]; })();

test("water sources: lake at the shore, rain anywhere (cleanest), swamp underfoot (worst)", () => {
  const lake = S.waterAt(at(...shore), world, ...shore);
  assert.equal(lake.kind, "lake"); assert.equal(lake.pollution, S.POLLUTION.lake);
  assert.equal(S.waterAt(at(...shore), world, 0, 0), null, "dry land in clear weather has none");
  const wet = rainy();
  assert.equal(S.waterAt(wet, world, ...shore).kind, "rain");
  assert.equal(S.waterAt(wet, world, wet.x, wet.y).pollution, S.POLLUTION.rain);
  assert.ok(S.POLLUTION.rain < S.POLLUTION.lake && S.POLLUTION.lake < S.POLLUTION.swamp);
  if (swampTile) assert.equal(S.waterAt(at(...swampTile), world, ...swampTile).kind, "swamp");
  assert.equal(S.waterAt(at(...shore), world, ...S.findNear(world, at(...shore), "water").map(v => v + 100)), null, "off the map is nothing");
});

test("sickness from water scales with the source, the stomach and health", () => {
  const g = at(...shore);
  const lake = S.waterRisk(g, S.waterAt(g, world, ...shore), false);
  assert.equal(lake, 0.25);
  assert.equal(S.waterRisk(g, { pollution: S.POLLUTION.swamp }, false), 0.55);
  assert.equal(S.waterRisk(g, { pollution: 0.25 }, true), 0, "boiled is safe");
  assert.ok(S.waterRisk(at(...shore, {}, { traits: ["ironGut"] }), { pollution: 0.25 }, false) < lake, "iron gut");
  assert.ok(S.waterRisk(at(...shore, {}, { traits: ["weakStomach"] }), { pollution: 0.25 }, false) > lake, "weak stomach");
  assert.ok(S.waterRisk(at(...shore, { hp: 3 }), { pollution: 0.25 }, false) > lake, "run down");
  assert.ok(S.waterRisk(at(...shore, {}, { traits: ["weakStomach"] }), { pollution: 0.55 }, false) <= 0.9, "never certain");
});

test("drinking: rainwater is rarely bad, a swamp often is, boiling is always safe", () => {
  const drink = (g, rng) => S.doAct(g, world, "drink", rng);
  const wet = rainy({ thirst: 10 });
  assert.equal(drink(wet, () => 0.1).ok, true); assert.equal(wet.illness, 0, "0.1 is above the 8% rainwater risk");
  assert.match(S.doAct(rainy({ thirst: 10 }), world, "drink", () => 0.1).msg, /rainwater/);
  const sick = rainy({ thirst: 10 }); drink(sick, () => 0.05); assert.equal(sick.illness, 1);
  const lake = at(...shore, { thirst: 10 }); drink(lake, () => 0.3); assert.equal(lake.illness, 0, "0.3 is above the lake's 25%");
  const swamp = at(...swampTile, { thirst: 10 }); const e = drink(swamp, () => 0.3);
  assert.equal(e.ok, true); assert.equal(swamp.illness, 1, "0.3 is below the swamp's 55%"); assert.match(e.msg, /swamp water.*ill/);
  const safe = at(...swampTile, { thirst: 10, fires: [{ x: swampTile[0], y: swampTile[1], until: 99 }] });
  drink(safe, SICK); assert.equal(safe.illness, 0); assert.match(drink(at(...swampTile, { thirst: 10, fires: safe.fires }), SICK).msg, /boiled swamp water/);
});

test("no water, no drink: dry land in clear weather", () => {
  assert.equal(S.doAct(at(0, 0, { thirst: 10 }), world, "drink", SICK).ok, false);
  assert.equal(S.doAct(at(0, 0, { thirst: 10 }), world, "boil", SICK).ok, false);
});

test("boil is a real action: it needs a fire, never drinks raw, is always safe and trains cooking", () => {
  const nofire = at(...shore, { thirst: 10 }), e = S.doAct(nofire, world, "boil", SICK);
  assert.equal(e.ok, false); assert.match(e.msg, /fire/); assert.equal(nofire.thirst, 10, "nothing was drunk");
  const g = at(...shore, { thirst: 10, fires: [{ x: shore[0], y: shore[1], until: 99 }] }), xp0 = g.xp.cooking;
  const ok = S.doAct(g, world, "boil", SICK);
  assert.equal(ok.ok, true); assert.match(ok.msg, /boiled/); assert.equal(g.illness, 0); assert.ok(g.thirst > 60);
  assert.ok(g.xp.cooking > xp0, "boiling is cooking practice");
  assert.ok(S.ACT_NAMES.includes("boil") && S.menuText().includes("boil - "));
  assert.deepEqual(S.sanitizePlan({ steps: [{ act: "boil" }, "boil"] }, world).steps, [{ act: "drink", boil: true }, { act: "drink", boil: true }]);
});

test("a boil order in a plan gathers wood, lights a fire and boils, whoever gives it", () => {
  const g = at(...shore, { thirst: 40 }); g.inv.wood = 2;
  const r = S.runPlan(g, world, S.sanitizePlan({ steps: [{ act: "boil" }] }, world), OK);
  const acts = r.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act);
  assert.deepEqual(acts, ["fire", "drink"]); assert.match(r.events.at(-1).msg, /boiled/);
});

test("a vague drink in the rain skips the kettle; an explicit boil does not", () => {
  const pro = rainy({ thirst: 40 }, { bg: "survivalist" }); pro.inv.wood = 4;
  const vague = S.runPlan(pro, world, S.sanitizePlan({ steps: [{ act: "drink" }] }, world), OK);
  assert.ok(!vague.events.some(e => e.act === "fire"), "rainwater is clean enough");
  const pro2 = rainy({ thirst: 40 }, { bg: "survivalist" }); pro2.inv.wood = 4;
  assert.ok(S.runPlan(pro2, world, S.sanitizePlan({ steps: [{ act: "boil" }] }, world), OK).events.some(e => e.act === "fire"));
});

test("in the rain the plain drink needs no walk to the shore", () => {
  const g = rainy({ thirst: 10 }); g.x = 1; g.y = 1;
  if (!S.walkable(world, 1, 1)) return;
  const r = S.runPlan(g, world, S.sanitizePlan({ steps: [{ act: "drink" }] }, world), OK);
  assert.ok(!r.events.some(e => e.act === "goto"), "no walking: the sky is the source"); assert.match(r.events.at(-1).msg, /rainwater/);
});

test("a swamp underfoot is drunk from where you stand, without walking off to the lake", () => {
  const g = at(...swampTile, { thirst: 10 });
  const r = S.runPlan(g, world, S.sanitizePlan({ steps: [{ act: "drink" }] }, world), OK);
  assert.ok(!r.events.some(e => e.act === "goto")); assert.deepEqual([g.x, g.y], swampTile);
});

test("raw food: base risk, spoilage after a day, cooking skill and stomach", () => {
  const g = at(...shore); S.stock(g, "fish", 2);
  assert.equal(S.foodRisk(g, "fish"), 0.4); assert.equal(S.foodRisk(g, "berries"), 0); assert.equal(S.foodRisk(g, "cooked"), 0);
  g.time = S.SPOIL_AFTER; assert.ok(S.spoiled(g, "fish")); assert.equal(Math.round(S.foodRisk(g, "fish") * 100), 65);
  g.xp.cooking = require("../engine/character.js").xpFor(5); assert.ok(S.foodRisk(g, "fish") < 0.65 && S.foodRisk(g, "fish") >= 0.65 * 0.4 - 1e-9, "a cook is safer");
  const gut = at(...shore, {}, { traits: ["ironGut"] }); S.stock(gut, "meat", 1); assert.ok(S.foodRisk(gut, "meat") < 0.4);
  const weak = at(...shore, {}, { traits: ["weakStomach"] }); S.stock(weak, "meat", 1); assert.ok(S.foodRisk(weak, "meat") > 0.4);
});

test("a fresh catch is its own batch; topping up old stock does not age it or freshen the old", () => {
  const g = at(...shore, { time: 30 });
  S.stock(g, "fish", 1); assert.deepEqual(g.batches.fish, [[1, 30]]);
  g.time = 50; S.stock(g, "fish", 1);
  assert.deepEqual(g.batches.fish, [[1, 30], [1, 50]], "separate ages"); assert.equal(S.stockAge(g, "fish"), 20, "the oldest portion sets the age");
  assert.equal(S.unstock(g, "fish", 1), 1); assert.deepEqual(g.batches.fish, [[1, 50]], "eating takes the oldest first");
  assert.equal(g.inv.fish, 1);
  const f = at(...shore, { time: 8 }); const r = S.doAct(f, world, "fish", () => 0); assert.equal(r.ok, true); assert.deepEqual(f.batches.fish, [[f.inv.fish, f.time]], "a catch is stamped when it is landed");
});

test("eating old raw fish is worse, and says so", () => {
  const g = man({ hunger: 40, time: 40 }); g.inv.fish = 1; g.batches.fish = [[1, 0]];
  const e = S.doAct(g, world, "eat", () => 0.6); // 0.65 risk: 0.6 is a bad roll
  assert.equal(g.illness, 1); assert.match(e.msg, /old raw fish.*turned/);
  const h = man({ hunger: 40, time: 5 }); h.inv.fish = 1; h.batches.fish = [[1, 0]];
  assert.equal(S.doAct(h, world, "eat", () => 0.6).msg.includes("turned"), false); assert.equal(h.illness, 0, "fresh fish at 40% survives a 0.6 roll");
});

test("saves: batches are kept, bad ones fixed, an old fresh stamp becomes one batch", () => {
  const g = man({ time: 60 }); g.inv.fish = 2; g.inv.meat = 1; g.batches = { fish: [[2, 12]], meat: [[1, 99999]] };
  const c = S.cleanState(JSON.parse(JSON.stringify(g)), world);
  assert.deepEqual(c.batches.fish, [[2, 12]]); assert.deepEqual(c.batches.meat, [[1, 60]], "cannot be from the future");
  const old = JSON.parse(JSON.stringify(g)); delete old.batches; old.fresh = { fish: 12, meat: 99999 };
  const o = S.cleanState(old, world);
  assert.deepEqual(o.batches.fish, [[2, 12]], "fresh stamp plus stock is one batch"); assert.deepEqual(o.batches.meat, [[1, 60]]);
  const older = JSON.parse(JSON.stringify(old)); delete older.fresh;
  assert.deepEqual(S.cleanState(older, world).batches.fish, [[2, 60]], "no stamp at all counts as fresh");
  assert.deepEqual(S.newGame(world).batches, { berries: [], fish: [], meat: [], cooked: [], dried: [] });
  assert.deepEqual(S.newGame(world).racks, []); assert.deepEqual(S.newGame(world).drying, []);
});

test("Check text: the character only quotes odds he knows, but anyone notices old stock", () => {
  const { world: w, g } = T.fresh(3);
  g.inv.meat = 1; g.batches.meat = [[1, 0]];
  const blind = T.itemMenu("meat", g, w);
  assert.doesNotMatch(blind.info, /in 10/); assert.match(blind.info, /cannot say whether it is safe/); assert.match(blind.actions[0].hint, /not sure it is safe/);
  g.lessons.cook = 1;
  const wise = T.itemMenu("meat", g, w);
  assert.match(wise.info, /you know it can make you ill, about 4 in 10/);
  g.time = 30;
  const stale = T.itemMenu("meat", g, w);
  assert.match(stale.info, /smells off/); assert.match(stale.actions[0].hint, /6 in 10|7 in 10/);
  g.lessons.cook = 0; assert.match(T.itemMenu("meat", g, w).info, /smells off/, "a castaway still notices the smell");
});

test("intent: boil water is still a plain local command", () => {
  assert.deepEqual(I.parse("boil water").steps, [{ act: "drink", boil: true }]);
});
