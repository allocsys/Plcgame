import test from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import T from "../../../engine/story/turn.js";
import I from "../../../engine/planning/intent.js";
import Hud from "../../../engine/story/hud.js";
import Craft from "../../../engine/items/craft.js";
import Tiles from "../../../engine/world/tiles.js";
import V from "../../../view/iso/isoview.js";
import Iso from "../../../view/iso/iso.js";

const world = S.genWorld(7), OK = () => 0.3, NEVER = () => 0.999;
const tileOf = code => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.tile(world, x, y) === code) return [x, y]; };
const grass = tileOf("G"), sand = tileOf("S"), rocks = tileOf("R"), swamp = tileOf("M");
const man = (o = {}) => Object.assign(S.newGame(world, { bg: "office" }), { x: grass[0], y: grass[1] }, o);
const run = (g, steps, rng = OK) => S.runPlan(g, world, S.sanitizePlan({ steps }, world), rng);
const rainAt = () => { let d = 2; while (S.weatherOfDay(world.seed, d) !== "rain") d++; return (d - 1) * 24 + 2; };

test("batches: at most four per item, the oldest merge and keep their age", () => {
  const g = man();
  for (let t = 0; t < 5; t++) { g.time = t; S.stock(g, "fish", 1); }
  assert.deepEqual(g.batches.fish, [[2, 0], [1, 2], [1, 3], [1, 4]]);
  assert.equal(g.inv.fish, 5);
  S.stock(g, "wood", 3); assert.equal(g.batches.wood, undefined, "only perishables are batched");
  assert.equal(S.unstock(g, "fish", 99), 5, "never more than the pack holds");
  assert.deepEqual(g.batches.fish, []); assert.equal(g.inv.fish, 0);
});

test("fresh stock on old stock keeps separate ages: the old rots, the fresh stays", () => {
  const g = man({ time: 71 }); g.inv.fish = 5; g.batches.fish = [[2, 0], [3, 50]];
  const notes = S.tick(g, "work", NEVER, world);
  assert.deepEqual(g.batches.fish, [[3, 50]]); assert.equal(g.inv.fish, 3);
  assert.ok(notes.includes("Some of your fish has rotted."), notes.join(" "));
  assert.equal(S.stockAge(g, "fish"), 22);
});

test("eating takes the oldest portion first", () => {
  let d = 4; while (S.weatherOfDay(world.seed, d) !== "clear") d++; // in a heatwave the old portion would rot first (weather.test.mjs)
  const t = (d - 1) * 24 + 12, g = man({ hunger: 40, time: t }); g.inv.fish = 2; g.batches.fish = [[1, t - 60], [1, t - 10]];
  const e = S.doAct(g, world, "eat", NEVER, { item: "fish" });
  assert.equal(e.ok, true); assert.deepEqual(g.batches.fish, [[1, t - 10]]); assert.equal(g.inv.fish, 1);
});

test("rot times: raw and berries three days, cooked risky at two and gone at four, dried ten", () => {
  // Ages in clear weather (spoil 1): heat and cold move these times, covered in weather.test.mjs.
  const rot = (k, age) => { let d = 12; while (S.weatherOfDay(world.seed, d) !== "clear") d++; const at = (d - 1) * 24 + 12, g = man({ time: at - 1 }); g.inv[k] = 1; g.batches[k] = [[1, at - age]]; S.tick(g, "work", NEVER, world); return g.inv[k]; };
  assert.equal(rot("fish", 71), 1); assert.equal(rot("fish", 72), 0);
  assert.equal(rot("meat", 72), 0); assert.equal(rot("berries", 72), 0);
  assert.equal(rot("cooked", 95), 1); assert.equal(rot("cooked", 96), 0);
  assert.equal(rot("dried", 239), 1); assert.equal(rot("dried", 240), 0);
  let cd = 4; while (S.weatherOfDay(world.seed, cd) !== "clear") cd++;
  const g = man({ time: (cd - 1) * 24 + 12 }); S.stock(g, "cooked", 1); g.batches.cooked = [[1, g.time - 48]];
  assert.ok(S.spoiled(g, "cooked") && S.foodRisk(g, "cooked") > 0, "old cooked food turns risky");
  assert.equal(S.foodRisk(man(), "dried"), 0, "dried food is safe");
});

