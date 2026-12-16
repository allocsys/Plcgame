// Weather expansion: fog, heatwave, cold snap, thunderstorm and calm clear spells on top of clear/rain/storm,
// all derived from the seed (nothing saved), with a sky-reading forecast the planner acts on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const S = require("../engine/survival.js"), Pl = require("../engine/planner.js"), Hud = require("../engine/hud.js"),
  Journal = require("../engine/journal.js"), V = require("../view/isoview.js"), Iso = require("../view/iso.js");

const world = S.genWorld(7);
const tileOf = code => { for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) if (S.tile(world, x, y) === code) return [x, y]; };
const grass = tileOf("G"), forest = tileOf("F"), sand = tileOf("S");
const dayOf = (kind, seed = world.seed, from = 2) => { for (let d = from; d < 900; d++) if (S.weatherOfDay(seed, d) === kind) return d; throw new Error("no " + kind); };
const at = (kind, o = {}, hour = 4) => Object.assign(S.newGame(world, { bg: "office" }),
  { x: grass[0], y: grass[1], time: (dayOf(kind) - 1) * 24 + hour, hunger: 100, thirst: 100, warmth: 100, energy: 100 }, o);
const NEVER = () => 0.999;
// Chance with the luck of the day taken out, so only the weather speaks.
const odds = (g, act) => S.chance(g, act, world) - S.FORTUNE * S.fortune(g);

test("weather is deterministic, comes in spells, and every daily kind occurs at about its share", () => {
  const seq = seed => Array.from({ length: 120 }, (_, i) => S.weatherOfDay(seed, i + 1));
  assert.deepEqual(seq(11), seq(11), "same seed, same sky");
  assert.notDeepEqual(seq(11), seq(12));
  assert.equal(seq(11)[0], "clear", "day 1 is always clear");
  let same = 0, total = 0; const n = Object.fromEntries(S.WEATHER_DAILY.map(k => [k, 0]));
  for (let seed = 1; seed <= 30; seed++) for (let d = 2; d <= 365; d++) {
    const k = S.weatherOfDay(seed, d); n[k]++; total++;
    if (d > 2 && k === S.weatherOfDay(seed, d - 1)) same++;
  }
  assert.ok(same / total > 0.42 && same / total < 0.56, "spells: same as yesterday " + (same / total).toFixed(3));
  // A full year mixes the four season tables, so compare against their average share.
  for (const k of S.WEATHER_DAILY) {
    const share = Object.values(S.SEASONS).reduce((a, s) => a + s.odds.find(([x]) => x === k)[1], 0) / 4;
    assert.ok(Math.abs(n[k] / total - share) < 0.03, k + " " + (n[k] / total).toFixed(3) + " vs " + share.toFixed(3));
  }
});

test("the sky turns gradually into and out of the new kinds", () => {
  const turning = (a, b) => { for (let d = 1; d < 3000; d++) if (S.weatherOfDay(1, d) === a && S.weatherOfDay(1, d + 1) === b) return d; assert.fail(a + "->" + b); };
  const codes = (a, b) => Array.from({ length: 25 }, (_, i) => S.weatherAt(1, (turning(a, b) - 1) * 24 + i).code)
    .filter((c, i, l) => c !== l[i - 1]);
  assert.deepEqual(codes("clear", "thunder").at(-1), "thunder");
  assert.ok(codes("clear", "thunder").includes("rain"), "a thunderstorm builds through rain: " + codes("clear", "thunder"));
  assert.deepEqual(codes("heat", "rain").slice(0, 1), ["heat"]); assert.equal(codes("heat", "rain").at(-1), "rain");
  assert.equal(codes("fog", "clear")[0], "fog"); assert.equal(codes("fog", "clear").at(-1), "clear");
  assert.equal(codes("calm", "cold")[0], "calm"); assert.equal(codes("calm", "cold").at(-1), "cold");
  // Effects blend over the turn rather than flipping: thirst halfway into a heatwave is halfway up.
  const d = turning("clear", "heat"), g = Object.assign(S.newGame(world), { wseed: 1, time: (d - 1) * 24 + 21 });
  assert.ok(S.wx(g).thirst > 1 && S.wx(g).thirst < S.WEATHER.heat.thirst, "blended thirst " + S.wx(g).thirst);
});

