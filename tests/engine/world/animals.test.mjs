import test from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import Mood from "../../../engine/character/mood.js";
import I from "../../../engine/planning/intent.js";
import Tiles from "../../../engine/world/tiles.js";
import Journal from "../../../engine/story/journal.js";
import Turn from "../../../engine/story/turn.js";
import V from "../../../view/iso/isoview.js";
import Iso from "../../../view/iso/iso.js";
import Icons from "../../../view/icons.js";
const world = S.genWorld(7);
const spot = kind => S.animals(world).find(a => a.kind === kind);
const man = (o = {}) => Object.assign(S.newGame(world), { time: 4, hunger: 90, thirst: 90, warmth: 90, energy: 90 }, o);
const at = (kind, o = {}) => { const a = spot(kind); return man({ x: a.x, y: a.y, ...o }); };
// A roll sequence, then safe rolls forever (ticks and trains draw from the same rng).
const seq = (...vals) => { let i = 0; return () => i < vals.length ? vals[i++] : 0.99; };
const WIN = () => seq(0.2); // a plain success, outside the stroke-of-luck slice

test("placement: deterministic, on fitting ground, shore animal beside water, no shared tiles", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const w = S.genWorld(seed), a = S.animals(w);
    assert.deepEqual(a, S.animals(S.genWorld(seed)), "seed " + seed + " is deterministic");
    assert.equal(new Set(a.map(p => p.x + "," + p.y)).size, a.length, "no two animals share a tile");
    for (const [kind, d] of Object.entries(S.ANIMALS)) {
      const mine = a.filter(p => p.kind === kind);
      assert.equal(mine.length, d.spots, seed + ": " + kind + " fills its spots on a full island");
      for (const p of mine) {
        assert.ok(d.homes.includes(S.tile(w, p.x, p.y)), kind + " on " + S.tile(w, p.x, p.y));
        if (d.shore && kind !== "fish") assert.ok(S.nearTile(w, p.x, p.y, "W"), kind + " beside water");
        if (kind === "fish") assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => S.walkable(w, p.x + dx, p.y + dy)), "shoal beside land");
      }
    }
  }
  // Deer, boar and fish kept their old spots: the new kinds are placed after them.
  assert.deepEqual(S.animals(world).slice(0, 11).map(a => a.kind + a.x + "," + a.y),
    ["deer8,23", "deer21,22", "deer11,3", "deer2,14", "boar11,15", "boar21,6", "boar13,18", "fish7,8", "fish12,10", "fish10,6", "fish7,10"]);
// (seed 7's deer, boar and shoals, exactly where they sat before the new animals)
  const small = { rows: Array(12).fill("G".repeat(12)), start: [0, 0], seed: 3 };
  assert.ok(S.animals(small).length < S.animals(world).length, "fewer animals on a small map");
  assert.equal(S.gameAt(world, spot("crab").x, spot("crab").y), null, "crabs are foraged, not hunted");
  assert.equal(S.animalAt(world, spot("crab").x, spot("crab").y), "crab");
  assert.equal(S.gameAt(world, spot("goat").x, spot("goat").y), "goat");
});

test("hunt yields: goat meat and hide, turtle meat and shell, bird meat and feathers, snake meat", () => {
  const goat = at("goat"), e1 = S.doAct(goat, world, "hunt", WIN());
  assert.equal(e1.ok, true); assert.match(e1.msg, /bring down a goat and keep the hide/);
  assert.equal(goat.inv.meat, 2); assert.equal(goat.inv.hides, 1);
  const turtle = at("turtle"), e2 = S.doAct(turtle, world, "hunt", WIN());
  assert.match(e2.msg, /bring down a turtle and keep the shell/);
  assert.equal(turtle.inv.meat, 2); assert.equal(turtle.inv.shell, 1);
  const bird = at("bird"), e3 = S.doAct(bird, world, "hunt", WIN());
  assert.match(e3.msg, /bring down a bird and keep the feathers/);
  assert.equal(bird.inv.meat, 1); assert.equal(bird.inv.feathers, 2);
  const snake = at("snake"), e4 = S.doAct(snake, world, "hunt", seq(0.2, 0.99));
  assert.match(e4.msg, /bring down a snake/); assert.equal(snake.inv.meat, 1); assert.equal(snake.injury, 0);
  // A knife butchers cleanly, as with deer: one more meat, a second hide off a goat, no second shell.
  const keen = at("goat"); keen.tools.knife = 10; S.doAct(keen, world, "hunt", WIN());
  assert.deepEqual([keen.inv.meat, keen.inv.hides], [3, 2]);
  const keenT = at("turtle"); keenT.tools.knife = 10; S.doAct(keenT, world, "hunt", WIN());
  assert.deepEqual([keenT.inv.meat, keenT.inv.shell], [3, 1]);
  // Odds: a slow turtle is an easier shot than open forest, a bird a harder one.
  const forest = (() => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.tile(world, x, y) === "F" && !S.gameAt(world, x, y)) return man({ x, y }); })();
  assert.ok(S.chance(at("turtle"), "hunt", world) > S.chance(forest, "hunt", world) + 0.2);
  assert.ok(S.chance(at("bird"), "hunt", world) < S.chance(at("deer"), "hunt", world));
});

