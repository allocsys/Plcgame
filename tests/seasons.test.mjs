// Seasons (brainstorm chunk 1): a 30-day season, 120-day year from spring, derived from the day count
// (nothing saved), shifting weather odds, daylight, garden/forage/animal yields and the painter's tint.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const S = require("../engine/survival.js"), Pl = require("../engine/planner.js"), Hud = require("../engine/hud.js"),
  Journal = require("../engine/journal.js"), V = require("../view/isoview.js"), Iso = require("../view/iso.js");

const world = S.genWorld(7);
const tileOf = code => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.tile(world, x, y) === code) return [x, y]; };
const grass = tileOf("G");
const NEVER = () => 0.999;
// A clear day in the named season (first year), and a castaway standing on grass that morning.
const clearDay = season => { for (let d = 2; d <= 120; d++) if (S.seasonOfDay(d) === season && S.weatherOfDay(world.seed, d) === "clear") return d; throw new Error(season); };
const at = (season, o = {}, hour = 4) => Object.assign(S.newGame(world, { bg: "office" }),
  { x: grass[0], y: grass[1], time: (clearDay(season) - 1) * 24 + hour, hunger: 100, thirst: 100, warmth: 100, energy: 100 }, o);

test("season is derived from the day count: 30-day seasons, spring first, year wraps", () => {
  assert.deepEqual([1, 30, 31, 60, 61, 90, 91, 120, 121, 150, 151].map(d => S.seasonOfDay(d)),
    ["spring", "spring", "summer", "summer", "autumn", "autumn", "winter", "winter", "spring", "spring", "summer"]);
  assert.equal(S.SEASON_LEN, 30); assert.equal(S.YEAR_LEN, 120);
  assert.deepEqual([1, 30, 31, 60, 121].map(d => S.seasonDay(d)), [1, 30, 1, 30, 1]);
  assert.equal(S.seasonOf({ time: 0 }), "spring");
  assert.equal(S.seasonAt(90 * 24), "winter");
  for (const code of S.SEASON_ORDER) {
    const odds = S.SEASONS[code].odds;
    assert.ok(Math.abs(odds.reduce((n, [, p]) => n + p, 0) - 1) < 1e-9, code + " odds sum to 1");
    assert.deepEqual(odds.map(([k]) => k), S.WEATHER_DAILY, code + " odds cover the daily kinds");
  }
  assert.equal(S.WEATHER_ODDS, S.SEASONS.spring.odds, "spring table is the default");
});

test("weather odds shift with the season, seeded", () => {
  const share = (season, kinds) => {
    const lo = { spring: 1, summer: 31, autumn: 61, winter: 91 }[season];
    let hit = 0, total = 0;
    for (let seed = 1; seed <= 30; seed++) for (let k = 0; k < 5; k++)
      for (let d = lo + k * 120; d < lo + 30 + k * 120; d++) { total++; if (kinds.includes(S.weatherOfDay(seed, d))) hit++; }
    return hit / total;
  };
  assert.ok(share("winter", ["cold", "storm"]) > share("summer", ["cold", "storm"]) + 0.15,
    `winter cold/storm ${share("winter", ["cold", "storm"]).toFixed(2)} vs summer ${share("summer", ["cold", "storm"]).toFixed(2)}`);
  assert.ok(share("summer", ["heat", "calm"]) > share("winter", ["heat", "calm"]) + 0.15, "summer heat/calm");
  assert.ok(share("autumn", ["rain", "fog"]) > share("summer", ["rain", "fog"]) + 0.15, "autumn rain/fog");
  assert.ok(share("winter", ["heat"]) < 0.02 && share("summer", ["cold"]) < 0.02, "no winter heatwaves or summer cold snaps but a spell carried over");
});

test("daylight length follows the season, and night predator exposure with it", () => {
  const nightTicks = season => Array.from({ length: 24 }, (_, h) => h)
    .filter(h => S.isNight((clearDay(season) - 1) * 24 + h)).length;
  assert.deepEqual(S.SEASON_ORDER.map(nightTicks), [8, 7, 9, 10], "spring/summer/autumn/winter nights");
  const summer = (clearDay("summer") - 1) * 24, winter = (clearDay("winter") - 1) * 24;
  assert.equal(S.isNight(summer + 16), false); assert.equal(S.isNight(summer + 17), true);
  assert.equal(S.isNight(winter + 13), false); assert.equal(S.isNight(winter + 14), true);
  assert.ok(S.daylight(summer + 15) > S.daylight(winter + 15), "a summer afternoon is lighter than a winter one");
  assert.ok(S.daylight(summer + 22) > S.daylight(winter + 22), "and a summer evening dawns sooner");
  assert.equal(S.daylight(0), 1, "spring day 1 still starts in full light");
});

