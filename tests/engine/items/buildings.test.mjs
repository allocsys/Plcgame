import test from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import I from "../../../engine/planning/intent.js";
import Craft from "../../../engine/items/craft.js";
import Tiles from "../../../engine/world/tiles.js";
import Journal from "../../../engine/story/journal.js";
import Hud from "../../../engine/story/hud.js";
import Turn from "../../../engine/story/turn.js";
import Mood from "../../../engine/character/mood.js";
import Iso from "../../../view/iso/iso.js";
import V from "../../../view/iso/isoview.js";


const world = S.genWorld(7);
const tilesOf = c => { const out = []; for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.tile(world, x, y) === c) out.push([x, y]); return out };
const GRASS = tilesOf("G"), WATER = tilesOf("W")[0], FOREST = tilesOf("F")[0];
const man = (o = {}) => Object.assign(S.newGame(world, { bg: "office" }),
  { x: GRASS[0][0], y: GRASS[0][1], hunger: 90, thirst: 90, warmth: 90, energy: 90 }, o);
const act = (s, a, rng = () => 0.3) => S.doAct(s, world, a, rng);
const plan = (s, steps, rng = () => 0.3) => S.runPlan(s, world, S.sanitizePlan({ steps }, world), rng);
const rich = s => (Object.assign(s.inv, { wood: 40, leaves: 40, stones: 40, hides: 5, berries: 10 }), s.batches.berries = [[10, s.time]], s);
// A weather seed whose named days all have the wanted weather, so weather tests are deterministic.
const seedFor = (code, days) => { for (let seed = 1; seed < 5000; seed++) if (days.every(d => S.weatherOfDay(seed, d) === code)) return seed; throw new Error(code) };
const advance = (s, n) => { for (let i = 0; i < n; i++) { if (i % 12 === 0) Object.assign(s, { hunger: 95, thirst: 95, warmth: 95, energy: 95, hp: 20 }); S.tick(s, "work", () => 0.999, world); } };

test("buildings: recipes are paid, duplicates and caps refused, wrong ground refused", () => {
  for (const [kind, ground] of [["storage", "G"], ["firepit", "G"], ["lookout", "G"], ["garden", "G"]]) {
    const s = rich(man()), before = { ...s.inv }, r = act(s, kind);
    assert.ok(r.ok, kind + ": " + r.msg);
    for (const [k, n] of Object.entries(S.BUILDINGS[kind].make)) assert.equal(s.inv[k], before[k] - n, kind + " pays " + k);
    assert.match(act(s, kind).msg, /already/, kind + " twice on one tile");
    const wet = rich(man({ x: WATER[0], y: WATER[1] }));
    assert.match(act(wet, kind).msg, /will not take|cannot build/, kind + " on water");
    const poor = man();
    assert.match(act(poor, kind).msg, /You need/, kind + " without materials");
    const capped = rich(man());
    const list = { storage: "stores", firepit: "firepits", lookout: "lookouts", garden: "gardens" }[kind];
    capped[list] = GRASS.slice(1, 1 + S.BUILDINGS[kind].max).map(([x, y]) =>
      kind === "storage" ? { x, y, food: {} } : kind === "garden" ? { x, y, planted: null, done: null } : [x, y]);
    assert.match(act(capped, kind).msg, /more than/, kind + " at its cap");
  }
  const sand = tilesOf("S")[0];
  assert.match(act(rich(man({ x: sand[0], y: sand[1] })), "garden").msg, /will not take|cannot build/, "no garden in sand");
  assert.ok(act(rich(man({ x: sand[0], y: sand[1] })), "lookout").ok, "a lookout stands on sand");
});

