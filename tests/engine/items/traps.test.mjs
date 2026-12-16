import test from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import T from "../../../engine/story/turn.js";
import I from "../../../engine/planning/intent.js";
import Hud from "../../../engine/story/hud.js";
import Craft from "../../../engine/items/craft.js";
import Tiles from "../../../engine/world/tiles.js";
import Journal from "../../../engine/story/journal.js";
import V from "../../../view/iso/isoview.js";
import Iso from "../../../view/iso/iso.js";
import Icons from "../../../view/icons.js";

const world = S.genWorld(7), OK = () => 0.3, NEVER = () => 0.999;
const tilesOf = code => { const out = []; for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.tile(world, x, y) === code) out.push([x, y]); return out; };
const grass = tilesOf("G")[0], forest = tilesOf("F")[0], sand = tilesOf("S").find(([x, y]) => S.nearTile(world, x, y, "W"));
const shore = (() => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.walkable(world, x, y) && S.nearTile(world, x, y, "W")) return [x, y]; })();
const man = (o = {}) => Object.assign(S.newGame(world, { bg: "office" }), { x: grass[0], y: grass[1], hunger: 90, thirst: 90, warmth: 90, energy: 90 }, o);
const run = (g, steps, rng = OK) => S.runPlan(g, world, S.sanitizePlan({ steps }, world), rng);
const trap = (o = {}) => ({ x: grass[0], y: grass[1], kind: "snare", set: 0, checked: 0, uses: 6, ...o });
// A snare on the grass that has caught by `at`, found by scanning set times (the roll is seeded, so this is the same every run).
const caughtTrap = (at = 100) => {
  for (let set = at - 24; set > at - 400; set--) {
    const t = trap({ set, checked: set }), out = S.trapOutcome(man({ time: at }), world, t, at);
    if (out.kind === "caught") return { t, out };
  }
  throw new Error("no caught trap found");
};

test("set a snare: 2 wood and 2 leaves on forest or grass, one to a tile, at most four", () => {
  const g = man(); g.inv.wood = 9; g.inv.leaves = 9;
  const e = S.doAct(g, world, "set", OK, { item: "snare" });
  assert.equal(e.ok, true); assert.match(e.msg, /set a snare/);
  assert.equal(g.inv.wood, 7); assert.equal(g.inv.leaves, 7);
  assert.deepEqual(g.traps, [{ x: grass[0], y: grass[1], kind: "snare", set: g.time, checked: g.time, uses: S.TRAPS.snare.uses }]);
  assert.match(S.doAct(g, world, "set", OK, { item: "snare" }).msg, /already have a trap here/);
  const onSand = man({ x: sand[0], y: sand[1] }); onSand.inv.wood = 9; onSand.inv.leaves = 9;
  assert.match(S.doAct(onSand, world, "set", OK, { item: "snare" }).msg, /needs forest or grass/);
  const poor = man(); poor.inv.wood = 1; poor.inv.leaves = 9;
  assert.match(S.doAct(poor, world, "set", OK, { item: "snare" }).msg, /need 2 wood and 2 leaves/);
  const full = man({ traps: tilesOf("G").slice(0, 4).map(([x, y]) => trap({ x, y })) });
  full.x = tilesOf("G")[4][0]; full.y = tilesOf("G")[4][1]; full.inv.wood = 9; full.inv.leaves = 9;
  assert.equal(full.traps.length, S.MAX_TRAPS);
  assert.match(S.doAct(full, world, "set", OK, { item: "snare" }).msg, /more than 4 traps/);
  assert.equal(Craft.options(full).find(o => o.name === "Set a snare").enabled, false, "the craft panel knows the cap");
  const capped = run(full, [{ act: "set", item: "snare" }]);
  assert.ok(!capped.events.some(e => e.act === "goto"), "refused in place, not after a walk");
});

test("set a fish trap beside water for 3 wood and 3 leaves; unnamed, the place decides", () => {
  const g = man({ x: shore[0], y: shore[1] }); g.inv.wood = 9; g.inv.leaves = 9;
  assert.equal(S.doAct(g, world, "set", OK, { item: "fishtrap" }).ok, true);
  assert.equal(g.inv.wood, 6); assert.equal(g.inv.leaves, 6); assert.equal(g.traps[0].kind, "fishtrap");
  const inland = man(); inland.inv.wood = 9; inland.inv.leaves = 9;
  if (!S.nearTile(world, grass[0], grass[1], "W")) assert.match(S.doAct(inland, world, "set", OK, { item: "fishtrap" }).msg, /needs water next to it/);
  const unnamed = man({ x: sand[0], y: sand[1] }); unnamed.inv.wood = 9; unnamed.inv.leaves = 9;
  S.doAct(unnamed, world, "set", OK, {});
  assert.equal(unnamed.traps[0].kind, "fishtrap", "on sand by the water, an unnamed trap is a fish trap");
  const inWoods = man({ x: forest[0], y: forest[1] }); inWoods.inv.wood = 9; inWoods.inv.leaves = 9;
  S.doAct(inWoods, world, "set", OK, {});
  assert.equal(inWoods.traps[0].kind, "snare");
  // A plan walks to a suitable tile and gathers the materials first.
  const walker = man({ x: sand[0], y: sand[1] });
  const r = run(walker, [{ act: "set", item: "snare" }]);
  assert.equal(walker.traps.length, 1, r.events.map(e => e.msg).join(" "));
  assert.ok(["F", "G"].includes(S.tile(world, walker.traps[0].x, walker.traps[0].y)));
});