test("garden growth and harvest, forage haul and nest eggs follow the season", () => {
  const grown = season => {
    const g = at(season); g.gardens = [{ x: grass[0], y: grass[1], planted: g.time, done: g.time + S.GROW_TICKS }];
    const before = g.gardens[0].done; S.tick(g, "work", NEVER, world); return before - g.gardens[0].done;
  };
  assert.ok(grown("summer") > grown("spring") && grown("spring") > grown("autumn") && grown("autumn") > grown("winter"),
    "growth pace by season");
  const harvest = season => {
    const g = at(season); g.gardens = [{ x: grass[0], y: grass[1], planted: g.time - 80, done: g.time - 1 }];
    const ev = S.doAct(g, world, "harvest", NEVER); assert.equal(ev.ok, true, ev.msg); return g.inv.berries;
  };
  assert.equal(harvest("spring"), 5); assert.equal(harvest("summer"), 6); assert.equal(harvest("winter"), 3);
  const haul = season => S.plenty(at(season), "forage", world);
  assert.ok(haul("autumn") > haul("spring") && haul("spring") > haul("winter"), "forage haul by season");
  // Eggs: the same nest and the same dice lay in spring and not in winter.
  const bird = S.animals(world).find(a => a.kind === "bird");
  const eggs = season => {
    const g = at(season, { x: bird.x, y: bird.y });
    let first = true; const rng = () => first ? (first = false, 0.1) : 0.5;
    const ev = S.doAct(g, world, "forage", rng); assert.equal(ev.ok, true, ev.msg); return g.inv.eggs;
  };
  assert.ok(eggs("spring") > 0, "spring nest holds eggs");
  assert.equal(eggs("winter"), 0, "winter nest is bare");
});

test("forecast, HUD, journal and status name the season; the turn is announced", () => {
  const lastSpring = Object.assign(S.newGame(world), { time: 29 * 24 + 10 }); // day 30
  const fc = S.forecast(lastSpring);
  assert.equal(fc.turns, true); assert.equal(fc.season, "summer");
  assert.match(fc.text, /season turns tomorrow: summer begins/);
  assert.equal(S.forecast({ ...lastSpring, time: 28 * 24 + 10 }).turns, false);
  const winter = at("winter");
  assert.match(Hud.clock(winter.time).text, /\u00B7 winter$/, "season rides in the clock pill, not a badge");
  assert.ok(!Hud.badges(winter, world).some(b => b.text.startsWith("winter ")), "no season badge");
  assert.equal(Hud.scene(winter, world).season, "winter");
  assert.equal(Hud.sky(winter, winter.time).season, "winter");
  const blocks = Journal.journal({ g: winter, world, mem: {}, mode: "normal", legacy: [] });
  assert.ok(blocks.some(b => /It is winter, day \d+ of 30/.test(b.text || "")), blocks.map(b => b.text).join("|"));
  assert.match(S.statusText(winter, world), /\(winter, day \d+ of 30, day\)/);
  const g = Object.assign(S.newGame(world), { time: 30 * 24 - 1, hunger: 100, thirst: 100, warmth: 100, energy: 100 });
  const notes = S.tick(g, "work", NEVER, world);
  assert.ok(notes.some(n => /season turns: summer/.test(n)), notes.join("|"));
});