test("one note however much rots at once", () => {
  const g = man({ time: 200 });
  for (const k of ["fish", "berries", "cooked"]) { g.inv[k] = 2; g.batches[k] = [[2, 0]]; }
  const notes = S.tick(g, "work", NEVER, world).filter(n => n.includes("rotted"));
  assert.deepEqual(notes, ["Some of your berries and fish and cooked food have rotted."]);
});

test("cooking converts oldest first and stamps the cooked batch; foraging batches berries", () => {
  const g = man({ fires: [{ x: grass[0], y: grass[1], until: 99 }] });
  g.inv.fish = 2; g.batches.fish = [[1, 0], [1, 0]]; g.inv.meat = 1; g.batches.meat = [[1, 0]];
  const e = S.doAct(g, world, "cook", OK);
  assert.equal(e.ok, true); assert.equal(g.inv.cooked, 3); assert.deepEqual(g.batches.cooked, [[3, g.time]]);
  assert.equal(g.inv.fish + g.inv.meat, 0); assert.deepEqual(g.batches.fish, []);
  const f = man(); const r = S.doAct(f, world, "forage", () => 0);
  assert.equal(r.ok, true); assert.deepEqual(f.batches.berries, [[f.inv.berries, f.time]]);
});

test("rack: four wood on a tile, at most three, not on rocks or swamp", () => {
  const g = man(); g.inv.wood = 20;
  assert.equal(S.doAct(g, world, "rack", OK).ok, true);
  assert.deepEqual(g.racks, [grass]); assert.equal(g.inv.wood, 16);
  assert.match(S.doAct(g, world, "rack", OK).msg, /already have a drying rack/);
  for (const code of ["G", "S"]) { const [x, y] = tileOf(code); if (x === g.x && y === g.y) continue; g.x = x; g.y = y; if (!S.rackAt(g, x, y)) S.doAct(g, world, "rack", OK); }
  g.racks = [sand, rocks, swamp]; g.x = grass[0]; g.y = grass[1];
  assert.match(S.doAct(g, world, "rack", OK).msg, /more than 3 racks/);
  const r = man({ x: rocks[0], y: rocks[1] }); r.inv.wood = 9;
  assert.match(S.doAct(r, world, "rack", OK).msg, /rocks are too hard/);
  const m = man({ x: swamp[0], y: swamp[1] }); m.inv.wood = 9;
  assert.match(S.doAct(m, world, "rack", OK).msg, /swamp is too wet/);
  const poor = man(); poor.inv.wood = 3;
  assert.match(S.doAct(poor, world, "rack", OK).msg, /need 4 wood/);
});

test("dry and collect: a day of dry weather, then dried food in the pack", () => {
  const g = man({ racks: [grass] });
  S.stock(g, "fish", 3); S.stock(g, "meat", 2);
  const e = S.doAct(g, world, "dry", OK);
  assert.equal(e.ok, true); assert.match(e.msg, /hang 3 fish and 2 meat/);
  assert.equal(S.raw(g), 0); assert.equal(g.drying.length, 2);
  assert.ok(g.drying.every(d => d.done === g.time + S.DRY_TICKS));
  assert.match(S.doAct(g, world, "collect", OK).msg, /Nothing on the rack is ready yet/);
  let notes = [];
  for (let i = 0; i < 96 && g.drying.some(d => g.time < d.done); i++) { Object.assign(g, { hunger: 100, thirst: 100, warmth: 100, energy: 100, hp: g.max }); notes.push(...S.advance(g, 1, "work", NEVER, world)); } // rain on day 2 pauses it
  assert.ok(g.drying.every(d => g.time >= d.done), "ready once a day of dry weather has passed");
  assert.ok(notes.some(n => n.includes("has dried")), notes.join(" "));
  const c = S.doAct(g, world, "collect", OK);
  assert.equal(c.ok, true); assert.match(c.msg, /collect 5 portions of dried food/);
  assert.equal(g.inv.dried, 5); assert.deepEqual(g.batches.dried, [[5, g.time]]); assert.deepEqual(g.drying, []);
  g.hunger = 40;
  const eat = S.doAct(g, world, "eat", NEVER, { item: "dried" });
  assert.match(eat.msg, /dried food \(\+30 hunger\)/); assert.equal(g.inv.dried, 4);
});

