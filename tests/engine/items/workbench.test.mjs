import test from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import I from "../../../engine/planning/intent.js";
import Craft from "../../../engine/items/craft.js";
import Tiles from "../../../engine/world/tiles.js";
import Journal from "../../../engine/story/journal.js";
import Hud from "../../../engine/story/hud.js";
import Turn from "../../../engine/story/turn.js";
import Iso from "../../../view/iso/iso.js";
import V from "../../../view/iso/isoview.js";
import Icons from "../../../view/icons.js";


const world = S.genWorld(7), OK = () => 0.3;
const tilesOf = c => { const out = []; for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.tile(world, x, y) === c) out.push([x, y]); return out };
const GRASS = tilesOf("G"), FOREST = tilesOf("F"), SWAMP = tilesOf("M"), WATER = tilesOf("W")[0];
const man = (o = {}) => Object.assign(S.newGame(world, { bg: "office" }),
  { x: GRASS[0][0], y: GRASS[0][1], hunger: 90, thirst: 90, warmth: 90, energy: 90, time: 3 }, o);
const tools = o => ({ ...S.emptyTools(), ...o });
const act = (s, a, rng = OK, opts) => S.doAct(s, world, a, rng, opts);
const plan = (s, steps, rng = OK) => S.runPlan(s, world, S.sanitizePlan({ steps }, world), rng);
const acts = r => r.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act);
const rich = s => (Object.assign(s.inv, { wood: 40, leaves: 40, stones: 40, feathers: 10, herbs: 10 }), s);
const shore = (() => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.atKind(man(), world, "fishing", x, y)) return [x, y] })();
const deer = S.animals(world).find(a => a.kind === "deer"), boar = S.animals(world).find(a => a.kind === "boar"),
  snake = S.animals(world).find(a => a.kind === "snake");

test("workbench: recipe paid, duplicate and cap refused, wrong ground refused, planks and bricks pay shares", () => {
  const s = rich(man()), before = { ...s.inv };
  assert.ok(act(s, "bench").ok);
  assert.equal(s.inv.wood, before.wood - 4); assert.equal(s.inv.stones, before.stones - 2);
  assert.deepEqual(s.benches, [[s.x, s.y]]);
  assert.match(act(s, "bench").msg, /already/);
  assert.match(act(rich(man({ x: WATER[0], y: WATER[1] })), "bench").msg, /will not take|cannot build/);
  assert.match(act(man(), "bench").msg, /You need/);
  const capped = rich(man({ benches: GRASS.slice(1, 3) }));
  assert.match(act(capped, "bench").msg, /more than 2/);
  const worked = man(); worked.inv.planks = 4; worked.inv.bricks = 2;
  assert.ok(act(worked, "bench").ok, "planks and bricks build a bench with no logs or stones");
  assert.equal(worked.inv.planks, 0); assert.equal(worked.inv.bricks, 0);
});

test("bench gating: advanced tools and arrows are locked away from a bench, hand tools are not", () => {
  for (const k of ["hammer", "saw", "shovel", "rod", "bow", "mortar"]) {
    const s = rich(man());
    assert.match(act(s, "make", OK, { item: k }).msg, /needs a workbench/, k);
    assert.equal(s.tools[k], null, k + " not made");
    s.benches = [[s.x, s.y]];
    assert.ok(act(s, "make", OK, { item: k }).ok, k + " at the bench");
    assert.equal(s.tools[k], S.TOOLS[k].uses);
  }
  const arrows = rich(man());
  assert.match(act(arrows, "make", OK, { item: "arrows" }).msg, /need a workbench/);
  arrows.benches = [[arrows.x, arrows.y]];
  assert.ok(act(arrows, "make", OK, { item: "arrows" }).ok);
  assert.equal(arrows.inv.arrows, 3); assert.equal(arrows.inv.wood, 39); assert.equal(arrows.inv.feathers, 9);
  for (const k of ["axe", "knife", "line", "needle"]) { // hand work anywhere: the early game is unchanged
    const s = rich(man());
    assert.ok(act(s, "make", OK, { item: k }).ok, k + " by hand");
  }
  // Mending a bench tool is bench work too.
  const worn = rich(man({ tools: tools({ hammer: 10 }) }));
  assert.match(act(worn, "repair", OK, { item: "hammer" }).msg, /needs a workbench/);
  worn.benches = [[worn.x, worn.y]];
  assert.ok(act(worn, "repair", OK, { item: "hammer" }).ok);
  assert.equal(worn.tools.hammer, S.TOOLS.hammer.uses);
  // Craft panel shows the lock with its reason, and unlocks at the bench.
  const away = rich(man()), locked = Craft.options(away).find(o => o.name === "Make a hammer");
  assert.equal(locked.enabled, false); assert.match(locked.cost, /needs a workbench/);
  assert.equal(Craft.options(away).find(o => o.name === "Make arrows").enabled, false);
  away.benches = [[away.x, away.y]];
  assert.equal(Craft.options(away).find(o => o.name === "Make a hammer").enabled, true);
  assert.equal(Craft.options(away).find(o => o.name === "Build a workbench").enabled, false, "one here already");
});