test("snake bite: likelier on a failed hunt, halved by sneaking, venom may sicken", () => {
  const won = at("snake"), e1 = S.doAct(won, world, "hunt", seq(0.2, 0.01, 0.1));
  assert.equal(e1.ok, true); assert.match(e1.msg, /It bites you, and the venom makes you ill/);
  assert.deepEqual([won.injury, won.illness, won.inv.meat], [1, 1, 1], "meat kept, wound and venom taken");
  const lost = at("snake"), e2 = S.doAct(lost, world, "hunt", seq(0.99, 0.01, 0.99));
  assert.equal(e2.ok, false); assert.match(e2.msg, /snake strikes.*It bites you\./);
  assert.deepEqual([lost.injury, lost.illness, lost.inv.meat], [1, 0, 0]);
  const bold = at("snake"); S.doAct(bold, world, "hunt", seq(0.99, 0.3, 0.99));
  assert.equal(bold.injury, 1, "a 0.3 bite roll lands at the full 40%");
  const quiet = at("snake"), e3 = S.doAct(quiet, world, "hunt", seq(0.99, 0.3), { sneak: true });
  assert.equal(quiet.injury, 0, "sneaking halves the bite chance, so the same roll misses");
  assert.match(e3.msg, /slides away/);
  // Over many seeded hunts the bite is a real but survivable risk, and sneaking cuts it.
  const bites = sneak => { let n = 0; for (let i = 0; i < 400; i++) { const g = at("snake"); S.doAct(g, world, "hunt", S.seeded(i * 31 + 7), sneak ? { sneak: true } : {}); if (g.injury) n++; } return n; };
  assert.ok(bites(false) > 40 && bites(false) < 200, "bites happen: " + bites(false));
  assert.ok(bites(true) < bites(false), "sneaking helps: " + bites(true) + " < " + bites(false));
});

test("forage: crabs off the shore, eggs and feathers at a nest, depletion applies", () => {
  const crab = at("crab"), e1 = S.doAct(crab, world, "forage", seq(0.3));
  assert.equal(e1.ok, true); assert.match(e1.msg, /gather 1 crab from the shore/);
  assert.equal(crab.inv.crab, 1); assert.equal(crab.inv.berries, 0, "no berries on the sand");
  assert.ok(S.usedAt(crab, "forage", crab.x, crab.y) > 0, "the shore is worked out like any forage ground");
  const spentCrab = at("crab"); S.take(spentCrab, "forage"); S.take(spentCrab, "forage"); S.take(spentCrab, "forage"); S.take(spentCrab, "forage");
  assert.match(S.doAct(spentCrab, world, "forage", seq(0.1)).msg, /picked clean/);
  assert.equal(S.atKind(spentCrab, world, "crabs", spentCrab.x, spentCrab.y), false, "a picked-clean shore is skipped");
  const nest = at("bird"), e2 = S.doAct(nest, world, "forage", seq(0.3, 0.5, 0.99, 0.99, 0.1, 0.1, 0.1));
  assert.equal(e2.ok, true); assert.match(e2.msg, /2 eggs from a nest and a feather/);
  assert.deepEqual([nest.inv.eggs, nest.inv.feathers], [2, 1]);
  assert.ok(nest.inv.berries > 0, "the usual haul comes too");
  const grass = (() => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.tile(world, x, y) === "G" && !S.animalAt(world, x, y)) return man({ x, y }); })();
  assert.ok(S.chance(at("crab"), "forage", world) > S.chance(grass, "forage", world), "crabs are easy pickings");
  // A hunted-out turtle tile is spent like any game tile.
  const turtle = at("turtle"); S.take(turtle, "hunt"); S.take(turtle, "hunt"); S.take(turtle, "hunt");
  assert.match(S.doAct(turtle, world, "hunt", WIN()).msg, /game has moved off/);
});

