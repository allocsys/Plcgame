import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Iso = require("../view/iso.js"), V = require("../view/isoview.js"), Survival = require("../engine/survival.js"), Hud = require("../engine/hud.js");

// A recording stand-in for a canvas 2D context: ops, fills, strokes and ellipses (with the fill that painted them).
function rec() {
  const log = [], x = { fills: [], strokes: [], ellipses: [], log };
  let pending = [];
  for (const m of ["beginPath", "closePath", "save", "restore", "drawImage", "setTransform", "clearRect"]) x[m] = () => log.push(m);
  x.fillRect = () => log.push("rect");
  x.moveTo = (a, b) => log.push("m" + a + "," + b);
  x.lineTo = (a, b) => log.push("l" + a + "," + b);
  x.ellipse = (cx, cy, rx, ry) => { pending.push({ cx, cy, rx, ry }); log.push("e") };
  x.fill = () => { x.fills.push(x.fillStyle); for (const e of pending) x.ellipses.push({ ...e, fill: x.fillStyle }); pending = []; log.push("f" + x.fillStyle) };
  x.stroke = () => { x.strokes.push(x.strokeStyle); log.push("s" + x.strokeStyle) };
  return x;
}
const scene = (rows, o = {}) => { const v = Iso.view(rows[0].length, rows.length, { lift: 34 }), x = rec(); V.drawScene(x, v, rows, o); return { v, x } };
function fakeCanvases() {
  const made = [];
  const makeCanvas = (w, h) => { const cv = { width: w, height: h, ctx: rec() }; cv.getContext = () => cv.ctx; made.push(cv); return cv };
  return { made, makeCanvas, bandFills: () => made.flatMap(cv => cv.ctx.fills) };
}

const TREE_REFL = "rgba(22,64,38,.24)", HUT_REFL = "rgba(146,110,66,.24)", RIPPLE = "rgba(220,242,255,.34)";

test("shore trees and structures reflect in the water in front of them, plain grass does not", () => {
  const forest = ["FFF", "FFF", "WWW"], grass = ["GGG", "GGG", "WWW"];
  assert.ok(scene(forest, { time: 1 }).x.fills.includes(TREE_REFL), "forest reflects");
  assert.ok(!scene(grass, { time: 1 }).x.fills.includes(TREE_REFL), "grass shore has nothing tall to reflect");
  const hut = scene(["GGG", "GGG", "WWW"], { huts: [[1, 1]], time: 1 }).x;
  assert.ok(hut.fills.includes(HUT_REFL), "a hut on the shore reflects");
  assert.equal(V.reflectionSource(forest, null, 1, 2).kind, "tree");
  assert.equal(V.reflectionSource(grass, null, 1, 2), null);
  assert.equal(V.reflectionSource(["WWW", "WWW"], null, 1, 1), null, "open water reflects nothing");
});

test("still reflections bake into the static bands; only capped ripples repaint, and far ones are culled", () => {
  const rows = ["FFFFFF", "FFFFFF", "SSSSSS", "WWWWWW", "WWWWWW", "WWWWWW"];
  const v = Iso.view(6, 6, { lift: 34 }), fake = fakeCanvases(), cache = {};
  const o = { player: { x: 2, y: 2 }, time: 1, cache, makeCanvas: fake.makeCanvas };
  const cold = rec(); V.drawScene(cold, v, rows, o);
  assert.ok(fake.bandFills().includes(TREE_REFL) || fake.bandFills().some(f => f.startsWith("rgba(28,88,52")), "reflection is in a static band");
  const warm = rec(); V.drawScene(warm, v, rows, { ...o, time: 2 });
  assert.ok(!warm.fills.includes(TREE_REFL), "the reflection itself is not repainted per frame");
  assert.ok(warm.strokes.includes(RIPPLE), "ripple streaks repaint over the nearest reflections");
  const again = rec(); V.drawScene(again, v, rows, { ...o, time: 2 });
  assert.deepEqual(again.log, warm.log, "same time, same warm picture");
  const moved = rec(); V.drawScene(moved, v, rows, { ...o, time: 3.1 });
  assert.notDeepEqual(moved.log, warm.log, "ripples wobble with time");
  // Panned far away, no ripple is painted at all (level of detail), and the cache does not rebuild.
  const built = fake.made.length, far = rec();
  V.drawScene(far, v, rows, { ...o, time: 2, viewport: { x: 5000, y: 5000, width: 200, height: 200 } });
  assert.ok(!far.strokes.includes(RIPPLE), "off-screen reflections cost no ripple ops");
  assert.equal(fake.made.length, built, "panning rebuilds nothing");
});