test("fog: sight jobs suffer, discovery needs standing on it, predators come closer, tracks are hidden", () => {
  const clear = odds(at("clear"), "forage");
  assert.ok(Math.abs(odds(at("fog"), "forage") - (clear - S.WEATHER.fog.work - S.WEATHER.fog.sight)) < 1e-9);
  assert.ok(Math.abs(odds(at("fog"), "chop") - (odds(at("clear"), "chop") - S.WEATHER.fog.work)) < 1e-9, "chop only pays the work penalty");
  assert.equal(odds(at("fog", { shelters: [grass.join(",")] }), "forage"), clear, "cover keeps fog out");
  // A site next door is found in clear weather, missed in fog, found by standing on it in fog.
  const site = S.sites(world)[0], beside = [site.x + 1, site.y];
  const find = (kind, x, y) => { const g = at(kind, { x, y }); const ev = []; S.discover(g, ev, world); return S.seenSite(g, site.kind); };
  if (S.tile(world, ...beside) && "GFSRMH".includes(S.tile(world, ...beside))) {
    assert.equal(find("clear", ...beside), true);
    assert.equal(find("fog", ...beside), false, "fog: next door is too far to see");
  }
  assert.equal(find("fog", site.x, site.y), true, "standing on it still finds it");
  // Predators: fog multiplies the night risk, a storm cuts it.
  const risk = kind => S.predatorRisk(at(kind, { x: forest[0], y: forest[1] }, 17), world);
  assert.ok(Math.abs(risk("fog") / risk("clear") - S.WEATHER.fog.pred) < 1e-9);
  assert.ok(risk("storm") < risk("clear"));
  const deer = S.animals(world).find(a => a.kind === "deer");
  assert.match(S.statusText(at("fog", { x: deer.x, y: deer.y }), world), /Fog hides tracks/);
  assert.doesNotMatch(S.statusText(at("clear", { x: deer.x, y: deer.y }), world), /Fog hides/);
});

test("heatwave: thirst drains faster, food turns sooner, racks dry faster, light clothes overheat", () => {
  const thirst = kind => { const g = at(kind); S.tick(g, "work", NEVER, world); return 100 - g.thirst; };
  assert.ok(Math.abs(thirst("heat") / thirst("clear") - S.WEATHER.heat.thirst) < 1e-9);
  const rot = kind => { const g = at(kind); g.inv.fish = 1; g.batches.fish = [[1, g.time - 60]]; S.tick(g, "work", NEVER, world); return g.inv.fish; };
  assert.equal(rot("clear"), 1, "60-tick fish keeps in clear weather");
  assert.equal(rot("heat"), 0, "and rots in a heatwave");
  const dryIn = kind => { const g = at(kind, { racks: [grass], drying: [{ x: grass[0], y: grass[1], kind: "fish", n: 1, done: 0 }] }); g.drying[0].done = g.time + 24; S.tick(g, "work", NEVER, world); return g.drying[0].done - g.time; };
  assert.ok(dryIn("heat") < dryIn("clear") && dryIn("clear") < dryIn("fog"), "heat hurries the rack, fog slows it");
  assert.equal(S.overheating(at("heat", { worn: { body: "jacket", head: null } }, 8), world), true, "a jacket is too much in a heatwave");
  assert.equal(S.overheating(at("clear", { worn: { body: "jacket", head: null } }, 8), world), false);
  assert.ok(odds(at("heat"), "fire") > odds(at("clear"), "fire"), "dry tinder catches easier");
});