test("new foods: cook, dry, eat raw at their own risk, spoil on their own clocks, mood variety", () => {
  const cook = man(); cook.inv.crab = 2; cook.inv.eggs = 1;
  cook.fires = [{ x: cook.x, y: cook.y, until: cook.time + 20 }];
  const e = S.doAct(cook, world, "cook", seq());
  assert.equal(e.ok, true); assert.deepEqual([cook.inv.crab, cook.inv.eggs, cook.inv.cooked], [0, 0, 3]);
  const dry = man(); dry.inv.crab = 2; dry.racks = [[dry.x, dry.y]];
  assert.match(S.doAct(dry, world, "dry", seq()).msg, /hang 2 crab on the rack/);
  assert.equal(dry.drying[0].kind, "crab");
  const rawCrab = man({ hunger: 40 }); rawCrab.inv.crab = 1;
  assert.match(S.doAct(rawCrab, world, "eat", seq(0.3), { item: "crab" }).msg, /raw crab.*makes you ill/, "crab is riskier than meat raw");
  const rawEgg = man({ hunger: 40 }); rawEgg.inv.eggs = 1;
  const eggEat = S.doAct(rawEgg, world, "eat", seq(0.3), { item: "eggs" });
  assert.doesNotMatch(eggEat.msg, /makes you ill/, "the same roll is safe for an egg");
  assert.equal(rawEgg.illness, 0);
  // Crab turns in two days, eggs keep four.
  const stale = man({ time: 0 }); S.stock(stale, "crab", 1, 0); S.stock(stale, "eggs", 1, 0); stale.time = 47;
  const notes = S.tick(stale, "work", () => 0.99, world);
  assert.deepEqual([stale.inv.crab, stale.inv.eggs], [0, 1]);
  assert.ok(notes.some(n => /crab has rotted/.test(n)), notes.join("|"));
  assert.ok(S.spoiled(Object.assign(man({ time: 20 }), { inv: { ...man().inv, crab: 1 }, batches: { crab: [[1, 0]] } }), "crab"), "crab is risky after 18 ticks");
  // Variety: crab and eggs are their own kinds at the table.
  const varied = man({ meals: [{ kind: "berries", at: 4 }, { kind: "crab", at: 4 }] });
  assert.ok(Mood.ate(varied, "eggs").some(n => /well-fed/.test(n)), "three kinds well-feed him");
  const mono = man();
  for (let i = 0; i < 4; i++) Mood.ate(mono, "crab");
  assert.ok(Mood.has(mono, "homesick"), "nothing but raw crab is monotony");
});

test("shell carries a drink but cannot boil; feathers sew a cloak", () => {
  const g = at("crab"); g.inv.shell = 1;
  assert.equal(S.waterCap(g), 1);
  assert.equal(S.canBoil(g), false);
  const filled = S.doAct(g, world, "fill", seq());
  assert.equal(filled.ok, true, filled.msg);
  assert.equal(S.waterCarried(g), 1);
  g.fires = [{ x: g.x, y: g.y, until: g.time + 20 }];
  assert.match(S.doAct(g, world, "boil", seq()).msg, /pot or a bamboo flask/, "a shell cannot boil");
  g.water = { clean: 1, dirty: 0, risk: 0 }; g.thirst = 40;
  assert.match(S.doAct(g, world, "drink", seq()).msg, /from your turtle shell/);
  const menu = Turn.itemMenu("shell", Object.assign(man(), { inv: { ...man().inv, shell: 1 } }), world);
  assert.match(menu.info, /holds 1 drink; a shell carries water but cannot boil it/);
  const sew = man(); sew.inv.feathers = 6; sew.inv.leaves = 2;
  const made = S.doAct(sew, world, "make", seq(), { item: "feathercloak" });
  assert.equal(made.ok, true, made.msg); assert.equal(sew.worn.body, "feathercloak");
  assert.deepEqual([sew.inv.feathers, sew.inv.leaves], [0, 0]);
  assert.ok(S.clothes(sew).warm > 0.2 && S.clothes(sew).rain > 0.4, "warm and rain-shedding");
  const fmenu = Turn.itemMenu("feathers", Object.assign(man(), { inv: { ...man().inv, feathers: 6, leaves: 2 } }), world);
  assert.ok(fmenu.actions.some(a => a.label === "Make a feather cloak" && !a.why), "the pack menu offers the cloak");
});