test("the player and dog reflect only in water in front of them", () => {
  const rows = ["GGG", "GGG", "WWW"];
  const shore = scene(rows, { player: { x: 1, y: 1 }, dog: { x: 0, y: 1, state: "tamed", following: true, injury: 0 }, time: 1 }).x;
  assert.ok(shore.fills.includes("rgba(188,78,58,.22)"), "player reflection");
  assert.ok(shore.fills.includes("rgba(122,82,46,.22)"), "dog reflection");
  const inland = scene(["GGG", "GGG", "GGG"], { player: { x: 1, y: 1 }, time: 1 }).x;
  assert.ok(!inland.fills.includes("rgba(188,78,58,.22)"), "no water, no reflection");
  const behind = scene(["WWW", "GGG", "GGG"], { player: { x: 1, y: 1 }, time: 1 }).x;
  assert.ok(!behind.fills.includes("rgba(188,78,58,.22)"), "water behind him does not reflect him");
});

test("footprints hold in sand and mud, fade with age and rain, strengthen in winter, and are capped", () => {
  const rows = ["SSSS", "MMMM", "GGGG", "RRRR"];
  const prints = [{ x: 0, y: 0, age: 0 }, { x: 1, y: 0, age: 2 }, { x: 2, y: 1, age: 4 }, { x: 3, y: 3, age: 0 }];
  const printEllipses = x => x.ellipses.filter(e => e.fill.startsWith("rgba(58,42,26,"));
  const dry = scene(rows, { prints, time: 1 }).x;
  assert.equal(printEllipses(dry).length, 3, "sand and mud hold prints; rock does not");
  const rained = scene(rows, { prints, weather: "rain", time: 1 }).x;
  const strongest = x => Math.max(...printEllipses(x).map(e => parseFloat(e.fill.split(",")[3])));
  assert.ok(strongest(rained) < strongest(dry), "rain washes prints fainter");
  const winter = scene(rows, { prints, season: "winter", time: 1 }).x;
  assert.ok(strongest(winter) >= strongest(dry), "winter holds prints at least as strong");
  const old = scene(rows, { prints: prints.map(q => ({ ...q, age: 200 })), time: 1 }).x;
  assert.equal(printEllipses(old).length, 0, "old prints have faded away");
  const many = Array.from({ length: 60 }, (_, n) => ({ x: n % 4, y: n % 2, age: 0 }));
  assert.ok(printEllipses(scene(rows, { prints: many, time: 1 }).x).length <= 18, "the trail is capped however many are passed");
  assert.deepEqual(scene(rows, { prints, time: 1 }).x.log, dry.log, "deterministic");
  assert.equal(printEllipses(scene(rows, { prints: [{ x: 9, y: 9 }, null, { x: "a", y: 0 }], time: 1 }).x).length, 0, "bad prints are ignored");
});

test("smoke columns rise, drift with the wind, and a signal fire's column towers over a campfire's", () => {
  const rows = Array.from({ length: 9 }, () => "G".repeat(9));
  const smoke = o => scene(rows, { time: 1.3, ...o }).x.ellipses.filter(e => e.fill.startsWith("rgba(216,222,218,"));
  const camp = smoke({ fires: [{ x: 4, y: 6 }] }), signal = smoke({ fires: [{ x: 4, y: 6, signal: true }] });
  assert.ok(camp.length >= 4, "a campfire smokes");
  assert.ok(signal.length > camp.length, "a signal fire has more puffs");
  assert.ok(Math.min(...signal.map(e => e.cy)) < Math.min(...camp.map(e => e.cy)) - 20, "the signal column rises far higher");
  const calm = smoke({ fires: [{ x: 4, y: 6 }], weather: "calm" }), storm = smoke({ fires: [{ x: 4, y: 6 }], weather: "storm" });
  assert.ok(Math.max(...storm.map(e => e.cx)) > Math.max(...calm.map(e => e.cx)) + 8, "storm wind tears the column sideways");
  assert.deepEqual(smoke({ fires: [{ x: 4, y: 6 }] }), camp, "deterministic for a given time");
  // A far campfire paints fewer puffs (level of detail); a far signal fire still paints its whole column.
  const vp = { x: 0, y: 0, width: 420, height: 624 };
  const farCamp = smoke({ fires: [{ x: 0, y: 8 }], player: { x: 8, y: 0 }, viewport: vp, scale: 1.76 });
  const nearCamp = smoke({ fires: [{ x: 0, y: 8 }], player: { x: 0, y: 7 }, viewport: vp, scale: 1.76 });
  assert.ok(farCamp.length < nearCamp.length, `far campfire ${farCamp.length} puffs vs near ${nearCamp.length}`);
});