test("the same seed, tile and set time always give the same result, whatever the turn's rng says", () => {
  const { t, out } = caughtTrap();
  assert.deepEqual(S.trapOutcome(man({ time: 100 }), world, { ...t }, 100), out);
  const check = rng => { const g = man({ time: 100, traps: [{ ...t }] }); const e = S.doAct(g, world, "check", rng); return [e.msg, g.inv.meat, g.batches.meat]; };
  assert.deepEqual(check(OK), check(NEVER), "no roll is drawn from the turn's rng");
  // Longer left, likelier caught, and no likelier after a day: over many set times the catch rate rises then holds.
  const rate = elapsed => { let n = 0; for (let set = 0; set < 300; set++) if (S.trapOutcome(man(), world, trap({ set, checked: set }), set + elapsed).kind === "caught") n++; return n; };
  assert.ok(rate(6) < rate(12) && rate(12) < rate(24), "the chance grows with time left");
  assert.equal(rate(24) > 100 && rate(24) < 220, true, "about half of day-old snares have caught: " + rate(24));
});

test("a catch is stocked stamped when it was caught, takes from the tile, and the trap is reset", () => {
  const { t, out } = caughtTrap();
  const g = man({ time: 100, traps: [{ ...t }] });
  g.inv.meat = 1; g.batches.meat = [[1, 98]]; // fresher meat already in the pack
  const e = S.doAct(g, world, "check", OK);
  assert.equal(e.ok, true); assert.match(e.msg, /has caught small game/); assert.match(e.msg, /reset it/);
  assert.equal(g.inv.meat, 2);
  assert.deepEqual(g.batches.meat, [[1, out.catchAt], [1, 98]], "the catch keeps its own age, oldest first");
  assert.equal(g.traps[0].uses, 5); assert.equal(g.traps[0].checked, 100); assert.ok(g.traps[0].set > 100, "reset after the check");
  assert.ok(S.usedAt(g, "hunt", grass[0], grass[1]) >= 1, "the catch depletes the tile like a hunt");
});

test("a catch left too long is robbed", () => {
  const { t, out } = caughtTrap();
  assert.equal(S.trapOutcome(man(), world, { ...t }, out.catchAt + 24).kind, "caught", "a day in the trap is still his");
  const late = out.catchAt + 72;
  assert.equal(S.trapOutcome(man(), world, { ...t }, late).kind, "robbed", "three days in the trap is gone");
  const g = man({ time: late, traps: [{ ...t }] });
  const e = S.doAct(g, world, "check", OK);
  assert.equal(e.ok, false); assert.match(e.msg, /got to your snare first/);
  assert.equal(g.inv.meat, 0); assert.ok(S.usedAt(g, "hunt", grass[0], grass[1]) >= 1, "the robbed catch still came out of the tile");
});

test("a trap breaks after its uses, and a just-set trap is not wasted by checking it", () => {
  const { t } = caughtTrap();
  const last = man({ time: 100, traps: [{ ...t, uses: 1 }] });
  const e = S.doAct(last, world, "check", OK);
  assert.equal(e.ok, true, "the last check still counts, like a tool's last use");
  assert.deepEqual(last.traps, []); assert.ok(e.notes.some(n => n.includes("breaks apart")), e.notes.join(" "));
  const fresh = man({ time: 50, traps: [trap({ set: 50, checked: 50 })] });
  assert.match(S.doAct(fresh, world, "check", OK).msg, /only just set/);
  assert.equal(fresh.traps[0].uses, 6, "no use spent");
  const none = man();
  assert.match(S.doAct(none, world, "check", OK).msg, /no trap here/);
});

test("traps respect tile depletion: none set on a spent tile, thinner pickings catch less", () => {
  const g = man(); g.inv.wood = 9; g.inv.leaves = 9;
  g.used = { ["hunt:" + grass[0] + "," + grass[1]]: [3, 0] };
  assert.match(S.doAct(g, world, "set", OK, { item: "snare" }).msg, /game has moved off/);
  const caught = units => { let n = 0; for (let set = 0; set < 300; set++) { const used = units ? { ["hunt:" + grass[0] + "," + grass[1]]: [units, set + 24] } : {}; const h = man({ time: set + 24, used }); if (S.trapOutcome(h, world, trap({ set, checked: set }), set + 24).kind === "caught") n++; } return n; };
  assert.ok(caught(2.9) < caught(0), "a hunted-out tile catches less");
});