test("traps catch what lives on the tile: bird feathers in a snare, crab in a fish trap", () => {
  const caughtAt = (kind, tile) => {
    for (let set = 76; set > -400; set--) {
      const t = { x: tile.x, y: tile.y, kind, set, checked: set, uses: 6 };
      const out = S.trapOutcome(man({ time: 100 }), world, t, 100);
      if (out.kind === "caught") return { t, out };
    }
    throw new Error("no caught " + kind);
  };
  const bird = caughtAt("snare", spot("bird"));
  assert.deepEqual([bird.out.food, bird.out.extra], ["meat", { feathers: 2 }]);
  const g = man({ x: spot("bird").x, y: spot("bird").y, time: 100, traps: [bird.t] });
  const e = S.doAct(g, world, "check", seq());
  assert.match(e.msg, /caught a bird, and you keep the feathers/);
  assert.deepEqual([g.inv.meat, g.inv.feathers], [1, 2]);
  const crab = caughtAt("fishtrap", spot("crab"));
  assert.deepEqual([crab.out.food, crab.out.stock], ["crab", "forage"], "a crab comes out of the forage stock");
  const g2 = man({ x: spot("crab").x, y: spot("crab").y, time: 100, traps: [crab.t] });
  assert.match(S.doAct(g2, world, "check", seq()).msg, /caught a crab/);
  assert.equal(g2.inv.crab, 1);
  assert.ok(S.usedAt(g2, "forage", g2.x, g2.y) > 0, "the shore thins");
});

test("planner: crabs are a raw-food source, named yields walk to the right animal", () => {
  // Cooking with nothing raw rotates fish, hunt, then the crab shore (tries 4 = the third source).
  const cook = S.prerequisite(man(), world, { act: "cook" }, 4);
  assert.deepEqual([cook.act, cook.want?.item], ["forage", "crab"]);
  assert.match(cook.why, /gather crabs/);
  assert.equal(S.approach(man(), world, "forage", { want: { item: "crab", n: 1 } }), "crabs");
  assert.equal(S.approach(man(), world, "forage", { want: { item: "eggs", n: 1 } }), "nest");
  assert.equal(S.approach(man(), world, "forage", { want: { item: "feathers", n: 1 } }), "nest");
  assert.equal(S.approach(man(), world, "hunt", { want: { item: "shell", n: 1 } }), "turtle");
  assert.equal(S.approach(at("crab"), world, "forage", { want: { item: "crab", n: 1 } }), null, "already among the crabs");
  // A hungry man with a crab shore in reach forages rather than only hunting: the eat prep finds food.
  const hungry = man({ hunger: 30 });
  const pre = S.prerequisite(hungry, world, { act: "eat" }, 0);
  assert.ok(["forage", "fish", "hunt"].includes(pre.act), "some food source is chosen: " + pre.act);
  // Feather cloak materials are gathered at a nest first.
  const sew = man(); sew.inv.leaves = 2;
  const gather = S.prerequisite(sew, world, { act: "make", item: "feathercloak" }, 0);
  assert.deepEqual([gather.act, gather.want?.item], ["forage", "feathers"]);
});