test("cold snap: chill on top of the day, food keeps longer, drying slows, garments matter more", () => {
  const warmth = (kind, o = {}) => { const g = at(kind, { warmth: 80, worn: {}, ...o }); S.tick(g, "work", NEVER, world); return g.warmth; };
  assert.equal(warmth("cold"), 80 + S.WARM.day + S.WEATHER.cold.chill + S.SEASONS[S.seasonOfDay(dayOf("cold"))].temp);
  assert.ok(warmth("cold", { worn: { body: "hidecoat", head: "hidecap" } }) > warmth("cold"), "clothes keep the cold out");
  const rot = kind => { const g = at(kind); g.inv.fish = 1; g.batches.fish = [[1, g.time - 80]]; S.tick(g, "work", NEVER, world); return g.inv.fish; };
  assert.equal(rot("clear"), 0, "80-tick fish is gone in clear weather");
  assert.equal(rot("cold"), 1, "a cold snap keeps it");
  const g = at("cold"); g.inv.fish = 1; g.batches.fish = [[1, g.time - 30]];
  assert.equal(S.spoiled(g, "fish"), false, "and it is not even risky yet");
});

test("thunderstorm: no fire or signal in the open, lightning hurts the exposed, windfall after", () => {
  const g = at("thunder"); g.inv.wood = 12;
  const fire = S.doAct(g, world, "fire", NEVER);
  assert.equal(fire.ok, false); assert.match(fire.msg, /thunderstorm/i); assert.equal(g.inv.wood, 12);
  assert.equal(S.raining(at("thunder")), true, "rainwater and no signal, like a storm");
  const struck = at("thunder", { injury: 0 });
  const notes = S.tick(struck, "work", () => 0, world);
  assert.equal(struck.injury, 1); assert.ok(notes.some(n => /Lightning/.test(n)), notes.join("|"));
  const covered = at("thunder", { injury: 0, shelters: [grass.join(",")] });
  S.tick(covered, "work", () => 0, world);
  assert.equal(covered.injury, 0, "cover is safe from lightning");
  // The day after a thunderstorm, chopping brings in more.
  let d = 3; while (S.weatherOfDay(world.seed, d - 1) !== "thunder" || S.weatherOfDay(world.seed, d) !== "clear") d++;
  const after = Object.assign(at("clear"), { time: (d - 1) * 24 + 4, x: forest[0], y: forest[1] });
  assert.equal(S.windfall(after), true);
  assert.ok(S.plenty(after, "chop", world) > S.plenty(at("clear", { x: forest[0], y: forest[1] }), "chop", world));
  assert.match(S.statusText(after, world), /Fallen branches/);
});

test("calm clear: better odds, better rest in the open, faster drying, less thirst", () => {
  assert.ok(odds(at("calm"), "forage") > odds(at("clear"), "forage"));
  const rest = kind => { const g = at(kind, { energy: 10, beds: [grass.join(",")] }, 17); S.tick(g, "sleep", NEVER, world); return g.energy; };
  assert.ok(rest("calm") > rest("clear") && rest("clear") > rest("thunder"), "calm rest beats clear beats thunder");
  const wet = kind => { const g = at(kind, { wet: 50 }); S.tick(g, "work", NEVER, world); return g.wet; };
  assert.ok(wet("calm") < wet("clear") && wet("heat") < wet("calm"), "calm and heat dry him faster");
});