test("planner: walks to the bench for bench work, and builds one when there is none", () => {
  const s = rich(man({ x: FOREST[0][0], y: FOREST[0][1], benches: [[GRASS[0][0], GRASS[0][1]]] }));
  const r = plan(s, [{ act: "make", item: "saw" }]);
  assert.ok(r.events.some(e => /go to yours first/.test(e.msg)), r.events.map(e => e.msg).join("\n"));
  assert.equal(s.tools.saw, S.TOOLS.saw.uses);
  assert.deepEqual([s.x, s.y], GRASS[0], "he ends standing at the bench");
  const none = rich(man());
  const r2 = plan(none, [{ act: "make", item: "hammer" }]);
  assert.deepEqual(acts(r2), ["bench", "make"], acts(r2).join());
  assert.equal(none.tools.hammer, S.TOOLS.hammer.uses); assert.equal(none.benches.length, 1);
  // Gathering first, then the bench: materials are fetched before the walk back.
  const poor = man({ benches: [[GRASS[0][0], GRASS[0][1]]] });
  const r3 = plan(poor, [{ act: "make", item: "hammer" }]);
  assert.equal(poor.tools.hammer, S.TOOLS.hammer.uses, r3.events.map(e => e.msg).join("\n"));
});

test("hammer and shovel: building and digging go faster, and both wear", () => {
  assert.equal(S.ticksFor(man(), "shelter", world), 6);
  assert.equal(S.ticksFor(man({ tools: tools({ hammer: 30 }) }), "shelter", world), 4);
  assert.equal(S.ticksFor(man({ tools: tools({ hammer: 30 }) }), "hut", world), 6);
  assert.equal(S.ticksFor(man({ tools: tools({ shovel: 30 }) }), "storage", world), 4);
  assert.equal(S.ticksFor(man({ tools: tools({ hammer: 30, shovel: 30 }) }), "storage", world), 3, "three off at most");
  const s = rich(man({ tools: tools({ hammer: 30, shovel: 30 }) }));
  const t0 = s.time; assert.ok(act(s, "storage").ok);
  assert.equal(s.time - t0, 3); assert.equal(s.tools.hammer, 29); assert.equal(s.tools.shovel, 29);
  const plain = rich(man()), t1 = plain.time; act(plain, "storage");
  assert.equal(plain.time - t1, 6);
});

test("saw: chop saws planks and one more wood; planks pay a building's wood share", () => {
  const plain = man({ x: FOREST[0][0], y: FOREST[0][1] }), axed = man({ x: FOREST[0][0], y: FOREST[0][1], tools: tools({ axe: 30 }) }),
    sawn = man({ x: FOREST[0][0], y: FOREST[0][1], tools: tools({ axe: 30, saw: 25 }) });
  act(plain, "chop"); act(axed, "chop"); const e = act(sawn, "chop");
  assert.equal(axed.inv.wood, plain.inv.wood + 1);
  assert.equal(sawn.inv.wood, axed.inv.wood + 1); assert.equal(sawn.inv.planks, 2);
  assert.match(e.msg, /saw 2 planks/); assert.equal(sawn.tools.saw, 24); assert.equal(sawn.tools.axe, 29);
  const hut = man({ shelters: [GRASS[0].join(",")] }); hut.inv.planks = 6; hut.inv.leaves = 4; hut.inv.hides = 1;
  assert.ok(act(hut, "hut").ok, "a hut framed in planks, no logs");
  assert.equal(hut.inv.planks, 0); assert.equal(hut.inv.wood, 0);
});

