import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Iso = require("../view/iso.js"), V = require("../view/isoview.js"), Survival = require("../engine/survival.js");

// A recording stand-in for a canvas 2D context.
function rec() {
  const log = [], pts = [];
  const x = { fills: [], log };
  for (const m of ["beginPath", "closePath", "stroke", "save", "restore", "ellipse", "drawImage", "setTransform", "clearRect"]) x[m] = () => log.push(m);
  x.rects = [];
  x.fillRect = () => { x.rects.push(x.globalCompositeOperation); log.push("rect") };
  x.moveTo = (a, b) => { pts.push([a, b]); log.push("m" + a + "," + b) };
  x.lineTo = (a, b) => { pts.push([a, b]); log.push("l" + a + "," + b) };
  x.fill = () => { x.fills.push(x.fillStyle); log.push("f" + x.fillStyle) };
  x.pts = pts;
  return x;
}
const paint = rows => { const v = Iso.view(rows[0].length, rows.length, { lift: 34 }), x = rec(); V.drawTerrain(x, v, rows); return { v, x } };

test("shade darkens and lightens hex colours and leaves other values alone", () => {
  assert.equal(V.shade("#808080", .5), "#404040");
  assert.equal(V.shade("#808080", 2), "#ffffff");
  assert.equal(V.shade("#000000", 3), "#000000");
  assert.equal(V.shade("rgba(0,0,0,.5)", .5), "rgba(0,0,0,.5)");
});

test("drawTerrain paints every tile and is deterministic", () => {
  const rows = ["WWGFF", "WSGFF", "GGGGR"], a = paint(rows).x, b = paint(rows).x;
  assert.ok(a.fills.length >= 15, "at least one fill per tile");
  assert.deepEqual(a.log, b.log);
});

test("forest adds trees, rocks and sand add side faces, water stays flat", () => {
  const n = k => paint([k.repeat(3), k.repeat(3)]).x.fills.length;
  assert.ok(n("W") > 6, "water: top, depth band and sparkle");
  assert.ok(n("G") > n("W"), "grass: sides, top and tufts");
  assert.ok(n("F") > n("G") * 2, "forest: grass plus two or three trees a tile");
  assert.ok(n("R") > 18 && n("S") > 18, "rock facets and sand speckles add detail");
});

test("every drawn point stays inside the canvas for a generated world", () => {
  for (const seed of [1, 7, 42]) {
    const w = Survival.genWorld(seed), { v, x } = paint(w.rows);
    for (const [px, py] of x.pts) {
      assert.ok(px >= 0 && px <= v.width, "x " + px + " of " + v.width);
      assert.ok(py >= 0 && py <= v.height, "y " + py + " of " + v.height);
    }
  }
});

test("water, grass, sand and rock keep their own colours; unknown codes do not crash", () => {
  for (const k of ["W", "G", "S", "R"]) {
    const fills = paint([k]).x.fills, base = V.LOOK[k].top;
    assert.ok(fills.some(f => f.length == 7 && Math.abs(parseInt(f.slice(1, 3), 16) - parseInt(base.slice(1, 3), 16)) < 30), k + " keeps a fill near its base colour");
  }
  assert.doesNotThrow(() => paint(["?G"]));
  assert.ok(paint(["?"]).x.fills.includes("#000000"));
});

const PLAYER = "#d9573f", TENT = "#cdb68a", FLAME = "#e8742a";
const sceneFills = (rows, o) => { const v = Iso.view(rows[0].length, rows.length, { lift: 34 }), x = rec(); V.drawScene(x, v, rows, o); return { v, x } };

test("drawScene without things paints just the terrain", () => {
  const rows = ["WWW", "WWW", "WWW"];
  assert.deepEqual(sceneFills(rows).x.log, paint(rows).x.log);
});

test("the player is painted after the tiles behind it and before the tiles in front", () => {
  const { x } = sceneFills(["WWW", "WWW", "WWW"], { player: { x: 1, y: 1 } });
  const tiles = paint(["WWW", "WWW", "WWW"]).x.fills.length;
  assert.ok(x.fills.length > tiles, "the sprite adds its own fills");
  const at = x.fills.indexOf(PLAYER);
  assert.ok(at > tiles / 3 && at < x.fills.length - tiles / 3, "shirt painted mid-scene: tiles behind first, tiles in front after");
});