test("forecast: a guess rolled from the seed, intuition makes it righter, shown in HUD, journal and status", () => {
  const man = (seed, day, char) => Object.assign(S.newGame(world, char), { wseed: seed, time: (day - 1) * 24 + 10 });
  const g = man(3, 5, { bg: "castaway", intuition: 3 });
  assert.deepEqual(S.forecast(g), S.forecast({ ...g, time: g.time + 5 }), "the same guess all day");
  assert.match(S.forecast(g).text, /tomorrow (looks like|might bring)/);
  const rate = char => { let hit = 0, n = 0; for (let seed = 1; seed <= 25; seed++) for (let d = 2; d <= 120; d++) { n++; if (S.forecast(man(seed, d, char)).code === S.weatherOfDay(seed, d + 1)) hit++; } return hit / n; };
  const sharp = rate({ bg: "survivalist", intuition: 5 }), dull = rate({ bg: "office", intuition: 1 });
  assert.ok(sharp > 0.8 && dull < 0.6 && sharp > dull + 0.25, `sharp ${sharp.toFixed(2)} dull ${dull.toFixed(2)}`);
  assert.ok(S.forecast(man(3, 5, { bg: "survivalist", intuition: 5 })).sure);
  // A notable tomorrow shows as a badge from mid-morning; the journal and status line always carry the signs.
  let d = 2; while (!["heat", "cold", "thunder", "storm"].includes(S.forecast(man(world.seed, d, { bg: "survivalist", intuition: 5 })).code)) d++;
  const hg = Object.assign(S.newGame(world, { bg: "survivalist", intuition: 5 }), { time: (d - 1) * 24 + 10 });
  assert.ok(Hud.badges(hg, world).some(b => b.text.startsWith("tomorrow:")), Hud.badges(hg, world).map(b => b.text).join());
  assert.ok(Hud.sky(hg, hg.time).forecast.code);
  const blocks = Journal.journal({ g: hg, world, mem: {}, mode: "normal", legacy: [] });
  assert.ok(blocks.some(b => b.text === "Sky") && blocks.some(b => /tomorrow/.test(b.text || "")));
  assert.match(S.statusText(hg, world), /Sky signs: .*tomorrow/);
});

test("planner reads the sky: fill before heat, wood before cold, a roof before thunder, no exposed sleep in thunder", () => {
  const q = tomorrow => ({ acts: S.ACTS, WOOD: S.WOOD, forecast: () => tomorrow, sheltered: () => false, home: () => false,
    atWater: () => true, within: () => true, hasNear: () => true });
  const base = o => Object.assign(at("clear", {}, 10), o);
  const thirsty = base(); thirsty.inv.flask = 1;
  assert.deepEqual(Pl.weatherDue(thirsty, "forage", "forage", q("heat")).steps, [{ act: "fill" }]);
  assert.equal(Pl.weatherDue(base(), "forage", "forage", q("heat")), null, "no container, no fill");
  assert.match(Pl.weatherDue(base(), "forage", "forage", q("cold")).say, /gather wood/);
  assert.deepEqual(Pl.weatherDue(base(), "forage", "forage", q("thunder")).steps, [{ act: "shelter" }]);
  assert.equal(Pl.weatherDue(base({ inv: { ...base().inv, wood: 9 } }), "forage", "forage", q("cold")), null, "wood in hand: nothing to do");
  assert.equal(Pl.weatherDue(at("clear", {}, 4), "forage", "forage", q("cold")), null, "not before mid-morning");
  assert.equal(Pl.weatherDue(base(), "sleep", "sleep", q("thunder")), null, "sleep has its own prep");
  // Integration: a forecast heatwave tomorrow fills the flask before foraging, once.
  let d = 2; const probe = () => Object.assign(S.newGame(world, { bg: "castaway", intuition: 5 }), { time: (d - 1) * 24 + 10 });
  while (S.forecast(probe()).code !== "heat" || S.weatherOfDay(world.seed, d) === "thunder") d++;
  const g = probe(); g.x = sand[0]; g.y = sand[1]; g.inv.flask = 1; g.hunger = 90; g.thirst = 90;
  const r = S.runPlan(g, world, S.sanitizePlan({ steps: [{ act: "forage" }] }, world), () => 0.3);
  assert.ok(r.events.some(e => /heat tomorrow/.test(e.msg)), r.events.map(e => e.msg).join("|"));
  assert.ok(S.waterCarried(g) > 0, "containers filled");
  // Sleeping in a thunderstorm builds cover first, whoever he is.
  const sleeper = at("thunder", { energy: 30 }); sleeper.inv.wood = 6;
  const sr = S.runPlan(sleeper, world, S.sanitizePlan({ steps: [{ act: "sleep" }] }, world), NEVER);
  assert.ok(sr.events.some(e => /Lightning is cracking/.test(e.msg)), sr.events.map(e => e.msg).join("|"));
  assert.ok(S.sheltered(sleeper, world), "he sleeps under a roof");
});