test("shovel and clay: dig by hand or shovel, clay makes bricks, bricks pay the stone share", () => {
  assert.ok(SWAMP.length, "seed 7 has a swamp");
  const hand = man({ x: SWAMP[0][0], y: SWAMP[0][1] });
  assert.equal(S.ticksFor(hand, "dig", world), 4, "hands are slow");
  assert.ok(act(hand, "dig").ok); assert.equal(hand.inv.clay, 1);
  const dug = man({ x: SWAMP[0][0], y: SWAMP[0][1], tools: tools({ shovel: 30 }) });
  assert.equal(S.ticksFor(dug, "dig", world), 2);
  const e = act(dug, "dig"); assert.ok(e.ok, e.msg);
  assert.equal(dug.inv.clay, 2); assert.equal(dug.tools.shovel, 29);
  assert.match(act(man(), "dig").msg, /no clay to dig here/);
  dug.inv.clay = 4;
  assert.ok(act(dug, "make", OK, { item: "bricks" }).ok);
  assert.equal(dug.inv.clay, 2); assert.equal(dug.inv.bricks, 2);
  const pit = man(); pit.inv.bricks = 4;
  assert.ok(act(pit, "firepit").ok, "a firepit ringed in bricks, no stones");
  assert.equal(pit.inv.bricks, 0);
  // The planner digs clay ahead for bricks.
  const want = man({ x: SWAMP[0][0], y: SWAMP[0][1], tools: tools({ shovel: 30 }) });
  const r = plan(want, [{ act: "make", item: "bricks" }]);
  assert.ok(acts(r).includes("dig") && want.inv.bricks >= 2, r.events.map(x => x.msg).join("\n"));
});

test("fishing rod: better than a line, does not stack, wears instead of it", () => {
  const at = o => man({ x: shore[0], y: shore[1], tools: tools(o) });
  const none = S.chance(at({}), "fish", world), line = S.chance(at({ line: 15 }), "fish", world),
    rod = S.chance(at({ rod: 20 }), "fish", world), both = S.chance(at({ rod: 20, line: 15 }), "fish", world);
  assert.ok(Math.abs(line - none - 0.15) < 1e-9);
  assert.ok(Math.abs(rod - none - 0.25) < 1e-9, "rod beats line");
  assert.equal(both, rod, "no stacking");
  const g = at({ rod: 20, line: 15, spear: 20 });
  act(g, "fish", () => 0.99);
  assert.equal(g.tools.rod, 19); assert.equal(g.tools.line, 15, "the line rests");
  assert.equal(S.toolWork(at({ rod: 20, line: 0 }), "fish").length, 0, "a broken line is not remade under a rod");
});

test("bow and arrows: likelier hunt, an arrow a shot, nothing charges or bites", () => {
  const at = (a, o = {}) => { const g = man({ x: a.x, y: a.y, tools: tools({ bow: 25, spear: 20 }), ...o }); g.inv.arrows = 3; return g };
  const bare = man({ x: deer.x, y: deer.y, tools: tools({ spear: 20 }) }), bowed = at(deer);
  assert.ok(Math.abs(S.chance(bowed, "hunt", world) - S.chance(bare, "hunt", world) - 0.15) < 1e-9);
  assert.ok(S.boarOdds(bowed).fight > S.boarOdds(bare).fight, "a bow helps against a charge too");
  const miss = at(boar), e = act(miss, "hunt", () => 0.99);
  assert.match(e.msg, /too far to charge/); assert.equal(miss.injury, 0);
  assert.equal(miss.inv.arrows, 2); assert.equal(miss.tools.bow, 24); assert.equal(miss.tools.spear, 20, "the spear rests");
  const sn = at(snake); act(sn, "hunt", () => 0);
  assert.equal(sn.injury, 0); assert.equal(sn.illness, 0, "shot from a distance, no bite");
  const noArrows = man({ x: deer.x, y: deer.y, tools: tools({ bow: 25, spear: 20 }) });
  assert.equal(S.chance(noArrows, "hunt", world), S.chance(bare, "hunt", world), "a bow with no arrows is a stick");
  act(noArrows, "hunt", () => 0.99);
  assert.equal(noArrows.tools.bow, 25, "and does not wear");
});