test("shelters and fires are drawn, and a tile with nothing on it is left alone", () => {
  const rows = ["GGG", "GGG", "GGG"], { x } = sceneFills(rows, { shelters: [[0, 0]], fires: [{ x: 2, y: 2 }] });
  assert.ok(x.fills.includes(TENT) && x.fills.includes(FLAME));
  assert.ok(!x.fills.includes(PLAYER));
  assert.ok(x.fills.length > paint(rows).x.fills.length + 10, "tent and fire add their detail over the grass");
});

test("things outside the map or with bad coordinates are ignored", () => {
  const rows = ["GG", "GG"], bad = { player: { x: 9, y: 0 }, shelters: [[-1, 0], [0.5, 0]], fires: [{ x: 0, y: 7 }, { x: "a", y: 0 }] };
  assert.doesNotThrow(() => sceneFills(rows, bad));
  assert.deepEqual(sceneFills(rows, bad).x.log, paint(rows).x.log);
});

test("night tints only painted pixels and adds a glow around each fire", () => {
  const rows = ["GGG", "GGG"], day = sceneFills(rows, { fires: [{ x: 1, y: 0 }] }).x, night = sceneFills(rows, { fires: [{ x: 1, y: 0 }], night: true }).x;
  assert.deepEqual(day.rects, []);
  assert.deepEqual(night.rects, ["source-atop"]);
  assert.equal(night.fills.length, day.fills.length + 2, "two glow layers");
  assert.deepEqual(sceneFills(rows, { night: true }).x.fills, paint(rows).x.fills, "no fire, no glow");
});

test("scene points stay inside the canvas on a generated world", () => {
  const w = Survival.genWorld(5), g = Survival.newGame(w), { v, x } = sceneFills(w.rows, { player: { x: g.x, y: g.y }, shelters: [[g.x, g.y]], fires: [{ x: g.x, y: g.y }], night: true });
  for (const [px, py] of x.pts) { assert.ok(px >= 0 && px <= v.width, "x " + px); assert.ok(py >= 0 && py <= v.height, "y " + py) }
});

test("a player between tiles is drawn at the exact spot but ordered by the nearest tile", () => {
  const rows = ["WWW", "WWW", "WWW"], at = p => sceneFills(rows, { player: p }).x;
  const a = at({ x: 1, y: 1 }), b = at({ x: 1.4, y: 1 }), c = at({ x: 1.6, y: 1 });
  assert.equal(b.fills.indexOf(PLAYER), a.fills.indexOf(PLAYER), "1.4 still belongs to tile 1");
  assert.ok(c.fills.indexOf(PLAYER) > a.fills.indexOf(PLAYER), "1.6 belongs to tile 2, drawn later");
  assert.notDeepEqual(a.log, b.log, "the sprite moved");
  for (const p of [{ x: NaN, y: 1 }, { x: 1, y: Infinity }, { x: -0.7, y: 1 }, { x: 2.6, y: 1 }]) assert.deepEqual(at(p).log, paint(rows).x.log);
});

test("remains of an earlier castaway are drawn as a cairn, and bad positions are ignored", () => {
  const rows = ["GGG", "GGG", "GGG"], { x } = sceneFills(rows, { remains: [[1, 1]] });
  assert.ok(x.fills.includes("#d9c9a3") && x.fills.includes("#8a8f93"));
  assert.equal(sceneFills(rows, { remains: [[1, 1], [9, 9], [-1, 0]] }).x.fills.length, x.fills.length);
  assert.ok(!sceneFills(rows, {}).x.fills.includes("#d9c9a3"));
});