test("hut: upgrade needs a shelter, prep builds one first, rest/warmth/predators/mood improve", () => {
  const bare = rich(man());
  assert.match(act(bare, "hut").msg, /shelter here first/);
  const r = plan(bare, [{ act: "hut" }]);
  assert.deepEqual(bare.huts, [bare.x + "," + bare.y]); assert.deepEqual(bare.shelters, bare.huts, "a hut is still a shelter");
  assert.ok(r.events.some(e => e.act === "shelter") && r.events.some(e => e.act === "hut"));
  assert.match(act(bare, "hut").msg, /already have a hut/);
  assert.match(act(bare, "shelter").msg, /already have a hut/);

  const hut = man({ shelters: [GRASS[0].join(",")], huts: [GRASS[0].join(",")] });
  const shelter = man({ shelters: [GRASS[0].join(",")] });
  const bedHut = man({ shelters: [GRASS[0].join(",")], huts: [GRASS[0].join(",")], beds: [GRASS[0].join(",")] });
  assert.equal(S.restQuality(bedHut, world), S.HUT_REST);
  assert.ok(S.restQuality(hut, world) > S.restQuality(shelter, world), "hut rests better than a lean-to");
  hut.time = shelter.time = 66; // night of day 3, predators about
  assert.ok(S.predatorRisk(hut, world) < S.predatorRisk(shelter, world) / 2, "solid walls keep predators off");
  const drivers = Mood.target(hut, S.moodContext(hut, world)).drivers;
  assert.ok(drivers.some(d => /proper hut/.test(d.label) && d.delta === 10), "mood comfort");
  assert.match(S.statusText(hut, world), /You are in your hut/);
  hut.energy = 30; assert.match(act(hut, "sleep").msg, /hut/);
});

test("storage pit: capacity, oldest batches first, stamps preserved and credited back", () => {
  const s = man({ time: 100, stores: [{ x: GRASS[0][0], y: GRASS[0][1], food: {} }] });
  s.inv.berries = 8; s.batches.berries = [[3, 40], [5, 90]];
  s.inv.cooked = 8; s.batches.cooked = [[8, 95]];
  const r = act(s, "stash");
  assert.ok(r.ok, r.msg);
  assert.equal(S.storedFood(s), S.STORE_CAP, "pit holds 12");
  assert.deepEqual(s.stores[0].food.berries, [[3, 40, 101], [5, 90, 101]], "oldest first, stamps kept, put-in time recorded");
  assert.deepEqual(s.stores[0].food.cooked, [[4, 95, 101]], "the rest fills the pit");
  assert.equal(s.inv.cooked, 4);
  assert.match(act(s, "stash").msg, /full/);

  const back = man({ time: 50, stores: [{ x: GRASS[0][0], y: GRASS[0][1], food: { berries: [[2, 0, 10]] } }] });
  assert.ok(act(back, "retrieve").ok);
  assert.deepEqual(back.batches.berries, [[2, 20]], "half the pit time is credited back to the stamp");
  const round = man({ time: 30, stores: [{ x: GRASS[0][0], y: GRASS[0][1], food: {} }] });
  round.inv.berries = 2; round.batches.berries = [[2, 12]];
  act(round, "stash"); act(round, "retrieve");
  assert.deepEqual(round.batches.berries, [[2, 12]], "an immediate round trip keeps the stamp");
  assert.match(act(man(), "stash").msg, /no food to store|storage pit/);
});

test("storage pit: stored food ages at half rate and still rots in the end", () => {
  const clear = seedFor("clear", [4, 7]);
  const pack = man({ time: 80, wseed: clear }); pack.inv.berries = 3; pack.batches.berries = [[3, 0]];
  S.tick(pack, "work", () => 0.999, world);
  assert.equal(pack.inv.berries, 0, "berries stamped at 0 are gone by 80 in the pack (life 72)");
  const pit = man({ time: 80, wseed: clear, stores: [{ x: GRASS[0][0], y: GRASS[0][1], food: { berries: [[3, 0, 0]] } }] });
  S.tick(pit, "work", () => 0.999, world);
  assert.equal(S.storedFood(pit), 3, "the same berries in the pit are only 40 ticks old");
  pit.time = 150; S.tick(pit, "work", () => 0.999, world);
  assert.equal(S.storedFood(pit), 0, "but they rot eventually");
});