test("dry with no rack builds one first when the wood is in the pack", () => {
  const g = man(); g.inv.wood = 4; S.stock(g, "fish", 2);
  const r = run(g, [{ act: "dry" }]);
  assert.deepEqual(r.events.filter(e => e.act === "rack" || e.act === "dry").map(e => e.act), ["rack", "dry"]);
  assert.equal(g.drying.length, 1);
});

test("rain pauses drying; a fire beside the rack smokes it in eight ticks, rain or not", () => {
  const t = rainAt();
  const wet = man({ time: t, racks: [grass], drying: [{ x: grass[0], y: grass[1], kind: "fish", n: 1, done: t + 24 }] });
  S.advance(wet, 6, "work", NEVER, world);
  assert.equal(wet.drying[0].done, t + 30, "six rainy ticks, six ticks later");
  const smoked = man({ time: t, racks: [grass], fires: [{ x: grass[0], y: grass[1], until: t + 999 }], drying: [{ x: grass[0], y: grass[1], kind: "fish", n: 1, done: t + 24 }] });
  S.advance(smoked, S.SMOKE_TICKS, "work", NEVER, world);
  assert.ok(smoked.time >= smoked.drying[0].done, "smoked ready in " + S.SMOKE_TICKS + " ticks");
  assert.equal(S.smoking(smoked), true); assert.equal(S.smoking(wet), false);
  assert.deepEqual(S.ACTS.dry.bill(smoked, { act: "dry" }, true, { smoking: S.smoking }), { wood: S.WOOD.stoke }, "smoking bills a log");
  assert.deepEqual(S.ACTS.dry.bill(wet, { act: "dry" }, true, { smoking: S.smoking }), {});
});

test("clear sun on sand dries twice as fast", () => {
  const onSand = man({ x: sand[0], y: sand[1], racks: [sand], drying: [{ x: sand[0], y: sand[1], kind: "meat", n: 1, done: 24 }] });
  S.advance(onSand, 12, "work", NEVER, world); // day 1 is always clear
  assert.ok(onSand.time >= onSand.drying[0].done, "ready in half the time on sand");
  const onGrass = man({ racks: [grass], drying: [{ x: grass[0], y: grass[1], kind: "meat", n: 1, done: 24 }] });
  S.advance(onGrass, 12, "work", NEVER, world);
  assert.ok(onGrass.time < onGrass.drying[0].done, "grass takes the full day");
});

test("dried food left on the rack eventually rots there", () => {
  const g = man({ time: 300, racks: [grass], drying: [{ x: grass[0], y: grass[1], kind: "fish", n: 2, done: 24 }] });
  const notes = S.tick(g, "work", NEVER, world);
  assert.deepEqual(g.drying, []); assert.ok(notes.some(n => n.includes("rotted")), notes.join(" "));
});

test("planner: a surplus of raw food near a rack is hung; two portions are not a surplus", () => {
  const near = [grass[0] + 1, grass[1]];
  const g = man({ hunger: 70, racks: [near] }); S.stock(g, "fish", 3);
  const r = run(g, [{ act: "chop" }]);
  assert.ok(r.events.some(e => e.act === "dry" && e.ok), r.events.map(e => e.act).join());
  assert.equal(g.inv.fish, 0); assert.equal(g.drying.length, 1);
  const h = man({ hunger: 70, racks: [near] }); S.stock(h, "fish", 2);
  run(h, [{ act: "chop" }]);
  assert.deepEqual(h.drying, []); assert.equal(h.inv.fish, 2);
});