test("sewing kit: garments half price to sew and mend, and it wears", () => {
  const s = man({ tools: tools({ needle: 25 }), worn: { body: "shirt", head: null }, wear: { shirt: 100 } });
  assert.deepEqual(S.garmentMake(s, "leafcloak"), { leaves: 3 });
  assert.deepEqual(S.garmentMake(man(), "leafcloak"), { leaves: 6 });
  assert.deepEqual(S.repairCost(s, "shirt"), { leaves: 1 }, "mending halves too");
  s.inv.leaves = 3;
  assert.ok(act(s, "make", OK, { item: "leafcloak" }).ok);
  assert.equal(s.inv.leaves, 0); assert.equal(s.tools.needle, 24);
  const mend = man({ tools: tools({ needle: 25 }), worn: { body: "hidecoat", head: null }, wear: { hidecoat: 100 } });
  mend.inv.hides = 1;
  assert.ok(act(mend, "repair", OK, { item: "hidecoat" }).ok, "one hide mends the coat with a kit");
  assert.equal(mend.tools.needle, 24);
});

test("mortar and medicine: grind herbs, treat injury and illness together", () => {
  const s = man({ injury: 2, illness: 1 }); s.inv.herbs = 4; s.inv.wood = 6; s.inv.stones = 4;
  assert.match(act(s, "make", OK, { item: "medicine" }).msg, /need a mortar/);
  s.injury = 0; s.illness = 0; // healthy for the making: hurt, the planner would treat with a herb first
  const r = plan(s, [{ act: "make", item: "medicine" }]); // planner: bench, mortar, then grind
  assert.equal(s.inv.medicine, 1, r.events.map(e => e.msg).join("\n"));
  assert.ok(s.tools.mortar > 0 && s.benches.length === 1);
  assert.equal(s.inv.herbs, 2);
  s.injury = 2; s.illness = 1;
  const e = act(s, "treat");
  assert.match(e.msg, /injury and your illness together/);
  assert.equal(s.injury, 1); assert.equal(s.illness, 0); assert.equal(s.inv.medicine, 0);
  const herb = man({ injury: 1, illness: 1 }); herb.inv.herbs = 1; herb.inv.medicine = 1;
  act(herb, "treat");
  assert.equal(herb.inv.medicine, 0); assert.equal(herb.inv.herbs, 1, "medicine is used first");
  assert.match(Craft.options(man()).find(o => o.name === "Make medicine").cost, /needs a mortar/);
});

test("durability: new tools break, warn, and are remade or mended by the planner before their job", () => {
  const s = man({ x: FOREST[0][0], y: FOREST[0][1], tools: tools({ saw: 1 }) });
  const e = act(s, "chop");
  assert.equal(s.tools.saw, 0); assert.ok(e.notes.some(n => /saw breaks/.test(n)), e.notes.join());
  assert.equal(s.inv.planks, 2, "the last use still saws");
  const nearly = man({ x: shore[0], y: shore[1], tools: tools({ rod: 6 }) });
  assert.ok(act(nearly, "fish", OK).notes.some(n => /fishing rod is nearly worn out/.test(n)));
  // A broken bow is remade at the bench before the hunt, and the hunt then spends an arrow.
  const near = [Math.min(23, deer.x + 1), deer.y];
  const h = rich(man({ x: deer.x, y: deer.y, benches: [near], tools: tools({ bow: 0 }) })); h.inv.arrows = 2;
  const r = plan(h, [{ act: "hunt" }]);
  assert.ok(acts(r).indexOf("make") >= 0 && acts(r).indexOf("make") < acts(r).lastIndexOf("hunt"), acts(r).join());
  assert.ok(h.tools.bow > 0 && h.tools.bow < S.TOOLS.bow.uses, "remade, then the shot wore it");
  assert.equal(h.inv.arrows, 1);
  // A nearly broken hammer is mended before building.
  const b = rich(man({ benches: [[GRASS[0][0], GRASS[0][1]]], tools: tools({ hammer: 5 }) }));
  const r2 = plan(b, [{ act: "lookout" }]);
  assert.ok(acts(r2).indexOf("repair") >= 0 && acts(r2).indexOf("repair") < acts(r2).indexOf("lookout"), acts(r2).join());
  assert.equal(b.tools.hammer, S.TOOLS.hammer.uses - 1, "mended to full, then the building wore it");
});