test("plain commands, taps, describe, status and journal know the new animals", () => {
  assert.deepEqual(I.parse("hunt goat").steps, [{ act: "hunt" }]);
  assert.deepEqual(I.parse("stalk a snake").steps, [{ act: "hunt", sneak: true }]);
  assert.deepEqual(I.parse("kill the turtle").steps, [{ act: "hunt" }]);
  assert.deepEqual(I.parse("gather crabs").steps, [{ act: "forage" }]);
  assert.deepEqual(I.parse("gather 3 eggs").steps, [{ act: "forage", want: { item: "eggs", n: 3, total: false } }]);
  assert.deepEqual(I.parse("hunt 1 shell").steps, [{ act: "hunt", want: { item: "shell", n: 1, total: false } }]);
  assert.deepEqual(I.parse("make a feather cloak").steps, [{ act: "make", item: "feathercloak" }]);
  assert.deepEqual(I.parse("eat crab").steps, [{ act: "eat" }]);
  const g = man();
  const tap = (kind) => Tiles.action(g, world, { i: spot(kind).x, j: spot(kind).y });
  assert.equal(tap("crab").label, "gather crabs");
  assert.equal(tap("bird").label, "gather eggs");
  assert.equal(tap("goat").label, "hunt the goat");
  assert.equal(tap("snake").label, "hunt the snake");
  assert.match(Tiles.describe(g, world, { i: spot("bird").x, j: spot("bird").y }), /bird's nest/);
  assert.match(Tiles.describe(g, world, { i: spot("crab").x, j: spot("crab").y }), /crabs/);
  assert.match(S.statusText(at("goat"), world), /Sign here: goat tracks\./);
  assert.match(S.statusText(at("snake"), world), /Sign here: a snake coiled\./);
  const journal = Journal.journal({ g: man(), world, mem: {}, legacy: [] });
  const wildlife = journal.find(b => b.tag === "h3" && b.text === "Wildlife");
  assert.ok(wildlife, "journal has a Wildlife section");
  const lines = journal[journal.indexOf(wildlife) + 1].items;
  assert.equal(lines.length, Object.keys(S.ANIMALS).length);
  assert.ok(lines.some(l => /^3 goats on the hills/.test(l)) && lines.some(l => /^4 crabs on the shore/.test(l)), lines.join(" | "));
  for (const icon of ["crab", "egg", "feather", "shell"]) assert.ok(Icons.has(icon), icon + " icon");
});

test("painter: every new animal draws deterministically and animates", () => {
  const rec = () => {
    const log = [], x = { fills: [], log };
    for (const m of ["beginPath", "closePath", "stroke", "save", "restore", "ellipse", "drawImage", "setTransform", "clearRect"]) x[m] = () => log.push(m);
    x.fillRect = () => log.push("rect");
    x.moveTo = (a, b) => log.push("m" + a + "," + b);
    x.lineTo = (a, b) => log.push("l" + a + "," + b);
    x.fill = () => { x.fills.push(x.fillStyle); log.push("f" + x.fillStyle) };
    return x;
  };
  const rows = ["GGG", "GGG", "GGG"], v = Iso.view(3, 3, { lift: 34 });
  const paint = (kind, t) => { const x = rec(); V.drawScene(x, v, rows, { player: { x: 0, y: 0 }, animals: [{ x: 1, y: 1, kind }], time: t }); return x; };
  const colour = { goat: "#b8b0a2", crab: "#c2543f", snake: "#6e8440", turtle: "#5d7040", bird: "#5d84a3" };
  for (const kind of Object.keys(colour)) {
    const a = paint(kind, 1), b = paint(kind, 1), c = paint(kind, 2.3);
    assert.deepEqual(a.log, b.log, kind + " is deterministic at a given time");
    assert.notDeepEqual(a.log, c.log, kind + " animates");
    assert.ok(a.fills.includes(colour[kind]), kind + " paints in its colour");
    assert.ok(a.fills.length > paint("fish", 1).fills.length - 30, kind + " adds its sprite");
  }
});

test("old save: no new saved fields, new items default empty, animals appear anyway", () => {
  const old = JSON.parse(JSON.stringify(man({ time: 50 })));
  for (const k of ["crab", "eggs", "feathers", "shell"]) delete old.actors[0].inv[k];
  delete old.actors[0].batches.crab; delete old.actors[0].batches.eggs;
  const clean = S.cleanState(old, world);
  assert.deepEqual(Object.keys(clean).sort(), Object.keys(S.newGame(world)).sort(), "no new top-level fields");
  assert.deepEqual([clean.inv.crab, clean.inv.eggs, clean.inv.feathers, clean.inv.shell], [0, 0, 0, 0]);
  assert.deepEqual([clean.batches.crab, clean.batches.eggs], [[], []]);
  assert.equal(S.animals(world).length, 27, "the island gains its wildlife with nothing saved");
  // A camp's loot keeps shell and feathers, like hides.
  const camp = S.campOf(Object.assign(man(), { inv: { ...man().inv, shell: 1, feathers: 3, crab: 2 } }), []);
  const aged = S.ageCamp(camp, 24 * 30);
  assert.deepEqual([aged.loot.inv.shell, aged.loot.inv.feathers, aged.loot.inv.crab], [1, 3, undefined]);
});