test("old save migrates: fresh stamp plus stock becomes one batch, racks and drying default", () => {
  const save = T.fresh(3);
  save.v = 5; save.g.time = 30; save.g.inv.fish = 2; save.g.inv.meat = 1;
  save.g = { ...JSON.parse(JSON.stringify(save.g)), ...JSON.parse(JSON.stringify(save.g)).actors[0] }; delete save.g.actors; // a real v5 save is flat: no actors[]
  save.g.fresh = { fish: 6, meat: 30 }; delete save.g.batches; delete save.g.racks; delete save.g.drying;
  const c = T.cleanSave(JSON.parse(JSON.stringify(save)));
  assert.equal(c.v, T.SAVE_V); assert.equal(T.SAVE_V, 8);
  assert.deepEqual(c.g.batches.fish, [[2, 6]]); assert.deepEqual(c.g.batches.meat, [[1, 30]]);
  assert.deepEqual(c.g.racks, []); assert.deepEqual(c.g.drying, []);
  assert.equal(c.g.fresh, undefined, "the old field is gone");
  const bad = T.cleanSave({ ...JSON.parse(JSON.stringify(T.fresh(3))), g: { ...JSON.parse(JSON.stringify(T.fresh(3).g)), racks: [[999, 0], grass, grass], drying: [{ x: grass[0] + 1, y: grass[1], kind: "fish", n: 1, done: 9 }, { x: grass[0], y: grass[1], kind: "wood", n: 1, done: 9 }] } });
  assert.deepEqual(bad.g.racks, [grass], "off-map and duplicate racks are dropped");
  assert.deepEqual(bad.g.drying, [], "drying needs a rack under it and a raw kind");
});

test("abandoned camps: racks weather like shelters and what hung on them ages", () => {
  const prev = man({ time: 100, racks: [grass], drying: [{ x: grass[0], y: grass[1], kind: "fish", n: 2, done: 110 }] });
  const soon = S.legacyGame(world, null, prev, 3, []);
  assert.deepEqual(soon.racks, [grass], "a rack stands after a few days");
  assert.equal(soon.drying.length, 1, "and the fish on it has dried, ready to collect");
  assert.ok(soon.time >= soon.drying[0].done);
  const late = S.legacyGame(world, null, prev, 150, []);
  assert.deepEqual(late.racks, []); assert.deepEqual(late.drying, []);
  assert.ok(late.camps.at(-1).spoiled >= 2, "the hung fish is counted among the rotted");
});

test("legacy loot is stocked in batches when a camp is found", () => {
  const g = man({ time: 50 });
  g.camps = [{ x: grass[0] + 1, y: grass[1], who: "Mara", bg: "hunter", days: 9, cause: "starved", died: 40, journal: [], found: false, loot: { inv: { dried: 2, wood: 3 }, gear: [], tools: { spear: null, axe: null, knife: null, line: null } }, spoiled: 1 }];
  const events = [];
  S.discover(g, events);
  assert.equal(g.inv.dried, 2); assert.deepEqual(g.batches.dried, [[2, 50]]); assert.equal(g.inv.wood, 3);
});