test("old saves: no benches, new tools never had, new items empty; corrupt fields cleaned", () => {
  const old = S.cleanState({ time: 50, hunger: 70, inv: { wood: 3 }, tools: { spear: 5, axe: 2 } }, world);
  assert.deepEqual(old.benches, []);
  assert.deepEqual(old.tools, { ...S.emptyTools(), spear: 5, axe: 2 });
  for (const k of ["planks", "clay", "bricks", "arrows", "medicine"]) assert.equal(old.inv[k], 0, k);
  const bad = S.cleanState({ time: 50, benches: [[GRASS[0][0], GRASS[0][1]], [GRASS[0][0], GRASS[0][1]], [99, 99], [WATER[0], WATER[1]], "junk"],
    tools: { hammer: 999, bow: -1, rod: "x" } }, world);
  assert.deepEqual(bad.benches, [[GRASS[0][0], GRASS[0][1]]]);
  assert.equal(bad.tools.hammer, S.TOOLS.hammer.uses); assert.equal(bad.tools.bow, 0); assert.equal(bad.tools.rod, null);
  const round = S.cleanState(JSON.parse(JSON.stringify(rich(man({ benches: [[GRASS[0][0], GRASS[0][1]]], tools: tools({ bow: 9 }) })))), world);
  assert.deepEqual(round.benches, [[GRASS[0][0], GRASS[0][1]]]); assert.equal(round.tools.bow, 9);
  assert.equal(Turn.cleanSave(JSON.parse(JSON.stringify(Turn.fresh(7)))).g.benches.length, 0, "no SAVE_V bump needed");
});

test("camp aging and loot: benches weather, new tools and goods come with the camp", () => {
  const at = GRASS[0];
  const prev = man({ time: 48, benches: [[at[0], at[1]]], tools: tools({ bow: 9, hammer: 3 }) });
  prev.inv.arrows = 5; prev.inv.planks = 4; prev.inv.medicine = 2;
  const g = S.legacyGame(world, { bg: "office" }, prev, 6, []);
  assert.ok(g.benches.length <= 1);
  const camp = g.camps.at(-1);
  assert.equal(camp.loot.tools.bow, 9); assert.equal(camp.loot.inv.arrows, 5);
  const found = man({ x: camp.x, y: camp.y, camps: g.camps });
  S.discover(found, [], world);
  assert.equal(found.tools.bow, 9); assert.equal(found.inv.arrows, 5);
});