test("painter: weather is dynamic, deterministic, and never rebuilds the static layers", () => {
  const rows = S.genWorld(42).rows, v = Iso.view(rows[0].length, rows.length, { lift: 34 });
  const rec = () => { const log = [], x = { log, fills: [] };
    for (const m of ["beginPath", "closePath", "stroke", "save", "restore", "ellipse", "drawImage", "setTransform"]) x[m] = () => log.push(m);
    x.fillRect = () => log.push("rect:" + x.fillStyle); x.moveTo = (a, b) => log.push("m" + a + "," + b); x.lineTo = (a, b) => log.push("l" + a + "," + b);
    x.fill = () => { x.fills.push(x.fillStyle); log.push("f" + x.fillStyle) }; return x; };
  const paint = o => { const x = rec(); V.drawScene(x, v, rows, { player: { x: 5, y: 5 }, dark: 0, time: 1.3, ...o }); return x; };
  for (const code of ["fog", "heat", "calm", "cold", "thunder", "storm", "rain"]) {
    assert.deepEqual(paint({ weather: code }).log, paint({ weather: code }).log, code + " deterministic");
    assert.notDeepEqual(paint({ weather: code }).log, paint({ weather: "clear" }).log, code + " paints something");
    assert.ok(paint({ weather: code }).log.length - paint({ weather: "clear" }).log.length < 220, code + " stays a light overlay");
  }
  // Lightning flashes only while animating: with no time (reduced motion) thunder has no flash rect.
  const flash = o => paint(o).log.filter(l => l.startsWith("rect:rgba(225,235,255")).length;
  assert.ok(flash({ weather: "thunder", time: 0.05 }) > 0, "flash while animating");
  const still = rec(); V.drawScene(still, v, rows, { player: { x: 5, y: 5 }, dark: 0, weather: "thunder" });
  assert.equal(still.log.filter(l => l.startsWith("rect:rgba(225,235,255")).length, 0, "no flash without animation");
  assert.ok(still.log.length > paint({ weather: "clear" }).log.length - 400, "the tint and streaks still show");
  // Changing only the weather does not rebuild cached static layers.
  const made = [], makeCanvas = (w, h) => { const cv = { width: w, height: h, ctx: rec() }; cv.getContext = () => cv.ctx; made.push(cv); return cv; };
  const cache = {}, scene = { player: { x: 5, y: 5 }, shelters: [[5, 5]], time: 1, viewport: { x: 200, y: 0, width: 420, height: 500 }, scale: 1.5, cache, makeCanvas };
  V.drawScene(rec(), v, rows, { ...scene, weather: "clear" }); const built = made.length;
  V.drawScene(rec(), v, rows, { ...scene, weather: "thunder", time: 2 });
  V.drawScene(rec(), v, rows, { ...scene, weather: "fog", time: 3 });
  assert.equal(made.length, built, "weather changes rebuild nothing");
});

test("old saves: weather needs no stored field and cleanState derives it from the seed", () => {
  const old = { x: grass[0], y: grass[1], time: (dayOf("thunder") - 1) * 24 + 4, hp: 10, inv: { wood: 3 } };
  const g = S.cleanState(old, world);
  assert.equal(S.weatherOf(g), "thunder");
  assert.ok(!("weather" in g) && !("forecast" in g), "nothing new is saved");
  assert.ok(S.forecast(g).code in S.WEATHER);
  const round = S.cleanState(JSON.parse(JSON.stringify(g)), world);
  assert.equal(S.weatherOf(round), "thunder");
});