test("plain commands and suggestions cover racks and drying", () => {
  assert.deepEqual(I.parse("build a drying rack").steps, [{ act: "rack" }]);
  assert.deepEqual(I.parse("hang the fish to dry").steps, [{ act: "dry" }]);
  assert.deepEqual(I.parse("smoke the meat").steps, [{ act: "dry" }]);
  assert.deepEqual(I.parse("collect the dried food").steps, [{ act: "collect" }]);
  assert.deepEqual(I.parse("go to the rack").steps, [{ act: "goto", to: "rack" }]);
  assert.deepEqual(I.parse("eat dried food").steps, [{ act: "eat" }]);
  const g = man({ racks: [grass], drying: [{ x: grass[0], y: grass[1], kind: "fish", n: 1, done: 0 }] });
  assert.ok(I.suggest(g, world).includes("collect the dried food"));
  const h = man({ racks: [grass] }); S.stock(h, "fish", 3);
  assert.ok(I.suggest(h, world).includes("hang the food to dry"));
  for (const c of [...I.suggest(g, world), ...I.suggest(h, world)]) assert.ok(I.parse(c), c + " parses");
});

test("pack warning, scene, craft entries, item menu and tile taps know about racks", () => {
  const g = man({ time: 30 }); S.stock(g, "fish", 1); g.batches.fish = [[1, 0]];
  assert.equal(Hud.pack(g).flatMap(c => c.items).find(p => p.key === "fish").warn, true, "day-old raw fish warns");
  assert.equal(Hud.pack(man()).flatMap(c => c.items).find(p => p.key === "fish").warn, false);
  const sc = Hud.scene(man({ racks: [grass], drying: [{ x: grass[0], y: grass[1], kind: "fish", n: 1, done: 0 }] }));
  assert.deepEqual(sc.racks, [grass]); assert.deepEqual(sc.drying, [{ x: grass[0], y: grass[1], ready: true }]);
  assert.deepEqual(Hud.after({ player: { x: 1, y: 2 }, fires: [], shelters: [] }, { kind: "work", act: "rack", ok: true }).racks, [[1, 2]]);
  const rich = man(); rich.inv.wood = 4;
  assert.equal(Craft.options(rich).find(o => o.name === "Drying rack").enabled, true);
  assert.equal(Craft.options(man()).find(o => o.name === "Drying rack").enabled, false);
  const menu = T.itemMenu("dried", man({ racks: [grass], drying: [{ x: grass[0], y: grass[1], kind: "fish", n: 1, done: 0 }] }), world);
  assert.equal(menu.actions[0].label, "Collect dried food"); assert.equal(menu.actions[0].why, "");
  const rawMenu = man(); S.stock(rawMenu, "fish", 1);
  assert.match(T.itemMenu("fish", rawMenu, world).actions.find(a => a.label === "Hang to dry").why, /need a drying rack/);
  const ready = man({ racks: [grass], drying: [{ x: grass[0], y: grass[1], kind: "fish", n: 1, done: 0 }] });
  ready.x = grass[0] + 2;
  assert.equal(Tiles.action(ready, world, { i: grass[0], j: grass[1] }).label, "collect dried food");
  assert.match(Tiles.describe(ready, world, { i: grass[0], j: grass[1] }), /drying rack with dried food ready/);
});

test("the rack is drawn, with strips while food hangs on it", () => {
  const rows = ["GGG", "GGG", "GGG"], v = Iso.view(3, 3, { lift: 34 });
  const fills = o => { const x = { fills: [] }; for (const m of ["beginPath", "closePath", "stroke", "save", "restore", "ellipse", "moveTo", "lineTo", "fillRect"]) x[m] = () => {}; x.fill = () => x.fills.push(x.fillStyle); V.drawScene(x, v, rows, o); return x.fills; };
  assert.ok(fills({ racks: [[1, 1]] }).length > fills({}).length, "a rack adds paint");
  assert.ok(fills({ racks: [[1, 1]], drying: [{ x: 1, y: 1, ready: false }] }).includes("#c98a6a"), "pale strips while drying");
  assert.ok(fills({ racks: [[1, 1]], drying: [{ x: 1, y: 1, ready: true }] }).includes("#8a5a34"), "dark strips once ready");
  assert.deepEqual(fills({ racks: [[9, 9], [-1, 0]] }), fills({}), "off-map racks are ignored");
});
