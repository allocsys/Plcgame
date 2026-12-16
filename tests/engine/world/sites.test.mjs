import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import Sites from "../../../engine/world/sites.js";
import T from "../../../engine/story/turn.js";
import I from "../../../engine/planning/intent.js";
import P from "../../../engine/planning/planner.js";
import Hud from "../../../engine/story/hud.js";
import Craft from "../../../engine/items/craft.js";
import Tiles from "../../../engine/world/tiles.js";
import Journal from "../../../engine/story/journal.js";
import Story from "../../../engine/story/story.js";
import Mem from "../../../engine/story/memory.js";
import V from "../../../view/iso/isoview.js";
import Iso from "../../../view/iso/iso.js";

const world = S.genWorld(7), SAFE = () => 0.99;
const at = kind => S.siteOf(world, kind);
const man = (o = {}) => Object.assign(S.newGame(world, { bg: "office" }), { hunger: 90, thirst: 90, warmth: 90, energy: 90 }, o);
const seen = (...kinds) => Object.fromEntries(Sites.KINDS.map(k => [k, { seen: kinds.includes(k), looted: false }]));
const run = (g, steps, rng = SAFE) => S.runPlan(g, world, S.sanitizePlan({ steps }, world), rng);

test("placement is deterministic, on walkable ground that suits each site, away from the start", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const w = S.genWorld(seed), ss = Sites.sites(w);
    assert.equal(ss.length, 3, "seed " + seed);
    assert.deepEqual(ss.map(p => p.kind), ["wreck", "cave", "spring"]);
    assert.equal(new Set(ss.map(p => p.x + "," + p.y)).size, 3, "no two share a tile, seed " + seed);
    for (const p of ss) {
      assert.ok(S.walkable(w, p.x, p.y), p.kind + " walkable, seed " + seed);
      assert.ok(Math.abs(p.x - w.start[0]) + Math.abs(p.y - w.start[1]) >= 6, p.kind + " away from the start, seed " + seed);
    }
    const [wreck, cave, spring] = ss;
    assert.equal(S.tile(w, wreck.x, wreck.y), "S", "the wreck is on sand, seed " + seed);
    assert.ok(S.nearTile(w, wreck.x, wreck.y, "W"), "the wreck is by the water, seed " + seed);
    assert.ok("RH".includes(S.tile(w, cave.x, cave.y)), "the cave is in rocks or hills, seed " + seed);
    assert.ok(!S.nearTile(w, spring.x, spring.y, "W"), "the spring is inland, seed " + seed);
    assert.deepEqual(Sites.sites(S.genWorld(seed)), ss, "the same seed hides them in the same places");
  }
  for (const n of [12, 16, 48]) { // small and large islands still get their three
    const w = S.genWorld(3, n, n);
    assert.equal(Sites.sites(w).length, 3);
    assert.ok(Sites.sites(w).every(p => S.walkable(w, p.x, p.y)));
  }
});

test("an old save has found nothing, and only seen/looted are kept", () => {
  const g = man(); delete g.sites;
  assert.deepEqual(S.cleanState(g, world).sites, Sites.emptySites());
  const junk = man({ sites: { wreck: { seen: true, looted: "yes", x: 1 }, cave: 4, bogus: { seen: true } } });
  assert.deepEqual(S.cleanState(junk, world).sites, {
    wreck: { seen: true, looted: false }, cave: { seen: false, looted: false }, spring: { seen: false, looted: false }
  });
  const save = T.cleanSave({ v: T.SAVE_V, world, g: man() });
  assert.deepEqual(save.g.sites, Sites.emptySites(), "a save with no sites field loads");
  // A new castaway on the same island has found nothing, but the wreck stays looted.
  const prev = man({ sites: { wreck: { seen: true, looted: true }, cave: { seen: true, looted: false }, spring: { seen: true, looted: false } } });
  const next = S.legacyGame(world, { bg: "office" }, prev, 30, []);
  assert.deepEqual(next.sites, { wreck: { seen: false, looted: true }, cave: { seen: false, looted: false }, spring: { seen: false, looted: false } });
});