test("time animates the scene and is deterministic for a given time", () => {
  const rows = ["GFW", "GSR", "GGW"], o = t => sceneFills(rows, { player: { x: 1, y: 1 }, fires: [{ x: 0, y: 2 }], shelters: [[2, 2]], animals: [{ x: 0, y: 0, kind: "deer" }, { x: 2, y: 0, kind: "fish" }], time: t }).x;
  assert.deepEqual(o(3.25).log, o(3.25).log, "same time, same picture");
  assert.notDeepEqual(o(0).log, o(1.7).log, "a later time paints a different picture (sway, flicker, sparkle)");
  assert.ok(o(1.7).fills.length > sceneFills(rows, {}).x.fills.length, "ambient life adds fills while animating");
});

test("every act animates the castaway differently, deterministically", () => {
  const rows = ["GGG", "GGG", "GGG"], at = (act, t) => sceneFills(rows, { player: { x: 1, y: 1 }, act, time: t }).x;
  const acts = ["chop", "fish", "hunt", "forage", "fire", "shelter", "eat", "drink", "sleep", "treat", "signal", "wear", "wait"];
  const seen = new Set();
  for (const act of acts) {
    assert.deepEqual(at(act, 2.3).log, at(act, 2.3).log, act + " is deterministic");
    assert.notDeepEqual(at(act, 0.2).log, at(act, 1.1).log, act + " moves over time");
    seen.add(JSON.stringify(at(act, 0.7).log));
  }
  assert.equal(seen.size, acts.length, "no two acts share a pose");
  assert.notDeepEqual(at(null, 0.2).log, at("walk", 0.2).log, "walking differs from idle");
});

test("poses blend, outfits and beards change the castaway, variants stay deterministic", () => {
  const rows = ["GSW", "GFG", "GGG"], at = o => sceneFills(rows, { player: { x: 1, y: 1 }, time: 1.3, ...o }).x;
  assert.notDeepEqual(at({ act: "chop", actFrom: "walk", actBlend: .5 }).log, at({ act: "chop" }).log, "mid-blend differs from the settled pose");
  assert.deepEqual(at({ act: "chop", actFrom: "walk", actBlend: 1 }).log, at({ act: "chop" }).log, "blend finished is the pose itself");
  assert.notDeepEqual(at({ worn: { body: "hidecoat", head: "hidecap" } }).log, at({}).log, "worn clothes show");
  assert.notDeepEqual(at({ days: 9 }).log, at({ days: 0 }).log, "a beard grows");
  assert.deepEqual(at({ days: 9 }).log, at({ days: 9 }).log, "same day, same beard");
});

// ---- Static-layer cache: the perf guard. A warm frame must repaint only the dynamic bits, not the island. ----
// Fake offscreen canvases whose contexts record like the main one, so cold (band painting) and warm ops both count.
function fakeCanvases() {
  const made = [];
  const makeCanvas = (w, h) => { const cv = { width: w, height: h, ctx: rec() }; cv.getContext = () => cv.ctx; made.push(cv); return cv };
  return { made, makeCanvas, bandOps: () => made.reduce((n, cv) => n + cv.ctx.log.length, 0), bandFills: () => made.flatMap(cv => cv.ctx.fills) };
}
const cachedScene = (extra = {}) => {
  const w = Survival.genWorld(42), g = Survival.newGame(w);
  return { rows: w.rows, o: { player: { x: g.x, y: g.y }, shelters: [[g.x, g.y]], fires: [{ x: g.x + 1, y: g.y }], racks: [[g.x, g.y + 1]], drying: [{ x: g.x, y: g.y + 1, ready: false }], animals: Survival.animals(w), time: 1, viewport: { x: 294, y: -95, width: 420, height: 624 }, scale: 1.76, ...extra } };
};