test("planner and prep use the pit: stash surplus, retrieve when hungry, eat/cook fetch first", () => {
  const surplus = man({ x: FOREST[0], y: FOREST[1], stores: [{ x: FOREST[0], y: FOREST[1], food: {} }] });
  surplus.inv.berries = 8; surplus.batches.berries = [[8, 0]];
  assert.ok(plan(surplus, [{ act: "chop" }]).events.some(e => e.act === "stash"), "surplus is stashed before labour");
  const hungry = man({ x: FOREST[0], y: FOREST[1], hunger: 40, stores: [{ x: FOREST[0], y: FOREST[1], food: { berries: [[4, 0, 0]] } }] });
  assert.ok(plan(hungry, [{ act: "chop" }]).events.some(e => e.act === "retrieve"), "stored food is fetched when hungry");
  const eat = man({ hunger: 50, stores: [{ x: GRASS[0][0], y: GRASS[0][1], food: { berries: [[4, 0, 0]] } }] });
  const er = plan(eat, [{ act: "eat" }]);
  assert.ok(er.events.some(e => e.act === "retrieve") && er.events.some(e => e.act === "eat" && e.ok));
  assert.equal(S.storedFood(eat), 0); assert.equal(eat.inv.berries, 3, "fetched four, ate one");
  const cook = man({ fires: [{ x: GRASS[0][0], y: GRASS[0][1], until: 20 }], stores: [{ x: GRASS[0][0], y: GRASS[0][1], food: { fish: [[2, 0, 0]] } }] });
  const cr = plan(cook, [{ act: "cook" }]);
  assert.ok(cr.events.some(e => e.act === "retrieve") && cook.inv.cooked > 0, "cooking fetches raw food from the pit");
});

test("firepit: longer fires, higher stoke cap, storm lighting, gentler drain, faster smoking", () => {
  const pit = rich(man({ firepits: [[GRASS[0][0], GRASS[0][1]]] }));
  assert.ok(act(pit, "fire").ok);
  assert.equal(pit.fires[0].until - pit.time, S.FIRE_TICKS_PIT);
  const open = rich(man());
  assert.ok(act(open, "fire").ok);
  assert.equal(open.fires[0].until - open.time, S.FIRE_TICKS);
  assert.ok(S.FIRE_TICKS_PIT > S.FIRE_TICKS);

  const stoke = man({ firepits: [[GRASS[0][0], GRASS[0][1]]], fires: [{ x: GRASS[0][0], y: GRASS[0][1], until: 22 }] });
  stoke.inv.wood = 5; S.stokeFire(stoke, false);
  assert.equal(stoke.fires[0].until, S.FIRE_TICKS_PIT, "stoking a pit fire caps at 30, not 20");

  const storm = seedFor("storm", [2]);
  const inStorm = rich(man({ time: 24, wseed: storm, firepits: [[GRASS[0][0], GRASS[0][1]]] }));
  assert.ok(act(inStorm, "fire").ok, "a pit fire lights in a storm");
  assert.match(act(rich(man({ time: 24, wseed: storm })), "fire").msg, /storm snuffs/);
  const drain = (withPit) => {
    const s = man({ time: 24, wseed: storm, fires: [{ x: GRASS[0][0], y: GRASS[0][1], until: 54 }], firepits: withPit ? [[GRASS[0][0], GRASS[0][1]]] : [] });
    S.tick(s, "work", () => 0.999, world); return s.fires[0].until;
  };
  assert.ok(drain(true) > drain(false), "storm drain is gentler in a pit");

  const smoke = (withPit) => {
    const s = man({ racks: [[GRASS[0][0], GRASS[0][1]]], fires: [{ x: GRASS[0][0], y: GRASS[0][1], until: 90 }],
      firepits: withPit ? [[GRASS[0][0], GRASS[0][1]]] : [], drying: [{ x: GRASS[0][0], y: GRASS[0][1], kind: "fish", n: 1, done: 24 }] });
    advance(s, 4); return s.drying[0]?.done ?? 0;
  };
  assert.ok(smoke(true) < smoke(false), "a pit fire smokes faster");
});

