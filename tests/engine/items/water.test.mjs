import test from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import T from "../../../engine/story/turn.js";
import I from "../../../engine/planning/intent.js";
import Hud from "../../../engine/story/hud.js";
import Craft from "../../../engine/items/craft.js";
import Pl from "../../../engine/planning/planner.js";
import Ch from "../../../engine/character/character.js";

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
  g.xp.cooking = Ch.xpFor(5); assert.ok(S.foodRisk(g, "fish") < 0.65 && S.foodRisk(g, "fish") >= 0.65 * 0.4 - 1e-9, "a cook is safer");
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
  const old = JSON.parse(JSON.stringify(g)); delete old.actors[0].batches; old.actors[0].fresh = { fish: 12, meat: 99999 };
  const o = S.cleanState(old, world);
  assert.deepEqual(o.batches.fish, [[2, 12]], "fresh stamp plus stock is one batch"); assert.deepEqual(o.batches.meat, [[1, 60]]);
  const older = JSON.parse(JSON.stringify(old)); delete older.actors[0].fresh;
  assert.deepEqual(S.cleanState(older, world).batches.fish, [[2, 60]], "no stamp at all counts as fresh");
  assert.deepEqual(S.newGame(world).batches, { berries: [], fish: [], meat: [], crab: [], eggs: [], cooked: [], stew: [], soup: [], dried: [], salted: [], jam: [], trailmix: [], tea: [] });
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

const forestTile = (() => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.tile(world, x, y) === "F") return [x, y]; })();
const inland = (() => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.tile(world, x, y) === "G" && !S.nearTile(world, x, y, "W")) return [x, y]; })();
const withBox = (g, box = "flask", water = { clean: 0, dirty: 0, risk: 0 }) => { g.inv[box] = 1; g.water = water; return g; };

test("containers: bamboo is foraged in the forest, then made into a flask; a pot holds more", () => {
  const g = at(...forestTile), rolls = [0, 0.5, 0.9, 0.1];
  const e = S.doAct(g, world, "forage", () => rolls.shift() ?? 0.9);
  assert.equal(e.ok, true); assert.equal(g.inv.bamboo, 1); assert.match(e.msg, /bamboo/);
  assert.equal(S.waterCap(g), 0);
  assert.equal(S.doAct(g, world, "make", OK, { item: "flask" }).ok, true);
  assert.equal(g.inv.flask, 1); assert.equal(g.inv.bamboo, 0); assert.equal(S.waterCap(g), 2);
  g.inv.bamboo = 1; g.inv.leaves = 2;
  assert.equal(S.doAct(g, world, "make", OK, { item: "flask" }).ok, false, "one flask is what he can carry");
  g.inv.stones = 3;
  assert.equal(S.doAct(g, world, "make", OK, { item: "pot" }).ok, true); assert.equal(g.inv.stones, 0, "a pot is 3 stones now");
  assert.equal(S.waterCap(g), 6, "flask 2 + pot 4");
  assert.deepEqual(S.sanitizePlan({ steps: [{ act: "make", item: "flask" }, { act: "make", item: "pot" }, { act: "fill" }] }, world).steps,
    [{ act: "make", item: "flask" }, { act: "make", item: "pot" }, { act: "fill" }]);
  // A make order gathers what it lacks: bamboo from the forest first.
  const h = at(...forestTile);
  const r = S.runPlan(h, world, S.sanitizePlan({ steps: [{ act: "make", item: "flask" }] }, world), () => 0.1);
  assert.equal(h.inv.flask, 1, r.events.map(e => e.msg).join("\n"));
  const want = at(...inland);
  S.runPlan(want, world, S.sanitizePlan({ steps: [{ act: "forage", want: { item: "bamboo", n: 1 } }] }, world), () => 0.1);
  assert.equal(want.inv.bamboo, 1, "gathering bamboo walks to the forest, not the nearest grass");
});