test("a site is discovered on approach, once, with a journal entry and a story lead and no moment", () => {
  const g = man(), wr = at("wreck");
  const r = run(g, [{ act: "goto", x: wr.x, y: wr.y }]);
  const finds = r.events.filter(e => e.act === "find" && e.site === "wreck");
  assert.equal(finds.length, 1); assert.match(finds[0].msg, /wrecked boat/);
  assert.equal(g.sites.wreck.seen, true);
  const again = run(g, [{ act: "wait" }]);
  assert.ok(!again.events.some(e => e.site), "not found twice");
  const journal = Journal.journal({ g, world, mem: Mem.emptyMem() }).flatMap(b => b.items || [b.text]);
  assert.ok(journal.some(l => l.includes("wreck at " + wr.x + "," + wr.y)), journal.join(" | "));
  const S2 = { g, world, mem: Mem.emptyMem(), h: [], seen: [], nightDay: 0 };
  const list = Story.mark(S2, { injury: 0, illness: 0 }, r);
  assert.ok(!list.some(m => /wreck|remains/.test(m)), "discovery alone earns no AI call: " + list);
  assert.ok(S2.mem.facts.some(f => /wrecked boat/.test(f)), "the lead is in story memory: " + S2.mem.facts);
  assert.deepEqual(T.findFacts(finds), [Sites.SITES.wreck.lead]);
});

test("goto and search only work for a place he has found; plain commands parse", () => {
  const g = man();
  const r = run(g, [{ act: "goto", to: "wreck" }]);
  assert.match(r.events.map(e => e.msg).join(" "), /not found the wreck yet/);
  assert.deepEqual([g.x, g.y], world.start, "he does not beeline to a place he has never seen");
  assert.match(run(g, [{ act: "search", item: "cave" }]).events.map(e => e.msg).join(" "), /not found the cave yet/);
  for (const [cmd, step] of [["go to the wreck", { act: "goto", to: "wreck" }], ["go to the cave", { act: "goto", to: "cave" }],
    ["head to the spring", { act: "goto", to: "spring" }], ["search the wreck", { act: "search", item: "wreck" }],
    ["search the cave", { act: "search", item: "cave" }], ["loot the shipwreck", { act: "search", item: "wreck" }],
    ["explore the cavern", { act: "search", item: "cave" }], ["search", { act: "search" }]])
    assert.deepEqual(I.parse(cmd).steps, [step], cmd);
  const found = man({ sites: seen("spring") });
  run(found, [{ act: "goto", to: "spring" }]);
  assert.deepEqual([found.x, found.y], [at("spring").x, at("spring").y]);
  assert.ok(S.KINDS.includes("wreck") && S.atKind(found, world, "spring", found.x, found.y));
  assert.match(S.statusText(found, world), /spring at \d+,\d+/);
  assert.ok(Craft.options(found).some(o => o.name === "Search the spring" && o.enabled));
  assert.ok(!Craft.options(man()).some(o => o.name.startsWith("Search") && o.enabled), "nothing to search before it is found");
});

test("the wreck loots once: wood, a container, a knife and a garment", () => {
  const wr = at("wreck"), g = man({ x: wr.x, y: wr.y, sites: seen("wreck") });
  const e = S.doAct(g, world, "search", SAFE, { item: "wreck" });
  assert.equal(e.ok, true); assert.match(e.msg, /6 wood, a clay pot, a stone knife and a jacket/);
  assert.equal(g.inv.wood, 6); assert.equal(g.inv.pot, 1);
  assert.equal(g.tools.knife, S.TOOLS.knife.uses);
  assert.ok(g.gear.includes("jacket")); assert.equal(g.wear.jacket, S.GARMENTS.jacket.life);
  assert.equal(g.injury, 0, "a careful search in fair weather");
  const again = S.doAct(g, world, "search", SAFE, { item: "wreck" });
  assert.equal(again.ok, false); assert.match(again.msg, /picked clean/);
  assert.equal(g.inv.wood, 6, "loot comes once");
  // A knife already in hand is not doubled, and a jacket already worn is not looted again.
  const h = man({ x: wr.x, y: wr.y, sites: seen("wreck"), gear: [], worn: { body: "jacket", head: null } });
  h.tools.knife = S.TOOLS.knife.uses;
  assert.match(S.doAct(h, world, "search", SAFE, { item: "wreck" }).msg, /6 wood and a clay pot\./);
});