test("lookout: forecast, discovery reach, climb scan, early predator sign, safer nights", () => {
  const at = GRASS[0], s = man({ lookouts: [[at[0], at[1]]] });
  const ground = man();
  assert.ok(S.forecast(s).accuracy > S.forecast(ground).accuracy + 0.1, "the sky reads better from the platform");

  const site = S.sites ? null : null;
  const climb = man({ lookouts: [[at[0], at[1]]] });
  const r = act(climb, "climb");
  assert.ok(r.ok && /lookout/.test(r.msg) && /tomorrow/.test(r.msg), r.msg);
  assert.match(act(man(), "climb").msg, /no lookout/);

  // Discovery reach 2 from a lookout, 1 from the ground: park beside a camp two tiles away.
  const campAt = [at[0] + 2, at[1]];
  const mk = lookouts => man({ lookouts, camps: [{ x: campAt[0], y: campAt[1], found: false, spoiled: 0, loot: { inv: {}, gear: [], wear: {}, tools: {} }, journal: [] }] });
  const fromGround = mk([]); S.discover(fromGround, [], world);
  assert.equal(fromGround.camps[0].found, false);
  const fromLookout = mk([[at[0], at[1]]]); S.discover(fromLookout, [], world);
  assert.equal(fromLookout.camps[0].found, true, "spotted from the platform");

  const night2 = man({ time: 24 + 16, lookouts: [[at[0], at[1]]] });
  S.tick(night2, "work", () => 0.999, world);
  assert.equal(night2.predators.sign, 2, "sign read a night early from the lookout");
  const hut = man({ time: 66, shelters: [at.join(",")], huts: [at.join(",")] });
  const platform = man({ time: 66, lookouts: [[at[0], at[1]]] });
  const exposed = man({ time: 66 });
  assert.ok(S.predatorRisk(platform, world) < S.predatorRisk(exposed, world), "he sees them coming");
  assert.ok(S.predatorRisk(hut, world) < S.predatorRisk(platform, world));
});

test("garden: plant, weather-paced growth, harvest, overripe rot, planner tends it", () => {
  const s = rich(man({ time: 48, gardens: [{ x: GRASS[0][0], y: GRASS[0][1], planted: null, done: null }] }));
  const berries = s.inv.berries;
  assert.ok(act(s, "plant").ok);
  assert.equal(s.inv.berries, berries - S.PLANT_BERRIES);
  assert.match(act(s, "plant").msg, /already growing/);
  assert.match(act(s, "harvest").msg, /not ripe/);
  s.wseed = seedFor("rain", [3, 4, 5]);
  advance(s, 60);
  assert.ok(S.gardenRipe(s, s.gardens[0]), "rain brings the crop on inside 60 ticks (nominal 72)");
  const before = s.inv.berries;
  assert.ok(act(s, "harvest").ok);
  assert.equal(s.inv.berries, before + S.GARDEN_YIELD);
  assert.equal(s.gardens[0].planted, null, "the plot is clear again");

  const slow = man({ time: 48, gardens: [{ x: GRASS[0][0], y: GRASS[0][1], planted: 48, done: 48 + S.GROW_TICKS }], wseed: seedFor("cold", [3, 4, 5]) });
  advance(slow, 72);
  assert.equal(S.gardenRipe(slow, slow.gardens[0]), false, "a cold snap holds the crop back");

  const ripe = man({ time: 200, gardens: [{ x: GRASS[0][0], y: GRASS[0][1], planted: 0, done: 72 }] });
  S.tick(ripe, "work", () => 0.999, world);
  assert.equal(ripe.gardens[0].planted, null, "left far too long, the crop rots where it grew");

  const hungry = man({ x: FOREST[0], y: FOREST[1], hunger: 55, gardens: [{ x: FOREST[0], y: FOREST[1], planted: 0, done: 0 }] });
  assert.ok(plan(hungry, [{ act: "chop" }]).events.some(e => e.act === "harvest"), "planner harvests a ripe plot when hungry");
  const plantPlan = man({ gardens: [{ x: GRASS[0][0], y: GRASS[0][1], planted: null, done: null }] });
  plantPlan.inv.berries = 5; plantPlan.batches.berries = [[5, 0]];
  assert.ok(plan(plantPlan, [{ act: "plant" }]).events.some(e => e.act === "plant" && e.ok));
});