test("surfaces: intent, craft, tiles, journal, HUD scene and badges, goto kinds, icons", () => {
  const cases = { "build a workbench": "bench", "dig clay": "dig", "make a hammer": "make", "make arrows": "make",
    "make medicine": "make", "make clay bricks": "make", "mend my fishing rod": "repair", "go to the workbench": "goto" };
  for (const [text, a] of Object.entries(cases)) assert.equal(I.parse(text).steps[0].act, a, text);
  assert.deepEqual(I.parse("make a sewing kit").steps, [{ act: "make", item: "needle" }]);
  assert.deepEqual(S.sanitizePlan({ steps: [{ act: "goto", to: "bench" }, { act: "dig" }, { act: "bench" }] }, world).steps,
    [{ act: "goto", to: "bench" }, { act: "dig" }, { act: "bench" }]);
  const s = rich(man({ benches: [[GRASS[0][0], GRASS[0][1]]], tools: tools({ bow: 9 }) }));
  const opts = Craft.options(s);
  for (const name of ["Build a workbench", "Dig clay", "Make a hammer", "Make arrows", "Make medicine", "Make clay bricks"])
    assert.ok(opts.some(o => o.name === name), name);
  for (const o of opts) assert.ok(Turn.localPlan(o.act, world), o.name + " runs through localPlan");
  assert.match(Tiles.describe(s, world, { i: GRASS[0][0], j: GRASS[0][1] }), /workbench/);
  const beside = man({ x: GRASS[0][0] + 1, y: GRASS[0][1], benches: [[GRASS[0][0], GRASS[0][1]]] });
  assert.equal(Tiles.action(beside, world, { i: GRASS[0][0], j: GRASS[0][1] }).label, "go to the workbench");
  const journal = Journal.journal({ g: s, world, mem: {} }).flatMap(b => [b.text || "", ...(b.items || [])]).join("\n");
  assert.match(journal, /workbench at/);
  const scene = Hud.scene(s, world);
  assert.deepEqual(scene.benches, [[GRASS[0][0], GRASS[0][1]]]);
  assert.equal(Hud.after(scene, { act: "bench", ok: true }).benches.length, 2, "playback scene picks up the new bench");
  assert.ok(Hud.badges(s, world).some(b => /workbench/.test(b.text)));
  assert.ok(Hud.badges(s, world).some(b => b.icon === "tools" && /^1 tool\b/.test(b.text)), "grouped gear badge");
  assert.match(S.statusText(s, world), /Workbenches at/);
  for (const k of ["planks", "clay", "bricks", "arrows", "medicine"]) {
    const menu = Turn.itemMenu(k, s, world);
    assert.ok(menu.actions.length, k + " menu");
    for (const a of menu.actions) assert.ok(Turn.localPlan(a.cmd, world), k + ": " + a.label);
  }
  for (const k of Object.values(S.TOOLS)) assert.ok(Icons.has(k.icon), k.name + " icon");
  for (const it of Object.values(S.ITEMS)) assert.ok(Icons.has(it.icon), it.name + " icon");
  assert.ok(Icons.has(S.BUILDINGS.bench.icon));
  assert.ok(I.suggest(man({ tools: tools({ bow: 0 }) }), world).includes("make a bow"));
});

test("painter: workbench draws in both paths and rebuilds the static layers", () => {
  const rec = () => {
    const log = [], x = { fills: [], log };
    for (const m of ["beginPath", "closePath", "stroke", "save", "restore", "ellipse", "drawImage", "setTransform", "clearRect"]) x[m] = () => log.push(m);
    x.fillRect = () => log.push("rect");
    x.moveTo = (a, b) => log.push("m" + a + "," + b); x.lineTo = (a, b) => log.push("l" + a + "," + b);
    x.fill = () => { x.fills.push(x.fillStyle); log.push("f" + x.fillStyle) };
    return x;
  };
  const rows = ["GGG", "GGG", "GGG"], v = Iso.view(3, 3, { lift: 34 });
  const draw = o => { const x = rec(); V.drawScene(x, v, rows, { player: { x: 2, y: 2 }, time: 1, ...o }); return x };
  assert.ok(draw({ benches: [[0, 0]] }).log.length > draw({}).log.length, "bench paints");
  assert.ok(draw({ act: "dig" }).log.length > draw({}).log.length, "dig pose paints");
  const made = [], makeCanvas = (w, h) => { const cv = { width: w, height: h, ctx: rec() }; cv.getContext = () => cv.ctx; made.push(cv); return cv };
  const cache = {}, cached = o => V.drawScene(rec(), v, rows, { player: { x: 2, y: 2 }, time: 1, cache, makeCanvas, ...o });
  cached({}); const built = made.length;
  cached({ time: 5 }); assert.equal(made.length, built, "time alone rebuilds nothing");
  cached({ benches: [[0, 0]] }); assert.ok(made.length > built, "a workbench rebuilds the static layers");
});