test("searching the wreck can hurt, and a storm makes it likelier", () => {
  const wr = at("wreck");
  const searchAt = time => { const g = man({ x: wr.x, y: wr.y, time, sites: seen("wreck") }); S.doAct(g, world, "search", () => 0.25, { item: "wreck" }); return g; };
  assert.equal(searchAt(0).injury, 0, "the same roll is safe in fair weather");
  let stormDay = 0;
  for (let d = 2; d < 60 && !stormDay; d++) if (S.weatherOfDay(world.seed, d) === "storm") stormDay = d;
  assert.ok(stormDay, "this island has a storm day");
  const g = searchAt((stormDay - 1) * S.DAY_LEN);
  assert.equal(S.weatherOf(g), "storm");
  assert.equal(g.injury, 1, "and hurts in a storm");
  assert.equal(g.sites.wreck.looted, true, "he still gets the loot");
});

test("the spring is clean unlimited water: drink and fill there count clean", () => {
  const sp = at("spring"), g = man({ x: sp.x, y: sp.y, thirst: 30, sites: seen("spring") });
  g.inv.flask = 1;
  assert.deepEqual(S.waterAt(g, world, sp.x, sp.y), { kind: "spring", name: "spring water", pollution: 0 });
  const e = S.doAct(g, world, "drink", () => 0); // even the worst roll cannot make spring water ill
  assert.match(e.msg, /spring water/); assert.equal(g.illness, 0); assert.ok(g.thirst > 80);
  g.thirst = 30;
  assert.match(S.doAct(g, world, "fill", SAFE).msg, /spring water: 2 clean, 0 dirty/);
  assert.deepEqual(g.water, { clean: 2, dirty: 0, risk: 0 });
  // No kettle by habit at the spring, even for someone who knows to boil.
  const boiler = man({ x: sp.x, y: sp.y, thirst: 40, sites: seen("spring"), lessons: { boil: 9 } });
  const r = run(boiler, [{ act: "drink" }]);
  assert.ok(!r.events.some(e => e.act === "fire"), r.events.map(e => e.msg).join(" "));
  assert.ok(r.events.some(e => /spring water/.test(e.msg)));
  // The planner counts a found spring as water in reach; an unfound one is no supply at all.
  const near = man({ x: sp.x, y: sp.y });
  const q = { within: (s, k, n) => !!S.findNear(world, s, k, n), isNight: S.isNight, weather: S.weatherOf };
  const thirst = P.NEEDS.find(n => n.key === "thirst");
  assert.equal(thirst.supply(man({ x: sp.x, y: sp.y, sites: seen("spring") }), q), "ready");
  assert.notEqual(thirst.supply(near, q), "ready", "unfound, the spring is not a supply (and no shore is within 4)");
});

test("the cave shelters like a built shelter, and its stones can be gathered", () => {
  const cv = at("cave"), g = man({ x: cv.x, y: cv.y, energy: 40, sites: seen("cave") });
  assert.ok(S.caveHere(g, world) && S.sheltered(g, world));
  assert.equal(S.restQuality(g, world), 1);
  const r = run(g, [{ act: "sleep" }]);
  assert.ok(r.events.some(e => /sleep in the cave/.test(e.msg)), r.events.map(e => e.msg).join(" "));
  assert.equal(g.stiff, 0, "no stiffness from the cave floor");
  assert.ok(g.energy >= 85, "a full rest: " + g.energy);
  assert.match(S.doAct(g, world, "shelter", SAFE).msg, /cave already shelters/);
  assert.ok(S.atKind(g, world, "stones", cv.x, cv.y) && S.atKind(g, world, "shelter", cv.x, cv.y));
  // A bed in the cave is the best rest there is, even on rock.
  const h = man({ x: cv.x, y: cv.y, sites: seen("cave") }); h.inv.leaves = 9;
  assert.match(S.doAct(h, world, "bed", SAFE).msg, /bed of leaves in the cave/);
  assert.equal(S.restQuality(h, world), 1.15);
  // Sleep walks back to a found cave close by instead of building.
  const near = man({ x: cv.x, y: cv.y, energy: 40, sites: seen("cave") });
  near.x = Math.max(0, cv.x - 2);
  if (S.walkable(world, near.x, near.y)) {
    run(near, [{ act: "sleep" }]);
    assert.deepEqual([near.x, near.y], [cv.x, cv.y]);
    assert.deepEqual(near.shelters, [], "no shelter built when the cave is close");
  }
});