test("camp aging: hut follows its shelter, firepit remains, stores and gardens age", () => {
  const at = GRASS[0], key = at.join(",");
  const prev = man({ time: 48, shelters: [key], huts: [key], firepits: [[at[0], at[1]]], lookouts: [[at[0], at[1]]],
    stores: [{ x: at[0], y: at[1], food: { dried: [[2, 0, 0]], berries: [[3, 0, 0]] } }],
    gardens: [{ x: at[0], y: at[1], planted: 0, done: 72 }] });
  const g = S.legacyGame(world, { bg: "office" }, prev, 6, []);
  assert.deepEqual(g.firepits, [[at[0], at[1]]], "stone remains");
  assert.ok(g.huts.every(h => g.shelters.includes(h)), "no hut without its shelter");
  if (g.stores.length) {
    assert.equal(S.storedFood(g), 2, "dried food keeps at half rate over a short gap; berries do not");
  }
  if (g.gardens.length) assert.ok(g.gardens[0].planted == null || S.gardenRipe(g, g.gardens[0]), "the crop ripened or rotted, never still growing");
  const far = S.legacyGame(world, { bg: "office" }, prev, 90, []);
  assert.deepEqual(far.firepits, [[at[0], at[1]]]);
  assert.ok(far.huts.every(h => far.shelters.includes(h)));
  if (far.gardens.length) assert.equal(far.gardens[0].planted, null, "a season on, the crop is gone");
});

test("old saves default empty; corrupt building fields are cleaned", () => {
  const old = S.cleanState({ time: 50, hunger: 70 }, world);
  assert.deepEqual([old.huts, old.stores, old.firepits, old.lookouts, old.gardens], [[], [], [], [], []]);
  const at = GRASS[0], key = at.join(",");
  const s = S.cleanState({ time: 100, x: at[0], y: at[1], shelters: [key], huts: [key, "1,1", key, "junk"],
    stores: [{ x: at[0], y: at[1], food: { berries: [[30, 90, 95], [2, 500, 600]], wood: [[5, 0, 0]] } }, { x: WATER[0], y: WATER[1], food: {} }],
    firepits: [[at[0], at[1]], [at[0], at[1]], [99, 99]], lookouts: [[at[0], at[1]]],
    gardens: [{ x: at[0], y: at[1], planted: 10, done: 99999 }, { x: WATER[0], y: WATER[1], planted: 1, done: 2 }] }, world);
  assert.deepEqual(s.huts, [key], "huts must sit on shelters, once");
  assert.equal(s.stores.length, 1, "no pit in the sea");
  assert.ok(S.storedFood(s) <= S.STORE_CAP, "overfull pits are trimmed");
  assert.ok(!s.stores[0].food.wood, "only food is stored");
  for (const b of s.stores[0].food.berries) assert.ok(b[1] <= b[2] && b[2] <= 100, "stamps clamped");
  assert.deepEqual(s.firepits, [[at[0], at[1]]]);
  assert.equal(s.gardens.length, 1);
  assert.ok(s.gardens[0].done <= 100 + S.GROW_TICKS + 1, "growth is clamped");
  const round = S.cleanState(JSON.parse(JSON.stringify(rich(man({ shelters: [key], huts: [key] })))), world);
  assert.deepEqual(round.huts, [key], "buildings round-trip");
});