test("a warm cached frame repaints a small fraction of the cold frame, and still draws the dynamic bits", () => {
  const { rows, o } = cachedScene(), v = Iso.view(rows[0].length, rows.length, { lift: 34 });
  const fake = fakeCanvases(), cache = {};
  const cold = rec(); V.drawScene(cold, v, rows, { ...o, cache, makeCanvas: fake.makeCanvas });
  const coldOps = cold.log.length + fake.bandOps();
  assert.equal(fake.made.length, rows.length + rows[0].length - 1, "one static layer per diagonal band");
  assert.ok(fake.bandFills().includes(TENT), "the tent is painted into a static layer");
  const warm = rec(); V.drawScene(warm, v, rows, { ...o, time: 2.5, cache, makeCanvas: fake.makeCanvas });
  assert.equal(fake.made.length, rows.length + rows[0].length - 1, "a later time rebuilds nothing");
  assert.ok(warm.log.length < coldOps / 10, `warm frame ${warm.log.length} ops vs cold ${coldOps}`);
  // Measured 1,375 ops / 273 fills on this scene (27 animals, 22 in the viewport; far ones paint the
  // level-of-detail variant, same-colour shapes batch; brainstorm 6 added capped reflection ripples and
  // batched smoke, still reflections bake into the static bands). Budget keeps headroom for time-varying
  // bits (a fish leaping, a snake's tongue) without letting the dynamic layer creep back up.
  assert.ok(warm.log.length < 1450, `warm frame ${warm.log.length} ops (budget 1,450)`);
  assert.ok(warm.fills.length < 320, `warm frame ${warm.fills.length} fills (direct painting is thousands)`);
  assert.ok(warm.log.filter(m => m == "drawImage").length > 0, "static layers are blitted");
  assert.ok(warm.fills.includes(PLAYER) && warm.fills.includes(FLAME), "player and flames are repainted per frame");
  assert.ok(!warm.fills.includes(TENT), "the tent itself is not repainted per frame");
  const again = rec(); V.drawScene(again, v, rows, { ...o, time: 2.5, cache, makeCanvas: fake.makeCanvas });
  assert.deepEqual(again.log, warm.log, "same time, same warm picture");
});

test("far animals paint level of detail; near, centred and zoomed-in animals keep full detail", () => {
  const rows = Array.from({ length: 24 }, () => "G".repeat(24));
  const v = Iso.view(24, 24, { lift: 34 });
  const SPOT = "rgba(240,225,195,.75)", EYE = "#241a12", BODY = "#b98555"; // a deer's spots, eye and coat
  const viewport = { x: 300, y: 100, width: 420, height: 624 }; // centre (510, 412); player spot ~(504, 238)
  const scene = extra => { const x = rec(); V.drawScene(x, v, rows, { player: { x: 12, y: 12 }, viewport, scale: 1.76, time: 2.5, ...extra }); return x };
  const near = scene({ player: { x: 12, y: 5 }, animals: [{ x: 12, y: 4, kind: "deer" }] }); // beside the player
  assert.ok(near.fills.includes(SPOT) && near.fills.includes(EYE), "near deer keeps its spots and eye");
  const far = scene({ animals: [{ x: 12, y: 4, kind: "deer" }] }); // same deer, player well away and off-centre
  assert.ok(far.fills.includes(BODY), "far deer keeps its coat (same silhouette, plainer painting)");
  assert.ok(!far.fills.includes(SPOT) && !far.fills.includes(EYE), "far deer drops spots and eye");
  assert.ok(far.log.length < near.log.length, `far deer ${far.log.length} ops vs near ${near.log.length}`);
  const centred = scene({ animals: [{ x: 12, y: 4, kind: "deer" }], viewport: { x: 310, y: -134, width: 420, height: 624 } }); // panned onto it
  assert.ok(centred.fills.includes(SPOT), "an animal panned to the middle of the screen is full detail again");
  const zoomed = scene({ animals: [{ x: 12, y: 4, kind: "deer" }], zoom: 1.6 });
  assert.ok(zoomed.fills.includes(SPOT) && zoomed.fills.includes(EYE), "zoomed in, every animal is full detail");
  const whole = rec(); V.drawScene(whole, v, rows, { player: { x: 12, y: 12 }, animals: [{ x: 12, y: 4, kind: "deer" }], time: 2.5 });
  assert.ok(whole.fills.includes(SPOT), "with no viewport the whole island paints full detail, as before");
  const again = scene({ animals: [{ x: 12, y: 4, kind: "deer" }] });
  assert.deepEqual(again.log, far.log, "level of detail is deterministic for a given scene and time");
});