test("searching the cave turns up stones, risky in the dark without a fire, and depletes", () => {
  const cv = at("cave");
  const dark = man({ x: cv.x, y: cv.y, sites: seen("cave") });
  const e = S.doAct(dark, world, "search", () => 0, { item: "cave" });
  assert.equal(e.ok, true); assert.match(e.msg, /loose stones/); assert.ok(dark.inv.stones >= 2);
  assert.equal(dark.injury, 1, "a fall in the dark");
  const lit = man({ x: cv.x, y: cv.y, sites: seen("cave"), fires: [{ x: cv.x, y: cv.y, until: 99 }] });
  S.doAct(lit, world, "search", () => 0, { item: "cave" });
  assert.equal(lit.injury, 0, "a fire shows the way");
  assert.ok(lit.inv.stones >= 2);
  const spentMan = man({ x: cv.x, y: cv.y, sites: seen("cave"), used: { ["gather:" + cv.x + "," + cv.y]: [9, 0] } });
  assert.match(S.doAct(spentMan, world, "search", SAFE, { item: "cave" }).msg, /picked clean/);
  // A plain search walks to the nearest found place.
  const walker = man({ sites: seen("cave") });
  run(walker, [{ act: "search" }]);
  assert.deepEqual([walker.x, walker.y], [cv.x, cv.y]);
  assert.ok(walker.inv.stones >= 2);
});

test("found places are on the map and in the scene; unfound ones are not, and the cache rebuilds", () => {
  const g = man({ sites: seen("wreck") });
  assert.deepEqual(Hud.scene(g, world).sites, [{ x: at("wreck").x, y: at("wreck").y, kind: "wreck", looted: false }]);
  assert.deepEqual(Hud.scene(man(), world).sites, []);
  assert.match(Tiles.describe(g, world, { i: at("wreck").x, j: at("wreck").y }), /wreck/);
  assert.doesNotMatch(Tiles.describe(man(), world, { i: at("wreck").x, j: at("wreck").y }), /wreck/);
  const tap = Tiles.action(g, world, { i: at("wreck").x, j: at("wreck").y });
  assert.equal(tap.label, "search the wreck");
  // Painter: sites paint in both paths, and appearing or being looted rebuilds the static layers.
  const rows = world.rows, v = Iso.view(24, 24, { lift: 34 });
  const rec = () => { const x = { fills: [], log: [] };
    for (const m of ["beginPath", "closePath", "stroke", "save", "restore", "ellipse", "drawImage", "setTransform", "clearRect"]) x[m] = () => x.log.push(m);
    x.fillRect = () => {}; x.moveTo = x.lineTo = () => {}; x.fill = () => x.fills.push(x.fillStyle); return x; };
  const plain = rec(); V.drawScene(plain, v, rows, { player: { x: 3, y: 9 } });
  const withSites = rec(); V.drawScene(withSites, v, rows, { player: { x: 3, y: 9 }, sites: Hud.scene(man({ sites: seen("wreck", "cave", "spring") }), world).sites });
  assert.ok(withSites.fills.length > plain.fills.length + 20, "hull, cave mouth and pool are painted");
  const made = [], makeCanvas = (w2, h2) => { const cv = { width: w2, height: h2, ctx: rec() }; cv.getContext = () => cv.ctx; made.push(cv); return cv; };
  const cache = {}, draw = sites => V.drawScene(rec(), v, rows, { player: { x: 3, y: 9 }, sites, cache, makeCanvas });
  draw([]); const built = made.length;
  draw([{ x: at("wreck").x, y: at("wreck").y, kind: "wreck", looted: false }]);
  assert.ok(made.length > built, "finding the wreck rebuilds the static layers");
  const rebuilt = made.length;
  draw([{ x: at("wreck").x, y: at("wreck").y, kind: "wreck", looted: false }]);
  assert.equal(made.length, rebuilt, "the same sites do not rebuild");
  draw([{ x: at("wreck").x, y: at("wreck").y, kind: "wreck", looted: true }]);
  assert.ok(made.length > rebuilt, "looting it rebuilds too");
});