test("surfaces: intent, craft, tiles, journal, HUD scene and badges, goto kinds", () => {
  const cases = { "upgrade my shelter to a hut": "hut", "build a storage pit": "storage", "stash food in the pit": "stash",
    "retrieve food from the pit": "retrieve", "build a stone firepit": "firepit", "build a lookout": "lookout",
    "climb the lookout": "climb", "build a garden plot": "garden", "plant berries": "plant", "harvest the garden": "harvest" };
  for (const [text, a] of Object.entries(cases)) assert.equal(I.parse(text).steps[0].act, a, text);
  for (const kind of ["hut", "storage", "firepit", "lookout", "garden"])
    assert.deepEqual(S.sanitizePlan({ steps: [{ act: "goto", to: kind }] }, world).steps, [{ act: "goto", to: kind }]);

  const s = rich(man({ shelters: [GRASS[0].join(",")] }));
  const opts = Craft.options(s, world);
  for (const a of ["hut", "storage", "firepit", "lookout", "garden", "stash", "retrieve", "climb", "plant", "harvest"])
    assert.ok(opts.some(o => o.act === a), "craft entry " + a);
  assert.ok(opts.find(o => o.act === "hut").enabled, "rich castaway can upgrade");
  assert.equal(Craft.options(man(), world).find(o => o.act === "lookout").enabled, false);

  const at = GRASS[0];
  const built = man({ shelters: [at.join(",")], huts: [at.join(",")], stores: [{ x: at[0], y: at[1], food: { berries: [[3, 0, 0]] } }],
    firepits: [[at[0], at[1]]], lookouts: [[at[0], at[1]]], gardens: [{ x: at[0], y: at[1], planted: 0, done: 0 }] });
  assert.match(Tiles.describe(built, world, { i: at[0], j: at[1] }), /hut.*storage pit.*stone firepit.*lookout.*garden/s);
  built.x = at[0] + 1; // tap from beside it, not standing on it (that opens craft)
  assert.equal(Tiles.action(built, world, { i: at[0], j: at[1] }).steps.at(-1).act, "sleep", "tapping the hut sleeps (it outranks the plot on the same tile)");
  const plotOnly = man({ x: at[0] + 1, y: at[1], gardens: [{ x: at[0], y: at[1], planted: 0, done: 0 }] });
  assert.equal(Tiles.action(plotOnly, world, { i: at[0], j: at[1] }).steps.at(-1).act, "harvest", "tapping a ripe garden harvests");
  built.x = at[0];
  const journal = Journal.journal({ g: built, world, mem: {} }).flatMap(b => [b.text || "", ...(b.items || [])]).join("\n");
  assert.match(journal, /Buildings/); assert.match(journal, /hut at/); assert.match(journal, /storage pit at/);
  const scene = Hud.scene(built, world);
  assert.deepEqual(scene.huts, [[at[0], at[1], 1, 0]], "scene hut carries tent capacity/insulation"); assert.equal(scene.gardens[0].ripe, true);
  const after = Hud.after(scene, { act: "garden", ok: true });
  assert.equal(after.gardens.length, 2, "playback scene picks up the new plot");
  assert.equal(Hud.after(scene, { act: "harvest", ok: true }).gardens[0].ripe, false, "and a harvest empties it");
  assert.ok(Hud.badges(built, world).some(b => /hut/.test(b.text)));
  assert.match(S.statusText(built, world), /Storage pits.*3\/12/);
  assert.match(Turn.itemMenu("wood", s, world).actions.map(a => a.label).join(), /hut/i);
});