test("the planner checks a due trap within 6 tiles when hungry, before other food work", () => {
  const hungry = man({ time: 100, hunger: 40, x: forest[0], y: forest[1], traps: [trap({ x: forest[0], y: forest[1], set: 76, checked: 76 })] });
  const r = run(hungry, [{ act: "chop" }]);
  const acts = r.events.map(e => e.act);
  assert.ok(acts.includes("check") && acts.indexOf("check") < acts.indexOf("chop"), acts.join(","));
  assert.ok(r.events.some(e => e.msg.includes("check it first")));
  const fed = man({ time: 100, hunger: 90, x: forest[0], y: forest[1], traps: [trap({ x: forest[0], y: forest[1], set: 76, checked: 76 })] });
  assert.ok(!run(fed, [{ act: "chop" }]).events.some(e => e.act === "check"), "not hungry, no detour");
  const fresh = man({ time: 100, hunger: 40, x: forest[0], y: forest[1], traps: [trap({ x: forest[0], y: forest[1], set: 96, checked: 96 })] });
  assert.ok(!run(fresh, [{ act: "chop" }]).events.some(e => e.act === "check"), "a fresh trap is left alone");
  const farTile = tilesOf("G").find(([x, y]) => Math.abs(x - forest[0]) + Math.abs(y - forest[1]) > 10);
  const far = man({ time: 100, hunger: 40, x: forest[0], y: forest[1], traps: [trap({ x: farTile[0], y: farTile[1], set: 76, checked: 76 })] });
  assert.ok(!run(far, [{ act: "chop" }]).events.some(e => e.act === "check"), "a trap far away is not fetched");
  const both = man({ time: 100, traps: [trap({ set: 76, checked: 76 }), trap({ x: farTile[0], y: farTile[1], set: 40, checked: 40 })] });
  run(both, [{ act: "check" }]);
  assert.equal(both.traps[0].uses, 5, "the due trap underfoot is checked");
  assert.equal(both.traps[1].uses, 6, "not the older one across the island");
});

test("old saves have no traps; corrupt traps are dropped, deduped and clamped", () => {
  const save = JSON.parse(JSON.stringify(T.fresh(3)));
  delete save.g.traps;
  assert.deepEqual(T.cleanSave(save).g.traps, []);
  const bad = T.cleanSave({ ...JSON.parse(JSON.stringify(T.fresh(7))), g: { ...T.fresh(7).g, time: 100, traps: [
    trap({ set: 90, checked: 80, uses: 99 }), trap({ set: 90, checked: 80 }), // duplicate tile
    trap({ x: sand[0], y: sand[1] }), // a snare on sand
    trap({ kind: "net" }), trap({ x: 999, y: 0 }), trap({ x: forest[0], y: forest[1], set: 500, checked: 500, uses: 0 }),
    { x: shore[0], y: shore[1], kind: "fishtrap", set: 10, checked: 99, uses: 3 }
  ] } });
  assert.deepEqual(bad.g.traps, [
    { x: grass[0], y: grass[1], kind: "snare", set: 90, checked: 80, uses: 6 },
    { x: shore[0], y: shore[1], kind: "fishtrap", set: 10, checked: 10, uses: 3 }
  ]);
});

test("abandoned camps: traps weather like racks and lose uses with the months", () => {
  const prev = man({ time: 100, traps: [trap({ set: 90, checked: 90 })] });
  const soon = S.legacyGame(world, { bg: "office" }, prev, 3, []);
  assert.equal(soon.traps.length, 1, "a trap stands after a few days");
  assert.equal(soon.traps[0].uses, 6); assert.equal(soon.traps[0].set, soon.time, "sprung and empty, set afresh");
  const late = S.legacyGame(world, { bg: "office" }, prev, 150, []);
  assert.deepEqual(late.traps, [], "months on, it has rotted away");
  const month = S.legacyGame(world, { bg: "office" }, prev, 30, []);
  assert.ok(!month.traps.length || month.traps[0].uses === 5, "a month out costs a use, if it stands at all");
});