test("fill: capacity caps it, lake and swamp are dirty at the worst risk, rain is clean", () => {
  const g = withBox(at(...shore));
  assert.equal(S.doAct(g, world, "fill", OK).ok, true);
  assert.deepEqual(g.water, { clean: 0, dirty: 2, risk: S.POLLUTION.lake });
  assert.equal(S.doAct(g, world, "fill", OK).ok, false, "already full");
  assert.match(S.doAct(at(...shore), world, "fill", OK).msg, /flask, a pot or a turtle shell/);
  assert.equal(S.doAct(withBox(at(...inland)), world, "fill", OK).ok, false, "no source inland in clear weather");
  const swamp = withBox(at(...swampTile), "pot", { clean: 0, dirty: 1, risk: S.POLLUTION.lake });
  S.doAct(swamp, world, "fill", OK);
  assert.deepEqual(swamp.water, { clean: 0, dirty: 4, risk: S.POLLUTION.swamp }, "topping up with swamp water sets the worst risk");
  swamp.x = shore[0]; swamp.y = shore[1]; swamp.water.dirty = 3;
  S.doAct(swamp, world, "fill", OK);
  assert.equal(swamp.water.risk, S.POLLUTION.swamp, "cleaner water on top never dilutes it");
  const wet = withBox(rainy());
  S.doAct(wet, world, "fill", OK);
  assert.deepEqual(wet.water, { clean: 2, dirty: 0, risk: 0 }, "rain caught in a container counts clean");
});

test("drink order: carried clean, then a source, then carried dirty", () => {
  const clean = withBox(at(...shore, { thirst: 10 }), "flask", { clean: 1, dirty: 1, risk: S.POLLUTION.swamp });
  const e = S.doAct(clean, world, "drink", SICK);
  assert.match(e.msg, /clean water/); assert.deepEqual(clean.water, { clean: 0, dirty: 1, risk: S.POLLUTION.swamp }); assert.equal(clean.illness, 0);
  const source = withBox(at(...shore, { thirst: 10 }), "flask", { clean: 0, dirty: 1, risk: S.POLLUTION.swamp });
  S.doAct(source, world, "drink", () => 0.3); // safe for the lake (25%), ill from the swamp water he carries (55%)
  assert.equal(source.water.dirty, 1, "the source is drunk before the dirty water"); assert.equal(source.illness, 0);
  const dirty = withBox(at(...inland, { thirst: 10 }), "flask", { clean: 0, dirty: 1, risk: S.POLLUTION.swamp });
  const d = S.doAct(dirty, world, "drink", () => 0.3);
  assert.match(d.msg, /dirty water.*ill/); assert.equal(dirty.water.dirty, 0); assert.equal(dirty.water.risk, 0); assert.equal(dirty.illness, 1);
  // Clean water is drunk where he stands: no walk to the shore.
  const here = withBox(at(...inland, { thirst: 10 }), "flask", { clean: 1, dirty: 0, risk: 0 });
  const r = S.runPlan(here, world, S.sanitizePlan({ steps: [{ act: "drink" }] }, world), OK);
  assert.ok(!r.events.some(e => e.act === "goto")); assert.equal(here.water.clean, 0);
  // Dirty water with no source in reach is drunk rather than dying beside it.
  const dry = { rows: ["GGG", "GGG", "GGG"], start: [0, 0], seed: 1 };
  const lost = withBox(Object.assign(S.newGame(dry), { thirst: 10 }), "flask", { clean: 0, dirty: 1, risk: S.POLLUTION.lake });
  const lr = S.runPlan(lost, dry, S.sanitizePlan({ steps: [{ act: "drink" }] }, dry), NEVER);
  assert.equal(lost.water.dirty, 0, lr.events.map(e => e.msg).join("\n")); assert.ok(lost.thirst > 60);
});