test("off-screen animals cost no ops in either path", () => {
  const { rows, o } = cachedScene(), v = Iso.view(rows[0].length, rows.length, { lift: 34 });
  const off = [{ x: 0, y: 23, kind: "deer" }, { x: 2, y: 20, kind: "boar" }]; // far outside the test viewport
  const fake = fakeCanvases(), cache = {};
  const warmWith = animals => { const x = rec(); V.drawScene(x, v, rows, { ...o, animals, time: 2.5, cache, makeCanvas: fake.makeCanvas }); return x };
  warmWith([]); // build the static layers
  assert.deepEqual(warmWith(off).log, warmWith([]).log, "cached path culls off-screen animals entirely");
  const direct = animals => { const x = rec(); V.drawScene(x, v, rows, { ...o, animals, time: 2.5 }); return x };
  assert.deepEqual(direct(off).log, direct([]).log, "direct path culls off-screen animals entirely");
});

test("the cache rebuilds when static things change, not when only time, dark or the player move", () => {
  const { rows, o } = cachedScene(), v = Iso.view(rows[0].length, rows.length, { lift: 34 });
  const fake = fakeCanvases(), cache = {}, draw = extra => V.drawScene(rec(), v, rows, { ...o, ...extra, cache, makeCanvas: fake.makeCanvas });
  draw({}); const built = fake.made.length;
  draw({ time: 9, dark: 1, player: { x: o.player.x + 1, y: o.player.y }, cursor: { i: 3, j: 3 } });
  assert.equal(fake.made.length, built, "time, dark, player and cursor are dynamic: no rebuild");
  draw({ shelters: [...o.shelters, [2, 2]] });
  assert.ok(fake.made.length > built, "a new shelter rebuilds the static layers");
  const rebuilt = fake.made.length;
  draw({ shelters: [...o.shelters, [2, 2]], fires: [] });
  assert.ok(fake.made.length > rebuilt, "a fire going out rebuilds (its base was static)");
  const again = fake.made.length;
  draw({ shelters: [...o.shelters, [2, 2]], fires: [], scale: 3.5 });
  assert.ok(fake.made.length > again, "a new backing scale rebuilds at that resolution");
});

test("viewport culling cuts direct painting and cached blits to what is on screen", () => {
  const { rows, o } = cachedScene(), v = Iso.view(rows[0].length, rows.length, { lift: 34 });
  const full = rec(); V.drawScene(full, v, rows, { ...o, viewport: undefined });
  const corner = rec(); V.drawScene(corner, v, rows, { ...o, viewport: { x: 0, y: 0, width: 120, height: 120 } });
  assert.ok(corner.fills.length < full.fills.length / 4, `corner ${corner.fills.length} fills vs full ${full.fills.length}`);
  const fake = fakeCanvases(), cache = {};
  const blits = vp => { const x = rec(); V.drawScene(x, v, rows, { ...o, viewport: vp, cache, makeCanvas: fake.makeCanvas }); return x.log.filter(m => m == "drawImage").length };
  const all = blits(undefined), few = blits({ x: 300, y: 100, width: 160, height: 120 });
  assert.ok(few > 0 && few < all, `small viewport blits ${few} bands, whole island ${all}`);
});

test("without usable offscreen canvases the cached path falls back to direct painting", () => {
  const { rows, o } = cachedScene(), v = Iso.view(rows[0].length, rows.length, { lift: 34 });
  for (const makeCanvas of [() => { throw new Error("no canvas") }, () => null, () => ({ getContext: () => null })]) {
    const x = rec(), cache = {};
    assert.doesNotThrow(() => V.drawScene(x, v, rows, { ...o, cache, makeCanvas }));
    assert.ok(x.fills.includes(PLAYER) && x.fills.includes(TENT), "everything still paints, directly");
    assert.ok(cache.failed, "the failure is remembered, not retried every frame");
  }
  const noCache = rec(); // no cache passed at all (Node, tests): direct painting, as before
  V.drawScene(noCache, v, rows, { ...o, viewport: undefined });
  assert.ok(noCache.fills.length > 1000 && !noCache.log.includes("drawImage"));
});