test("planner puts food by in autumn and dresses for winter", () => {
  const q = season => ({ acts: S.ACTS, season: () => season, within: () => true });
  const man = o => Object.assign(at("autumn"), { hunger: 80 }, o);
  const salted = man(); salted.inv.fish = 2; salted.inv.salt = 1;
  assert.deepEqual(Pl.seasonDue(salted, "forage", "forage", q("autumn")).steps, [{ act: "cure" }]);
  assert.equal(Pl.seasonDue(salted, "forage", "forage", q("spring")), null, "only in autumn");
  const raw = man(); raw.inv.fish = 2;
  assert.deepEqual(Pl.seasonDue(raw, "forage", "forage", q("autumn")).steps, [{ act: "dry" }], "a smaller surplus than hangDue waits for");
  const carried = man({ stores: [{ x: grass[0], y: grass[1], food: {} }] }); carried.inv.berries = 4;
  assert.deepEqual(Pl.seasonDue(carried, "forage", "forage", q("autumn")).steps, [{ act: "stash" }]);
  assert.equal(Pl.seasonDue(man(), "forage", "forage", q("autumn")), null, "nothing to put by, nothing done");
  // Winter counts as foul for dressing, even on a clear warm day.
  const dressQ = season => ({ acts: S.ACTS, weather: () => "clear", sheltered: () => false, season: () => season,
    GARMENTS: S.GARMENTS, isNight: S.isNight, dayNum: S.dayNum, hasNear: () => false });
  const cold = Object.assign(at("winter"), { warmth: 80, gear: ["hidecoat"] });
  assert.deepEqual(Pl.dressDue(cold, "chop", "chop", dressQ("winter")).steps, [{ act: "wear", item: "hidecoat" }]);
  assert.equal(Pl.dressDue({ ...cold, time: 4 }, "chop", "chop", dressQ("spring")), null, "spring clear morning: no dressing up");
});

test("painter: seasonal tint is dynamic, deterministic, and never rebuilds the static layers", () => {
  const rows = S.genWorld(42).rows, v = Iso.view(rows[0].length, rows.length, { lift: 34 });
  const rec = () => { const log = [], x = { log, fills: [] };
    for (const m of ["beginPath", "closePath", "stroke", "save", "restore", "ellipse", "drawImage", "setTransform"]) x[m] = () => log.push(m);
    x.fillRect = () => log.push("rect:" + x.fillStyle); x.moveTo = (a, b) => log.push("m" + a + "," + b); x.lineTo = (a, b) => log.push("l" + a + "," + b);
    x.fill = () => { x.fills.push(x.fillStyle); log.push("f" + x.fillStyle) }; return x; };
  const paint = o => { const x = rec(); V.drawScene(x, v, rows, { player: { x: 5, y: 5 }, dark: 0, time: 1.3, weather: "clear", ...o }); return x; };
  for (const code of S.SEASON_ORDER) {
    assert.deepEqual(paint({ season: code }).log, paint({ season: code }).log, code + " deterministic");
    assert.notDeepEqual(paint({ season: code }).log, paint({}).log, code + " paints something");
    assert.ok(paint({ season: code }).log.length - paint({}).log.length < 80, code + " stays a light overlay");
  }
  const made = [], makeCanvas = (w, h) => { const cv = { width: w, height: h, ctx: rec() }; cv.getContext = () => cv.ctx; made.push(cv); return cv; };
  const cache = {}, scene = { player: { x: 5, y: 5 }, shelters: [[5, 5]], time: 1, viewport: { x: 200, y: 0, width: 420, height: 500 }, scale: 1.5, cache, makeCanvas };
  V.drawScene(rec(), v, rows, { ...scene, season: "spring" }); const built = made.length;
  V.drawScene(rec(), v, rows, { ...scene, season: "winter", time: 2 });
  V.drawScene(rec(), v, rows, { ...scene, season: "autumn", time: 3 });
  assert.equal(made.length, built, "season changes rebuild nothing");
});

test("old saves: the season needs no stored field and cleanState derives it from the day", () => {
  const old = { x: grass[0], y: grass[1], time: 95 * 24 + 4, hp: 10, inv: { wood: 3 } };
  const g = S.cleanState(old, world);
  assert.equal(S.seasonOf(g), "winter");
  assert.ok(!("season" in g), "nothing new is saved");
  const round = S.cleanState(JSON.parse(JSON.stringify(g)), world);
  assert.equal(S.seasonOf(round), "winter");
});

test("four proper seasons: temperature baselines order summer > spring > autumn > winter", () => {
  const t = c => S.SEASONS[c].temp;
  assert.ok(t("summer") > t("spring") && t("spring") > t("autumn") && t("autumn") > t("winter"));
  const odds = (c, k) => S.SEASONS[c].odds.find(([x]) => x === k)[1];
  assert.ok(odds("spring", "cold") < odds("autumn", "cold") && odds("autumn", "cold") < odds("winter", "cold"), "cold snaps belong to winter");
  assert.ok(odds("summer", "heat") > odds("spring", "heat") && odds("winter", "heat") === 0);
  assert.ok(odds("autumn", "rain") > odds("spring", "rain") && odds("autumn", "fog") > odds("summer", "fog"), "autumn is the wet one");
});