test("boil makes carried water safe at any fire, and stores it when he is not thirsty", () => {
  const g = withBox(at(...inland, { thirst: 10, fires: [{ x: inland[0], y: inland[1], until: 99 }] }), "flask", { clean: 0, dirty: 2, risk: S.POLLUTION.swamp });
  const e = S.doAct(g, world, "boil", SICK);
  assert.equal(e.ok, true); assert.match(e.msg, /boil 2 drinks/);
  assert.deepEqual(g.water, { clean: 1, dirty: 0, risk: 0 }, "boiled the lot, drank one"); assert.equal(g.illness, 0); assert.ok(g.thirst > 60);
  const full = withBox(at(...inland, { thirst: 100, fires: g.fires }), "flask", { clean: 0, dirty: 2, risk: S.POLLUTION.lake });
  S.doAct(full, world, "boil", SICK);
  assert.deepEqual(full.water, { clean: 2, dirty: 0, risk: 0 }, "a supply boiled for the road is not wasted on a full belly");
  const cold = withBox(at(...inland, { thirst: 10 }), "flask", { clean: 0, dirty: 2, risk: S.POLLUTION.lake });
  assert.equal(S.doAct(cold, world, "boil", SICK).ok, false); assert.equal(cold.water.dirty, 2, "no fire, no raw drink");
  const bare = at(...inland, { thirst: 10, fires: g.fires, water: { clean: 0, dirty: 1, risk: S.POLLUTION.lake } });
  assert.match(S.doAct(bare, world, "boil", SICK).msg, /pot or a bamboo flask/);
  // A boil order inland lights its own fire instead of walking to the shore.
  const camp = withBox(at(...inland, { thirst: 40 }), "pot", { clean: 0, dirty: 3, risk: S.POLLUTION.lake });
  camp.inv.wood = 2;
  const r = S.runPlan(camp, world, S.sanitizePlan({ steps: [{ act: "boil" }] }, world), OK);
  assert.deepEqual(r.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act), ["fire", "drink"]);
  assert.deepEqual(camp.water, { clean: 2, dirty: 0, risk: 0 });
  // A plain drink beside a camp fire boils the carried water where he stands.
  const plain = withBox(at(...inland, { thirst: 40, fires: g.fires }), "flask", { clean: 0, dirty: 2, risk: S.POLLUTION.swamp });
  const pr = S.runPlan(plain, world, S.sanitizePlan({ steps: [{ act: "drink" }] }, world), SICK);
  assert.ok(!pr.events.some(e => e.act === "goto")); assert.deepEqual(plain.water, { clean: 1, dirty: 0, risk: 0 }); assert.equal(plain.illness, 0);
});

test("a shell alone cannot boil: no surface offers it, suggestions point at making a vessel", () => {
  const g = withBox(at(...inland, { thirst: 90, hunger: 90, warmth: 90, energy: 90, fires: [{ x: inland[0], y: inland[1], until: 99 }] }), "shell", { clean: 0, dirty: 1, risk: S.POLLUTION.lake });
  assert.equal(S.canBoil(g), false);
  const got = I.suggest(g, world);
  assert.ok(!got.includes("boil water"), got.join());
  assert.ok(got.includes("make a clay pot"), got.join());
  g.inv.bamboo = 1;
  assert.ok(I.suggest(g, world).includes("make a flask"), "bamboo in hand: the cheaper vessel");
  g.inv.bamboo = 0;
  const craft = Craft.options(g).find(o => o.name === "Boil carried water");
  assert.equal(craft.enabled, false); assert.match(craft.cost, /needs a pot or bamboo flask/);
  const menu = T.itemMenu("shell", g, world).actions.find(a => a.label === "Boil carried water");
  assert.match(menu.why, /pot or bamboo flask/);
  // With a vessel that can boil, all three offer it again.
  g.inv.flask = 1;
  assert.ok(I.suggest(g, world).includes("boil water"));
  assert.equal(Craft.options(g).find(o => o.name === "Boil carried water").enabled, true);
  assert.equal(T.itemMenu("shell", g, world).actions.find(a => a.label === "Boil carried water").why, "");
});