test("plain commands, suggestions, craft, taps, journal and the scene know about traps", () => {
  assert.deepEqual(I.parse("set a snare").steps, [{ act: "set", item: "snare" }]);
  assert.deepEqual(I.parse("make a fish trap").steps, [{ act: "set", item: "fishtrap" }]);
  assert.deepEqual(I.parse("set a net").steps, [{ act: "set", item: "fishtrap" }]);
  assert.deepEqual(I.parse("set a trap").steps, [{ act: "set" }]);
  assert.deepEqual(I.parse("check the traps").steps, [{ act: "check" }]);
  assert.deepEqual(I.parse("go to the trap").steps, [{ act: "goto", to: "trap" }]);
  assert.deepEqual(S.sanitizePlan({ steps: [{ act: "set", item: "net" }, { act: "set", item: "snare" }, { act: "check" }] }, world).steps,
    [{ act: "set" }, { act: "set", item: "snare" }, { act: "check" }], "the AI's trap kind is validated");
  const g = man({ time: 100, traps: [trap({ set: 76, checked: 76 })] });
  assert.ok(I.suggest(g, world).includes("check the traps"));
  for (const c of I.suggest(g, world)) assert.ok(I.parse(c), c + " parses");
  const rich = man(); rich.inv.wood = 9; rich.inv.leaves = 9;
  assert.equal(Craft.options(rich).find(o => o.name === "Set a snare").enabled, true);
  assert.equal(Craft.options(rich).find(o => o.name === "Check traps").enabled, false);
  assert.equal(Craft.options(g).find(o => o.name === "Check traps").enabled, true);
  assert.ok(Icons.has("snare") && Icons.has("fishtrap"));
  const away = man({ time: 100, traps: [trap({ set: 76, checked: 76 })] }); away.x = grass[0] + 2;
  assert.equal(Tiles.action(away, world, { i: grass[0], j: grass[1] }).label, "check the trap");
  assert.match(Tiles.describe(away, world, { i: grass[0], j: grass[1] }), /snare set/);
  const journal = Journal.journal({ g, mem: null });
  assert.ok(journal.some(b => b.tag === "h3" && b.text === "Traps"));
  assert.ok(journal.some(b => b.items?.some(l => l.includes("snare at " + grass[0] + "," + grass[1]))));
  assert.deepEqual(Hud.scene(g).traps, [{ x: grass[0], y: grass[1], kind: "snare" }]);
  assert.deepEqual(Hud.after({ player: { x: 1, y: 2 }, fires: [], shelters: [] }, { kind: "work", act: "set", ok: true, item: "fishtrap" }).traps,
    [{ x: 1, y: 2, kind: "fishtrap" }]);
  assert.match(S.statusText(g, world), /Traps set \(check to collect\): snare at/);
  const menu = T.itemMenu("wood", rich, world);
  assert.ok(menu.actions.some(a => a.label === "Set a snare") && menu.actions.some(a => a.label === "Set a fish trap"));
});

test("traps are drawn, and adding one rebuilds the static layers", () => {
  const rows = ["GGG", "GGG", "GGG"], v = Iso.view(3, 3, { lift: 34 });
  const fills = o => { const x = { fills: [] }; for (const m of ["beginPath", "closePath", "stroke", "save", "restore", "ellipse", "moveTo", "lineTo", "fillRect"]) x[m] = () => {}; x.fill = () => x.fills.push(x.fillStyle); V.drawScene(x, v, rows, o); return x.fills; };
  assert.ok(fills({ traps: [{ x: 1, y: 1, kind: "snare" }] }).length > fills({}).length, "a snare adds paint");
  assert.ok(fills({ traps: [{ x: 1, y: 1, kind: "fishtrap" }] }).includes("#a9825a"), "a fish trap is woven basket colour");
  assert.deepEqual(fills({ traps: [{ x: 9, y: 9, kind: "snare" }] }), fills({}), "off-map traps are ignored");
  // Cached path: the trap is static, so it is painted into a band and a new trap invalidates the cache.
  const rec = () => { const x = { fills: [], log: [] };
    for (const m of ["beginPath", "closePath", "stroke", "save", "restore", "ellipse", "drawImage", "setTransform", "clearRect"]) x[m] = () => x.log.push(m);
    x.fillRect = () => x.log.push("rect"); x.moveTo = x.lineTo = () => {}; x.fill = () => x.fills.push(x.fillStyle); return x; };
  const made = [], makeCanvas = (w, h) => { const cv = { width: w, height: h, ctx: rec() }; cv.getContext = () => cv.ctx; made.push(cv); return cv; };
  const cache = {}, o = { player: { x: 0, y: 0 }, time: 1, cache, makeCanvas };
  V.drawScene(rec(), v, rows, o); const built = made.length;
  V.drawScene(rec(), v, rows, { ...o, time: 2 });
  assert.equal(made.length, built, "time alone rebuilds nothing");
  V.drawScene(rec(), v, rows, { ...o, traps: [{ x: 1, y: 1, kind: "snare" }] });
  assert.ok(made.length > built, "a set trap rebuilds the static layers");
  assert.ok(made.flatMap(cv => cv.ctx.fills).includes("#7d9b4a"), "the snare is painted into a static layer");
});