test("painter: buildings draw, hut replaces the tent, cache rebuilds on building changes", () => {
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
  const bare = draw({});
  for (const [name, o] of [["hut", { shelters: [[0, 0]], huts: [[0, 0]] }], ["store", { stores: [[0, 0]] }],
    ["firepit", { firepits: [[0, 0]] }], ["lookout", { lookouts: [[0, 0]] }],
    ["garden", { gardens: [{ x: 0, y: 0, planted: true, ripe: true }] }]])
    assert.ok(draw(o).log.length > bare.log.length, name + " paints");
  assert.ok(!draw({ shelters: [[0, 0]], huts: [[0, 0]] }).fills.includes("#cdb68a"), "no tent canvas under a hut");
  assert.ok(draw({ shelters: [[0, 0]] }).fills.includes("#cdb68a"), "a plain shelter is still a tent");

  const made = [], makeCanvas = (w, h) => { const cv = { width: w, height: h, ctx: rec() }; cv.getContext = () => cv.ctx; made.push(cv); return cv };
  const cache = {}, cached = o => V.drawScene(rec(), v, rows, { player: { x: 2, y: 2 }, time: 1, cache, makeCanvas, ...o });
  cached({}); const built = made.length;
  cached({ time: 5 }); assert.equal(made.length, built, "time alone rebuilds nothing");
  cached({ lookouts: [[0, 0]] }); assert.ok(made.length > built, "a lookout rebuilds the static layers");
  const again = made.length;
  cached({ lookouts: [[0, 0]], gardens: [{ x: 1, y: 0, planted: false, ripe: false }] });
  assert.ok(made.length > again, "a garden rebuilds");
  const third = made.length;
  cached({ lookouts: [[0, 0]], gardens: [{ x: 1, y: 0, planted: true, ripe: true }] });
  assert.ok(made.length > third, "a garden ripening rebuilds");
});

test("fireplace upgrades: clay hearth then stone fireplace, longer fires, weather kept out", () => {
  const [x, y] = GRASS[0];
  const s = rich(man()); Object.assign(s.inv, { clay: 4, bricks: 6, planks: 2 });
  assert.match(act(s, "hearth").msg, /no firepit here/);
  assert.ok(act(s, "firepit").ok);
  Object.assign(s.inv, { clay: 4, bricks: 6, planks: 2 }); // bricks pay the stone share first, so restock
  assert.equal(S.fireLevelAt(s, x, y), 1);
  assert.ok(act(s, "hearth").ok, "clay hearth");
  assert.equal(S.fireLevelAt(s, x, y), 2); assert.equal(s.inv.clay, 0); assert.equal(s.inv.bricks, 4);
  assert.ok(act(s, "hearth").ok, "stone fireplace");
  assert.equal(S.fireLevelAt(s, x, y), 3);
  assert.match(act(s, "hearth").msg, /as good as fire gets/);
  // A lit fireplace fire holds 65 ticks; a stoked log adds 20.
  const lit = rich(man({ firepits: [[x, y, 3]] })); assert.ok(act(lit, "fire").ok);
  assert.equal(lit.fires[0].until - lit.time, 65);
  const stoke = man({ firepits: [[x, y, 3]], fires: [{ x, y, until: 30 }] }); stoke.inv.wood = 5;
  assert.ok(S.stokeFire(stoke)); assert.equal(stoke.fires[0].until, 50);
  // Storm drain on top of the tick: bare fire loses 2, firepit 1, hearth and fireplace 0.
  const storm = seedFor("storm", [2]);
  const drain = lv => { const g = man({ time: 24, wseed: storm, fires: [{ x, y, until: 100 }], firepits: lv ? [[x, y, lv]] : [] });
    S.tick(g, "work", () => 0.999, world); return 100 - g.fires[0].until; };
  assert.equal(drain(0), 2); assert.equal(drain(1), 1); assert.equal(drain(2), 0); assert.equal(drain(3), 0);
  // Levels survive a save round-trip; junk levels clamp.
  const clean = S.cleanState({ ...man(), firepits: [[x, y, 3]] }, world);
  assert.deepEqual(clean.firepits, [[x, y, 3]]);
  assert.deepEqual(S.cleanState({ ...man(), firepits: [[x, y, 99]] }, world).firepits, [[x, y, 3]]);
  assert.deepEqual(S.cleanState({ ...man(), firepits: [[x, y]] }, world).firepits, [[x, y]], "old saves stay level 1");
  // Intent + craft panel know the upgrade.
  assert.equal(I.parse("upgrade the fireplace").steps[0].act, "hearth");
  const g = rich(man({ firepits: [[x, y]] })); g.inv.clay = 4; g.inv.bricks = 2;
  assert.ok(Craft.options(g).find(o => o.act === "hearth").enabled);
});