test("planner: carried water is ready supply, fills before a long trip, refills in passing", () => {
  const thirst = Pl.NEEDS.find(n => n.key === "thirst");
  const q = { within: () => false, isNight: () => false, weather: () => "clear" };
  assert.equal(thirst.supply(withBox(man(), "flask", { clean: 0, dirty: 1, risk: 0.25 }), q), "ready");
  assert.equal(thirst.supply(man(), q), "find");
  const rows = Array(5).fill("WSGGGGGGGGGFFFF"), w2 = { rows, start: [1, 2], seed: 1 };
  const trip = (g, steps) => S.runPlan(g, w2, S.sanitizePlan({ steps }, w2), OK);
  const far = withBox(Object.assign(S.newGame(w2), { x: 1, y: 2 }));
  const r = trip(far, [{ act: "goto", to: "forest" }]);
  const acts = r.events.map(e => e.act);
  assert.ok(acts.indexOf("fill") >= 0 && acts.indexOf("fill") < acts.lastIndexOf("goto"), r.events.map(e => e.msg).join("\n"));
  assert.equal(far.water.dirty, 2, "filled before setting out");
  const near = withBox(Object.assign(S.newGame(w2), { x: 1, y: 2 }));
  assert.ok(!trip(near, [{ act: "goto", x: 6, y: 2 }]).events.some(e => e.act === "fill"), "a short trip does not detour");
  const passing = withBox(Object.assign(S.newGame(w2), { x: 1, y: 2 }), "pot", { clean: 0, dirty: 3, risk: S.POLLUTION.lake });
  const pr = trip(passing, [{ act: "forage" }, { act: "forage" }]);
  assert.equal(pr.events.filter(e => e.act === "fill").length, 1, "topped up once, in passing");
  assert.equal(passing.water.dirty, 4);
});

test("a camp far from water survives longer with carried water, in a seeded run", () => {
  let seed = 1;
  while (Array.from({ length: 24 }, (_, i) => S.weatherOfDay(seed, i + 2)).some(c => c === "rain" || c === "storm")) seed++;
  const w2 = { rows: Array(5).fill("WS" + "G".repeat(17) + "F"), start: [19, 2], seed };
  const run = flask => {
    const g = Object.assign(S.newGame(w2, { bg: "office" }), { x: 19, y: 2, thirst: 30 });
    if (flask) withBox(g, "flask", { clean: 2, dirty: 0, risk: 0 });
    const rng = S.seeded(123);
    for (let i = 0; i < 3000 && !g.over; i++) {
      g.hunger = 100; g.energy = 100; g.warmth = 90; // the camp is fed and warm; only water is scarce
      if (g.thirst < 40) {
        S.runPlan(g, w2, S.sanitizePlan({ steps: [{ act: "drink" }] }, w2), rng);
        S.runPlan(g, w2, S.sanitizePlan({ steps: [{ act: "goto", x: 19, y: 2 }] }, w2), rng);
      } else S.tick(g, "work", rng, w2);
    }
    assert.ok(g.over, "both runs end");
    return g.time;
  };
  assert.ok(run(true) > run(false) + 30, "two clean drinks in hand are worth days of walking");
});