test("a signal fire is saved additively; an old save's fires load as campfires", () => {
  const w = Survival.genWorld(42), g = Survival.newGame(w);
  const withSignal = Survival.cleanState({ ...g, fires: [{ x: g.x, y: g.y, until: 50, signal: true }] }, w);
  assert.deepEqual(withSignal.fires, [{ x: g.x, y: g.y, until: 50, signal: true }]);
  const oldSave = Survival.cleanState({ ...g, fires: [{ x: g.x, y: g.y, until: 50 }] }, w);
  assert.deepEqual(oldSave.fires, [{ x: g.x, y: g.y, until: 50 }], "no signal key invented for an old fire");
  const junk = Survival.cleanState({ ...g, fires: [{ x: g.x, y: g.y, until: 50, signal: "yes" }] }, w);
  assert.deepEqual(junk.fires, [{ x: g.x, y: g.y, until: 50 }], "only a true flag survives cleaning");
  assert.deepEqual(Hud.scene({ ...g, time: 0, fires: [{ x: g.x, y: g.y, until: 50, signal: true }] }, w).fires, [{ x: g.x, y: g.y, signal: true }]);
  assert.deepEqual(Hud.after({ player: { x: 1, y: 2 }, fires: [] }, { kind: "work", act: "signal", ok: true }).fires, [{ x: 1, y: 2, signal: true }]);
  assert.deepEqual(Hud.after({ player: { x: 1, y: 2 }, fires: [] }, { kind: "work", act: "fire", ok: true }).fires, [{ x: 1, y: 2 }]);
});

test("every act has its own pose, deterministically, and every pose moves", () => {
  // The WORK acts from engine/turn.js, plus the bow-draw variant of hunt.
  const acts = ["forage", "fish", "hunt", "chop", "gather", "drink", "boil", "fill", "eat", "cook", "fire", "stoke",
    "shelter", "sleep", "treat", "signal", "flash", "respects", "spear", "bed", "rack", "dry", "collect", "set",
    "check", "search", "make", "repair", "wear", "strip", "hut", "storage", "stash", "retrieve", "firepit",
    "lookout", "climb", "garden", "plant", "harvest", "bench", "dig", "salt", "cure", "light", "raft", "launch",
    "feed", "call", "stay", "wait"];
  const rows = ["GGG", "GGG", "GGG"], at = (act, t, extra = {}) => scene(rows, { player: { x: 1, y: 1 }, act, time: t, ...extra }).x;
  const seen = new Map();
  for (const act of acts) {
    assert.deepEqual(at(act, 2.3).log, at(act, 2.3).log, act + " is deterministic");
    assert.notDeepEqual(at(act, 0.2).log, at(act, 1.1).log, act + " moves over time");
    const key = JSON.stringify(at(act, 0.7).log);
    assert.ok(!seen.has(key), act + " shares a pose with " + seen.get(key));
    seen.set(key, act);
  }
  const bow = at("hunt", 0.7, { bow: true });
  assert.notDeepEqual(bow.log, at("hunt", 0.7).log, "hunting with a bow draws the bow, not the spear thrust");
  assert.ok(!seen.has(JSON.stringify(bow.log)), "the bow pose is its own");
  assert.equal(V.poseOf("respects", 1).kneel, true, "paying respects kneels");
  assert.equal(V.poseOf("plant", 1).kneel, true, "planting kneels");
  assert.equal(V.poseOf("flash", 1).tool, "mirror");
  assert.equal(V.poseOf("bow", 1).tool, "bow");
});

test("the warm frame stays in budget with the new life switched on", () => {
  // The isoview perf-guard scene, plus a full footprint trail, a signal fire and the player at the shore:
  // the busiest honest frame the new painting can add to it.
  const w = Survival.genWorld(42), g = Survival.newGame(w);
  const v = Iso.view(w.rows[0].length, w.rows.length, { lift: 34 }), fake = fakeCanvases(), cache = {};
  const prints = Array.from({ length: 18 }, (_, n) => ({ x: g.x - 4 + (n % 5), y: g.y + Math.floor(n / 5), age: n * 2 }));
  const o = { player: { x: g.x, y: g.y }, shelters: [[g.x, g.y]], fires: [{ x: g.x + 1, y: g.y, signal: true }],
    racks: [[g.x, g.y + 1]], drying: [{ x: g.x, y: g.y + 1, ready: false }], animals: Survival.animals(w),
    prints, time: 1, viewport: { x: 294, y: -95, width: 420, height: 624 }, scale: 1.76, cache, makeCanvas: fake.makeCanvas };
  V.drawScene(rec(), v, w.rows, o); // cold: build the static layers
  const warm = rec(); V.drawScene(warm, v, w.rows, { ...o, time: 2.5 });
  assert.ok(warm.log.length < 1450, `warm frame ${warm.log.length} ops (budget 1,450)`);
  assert.ok(warm.fills.length < 320, `warm frame ${warm.fills.length} fills (budget 320)`);
});