test("saves: an old save has no water and no containers; corrupt water is reconciled with capacity", () => {
  const old = JSON.parse(JSON.stringify(man({ time: 60 })));
  delete old.actors[0].water; delete old.actors[0].inv.flask; delete old.actors[0].inv.pot; delete old.actors[0].inv.bamboo;
  const c = S.cleanState(old, world);
  assert.deepEqual(c.water, { clean: 0, dirty: 0, risk: 0 }); assert.equal(c.inv.flask, 0); assert.equal(S.waterCap(c), 0);
  const save = JSON.parse(JSON.stringify(T.fresh(7))); delete save.g.actors[0].water; delete save.g.actors[0].inv.flask; delete save.g.actors[0].inv.pot;
  assert.deepEqual(T.cleanSave(save).g.water, { clean: 0, dirty: 0, risk: 0 }, "no save-version bump for an additive field");
  const both = man(); both.inv.flask = 1; both.inv.pot = 1; both.water = { clean: 99, dirty: 99, risk: 9 };
  assert.deepEqual(S.cleanState(JSON.parse(JSON.stringify(both)), world).water, { clean: 6, dirty: 0, risk: 0 }, "over capacity, the dirty share goes first");
  both.water = { clean: 1, dirty: 99, risk: 0 };
  assert.deepEqual(S.cleanState(JSON.parse(JSON.stringify(both)), world).water, { clean: 1, dirty: 5, risk: S.POLLUTION.lake }, "dirty with no risk counts as lake water");
  const none = man({ water: { clean: 2, dirty: 2, risk: 0.55 } });
  assert.deepEqual(S.cleanState(JSON.parse(JSON.stringify(none)), world).water, { clean: 0, dirty: 0, risk: 0 }, "no container, no carried water");
  assert.deepEqual(S.newGame(world).water, { clean: 0, dirty: 0, risk: 0 });
});

test("HUD badge, Check text, craft panel and plain commands cover containers", () => {
  const g = withBox(at(...shore), "flask", { clean: 1, dirty: 1, risk: S.POLLUTION.swamp });
  assert.ok(Hud.badges(g).some(b => b.text === "1 clean · 1 dirty"));
  assert.ok(!Hud.badges(at(...shore)).some(b => /clean/.test(b.text)), "no container, no water badge");
  const blind = T.itemMenu("flask", g, world);
  assert.match(blind.info, /1 clean and 1 dirty of 2/); assert.match(blind.info, /cannot say whether the dirty water is safe/);
  g.lessons.boil = 2;
  assert.match(T.itemMenu("flask", g, world).info, /about \d+ in 10/, "one who knows boiling quotes the risk");
  assert.ok(blind.actions.some(a => a.label === "Fill containers") && blind.actions.some(a => a.label === "Boil carried water"));
  const opts = Craft.options(g);
  assert.equal(opts.find(o => o.name === "Boil carried water").enabled, true);
  assert.equal(opts.find(o => o.name === "Fill containers").enabled, false, "already full");
  assert.equal(opts.find(o => o.name === "Make a clay pot").enabled, false);
  g.inv.stones = 3;
  assert.equal(Craft.options(g).find(o => o.name === "Make a clay pot").enabled, true);
  assert.deepEqual(I.parse("fill the flask").steps, [{ act: "fill" }]);
  assert.deepEqual(I.parse("refill my pot").steps, [{ act: "fill" }]);
  assert.deepEqual(I.parse("make a flask").steps, [{ act: "make", item: "flask" }]);
  assert.deepEqual(I.parse("make a clay pot").steps, [{ act: "make", item: "pot" }]);
  assert.deepEqual(I.parse("drink from my flask").steps, [{ act: "drink" }]);
  assert.deepEqual(I.parse("pani bharo").steps, [{ act: "fill" }]);
  const thirsty = withBox(at(...shore, { thirst: 80, hunger: 80 }));
  assert.ok(I.suggest(thirsty, world).includes("fill up"));
});

test("containers keep in an abandoned camp and come with its loot", () => {
  const prev = man(); prev.inv.flask = 1; prev.inv.pot = 1; prev.inv.bamboo = 1; prev.cause = "died";
  const next = S.legacyGame(world, {}, prev, 90, ["I was here."]);
  const camp = next.camps.at(-1);
  assert.equal(camp.loot.inv.flask, 1); assert.equal(camp.loot.inv.pot, 1); assert.equal(camp.loot.inv.bamboo, 1);
  next.x = camp.x; next.y = camp.y;
  const events = [];
  S.discover(next, events);
  assert.equal(next.inv.flask, 1); assert.equal(next.inv.pot, 1);
  assert.ok(events.some(e => /flask/.test(e.msg)), events.map(e => e.msg).join("\n"));
  assert.equal(S.waterCap(next), 6);
});
