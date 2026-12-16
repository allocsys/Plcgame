import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

// Time, chance and yield all move with place, character and luck (the conditions model in survival.js).
const require = createRequire(import.meta.url), S = require("../engine/survival.js"), Ch = require("../engine/character.js");
const SOLID = () => 0.2; // succeeds, no stroke of luck
const W = { start: [2, 2], seed: 1, rows: ["WWGFFF", "WSGFFF", "GGGGGG", "GGGGGR", "GGGGRR"] };
const at = (x, y, o = {}) => Object.assign(S.newGame(W), { x, y }, o);
const withSkill = (s, k, lvl) => { s.xp = { ...s.xp, [k]: Ch.xpFor(lvl) }; return s; };
const dayOf = kind => { for (let d = 2; d < 500; d++) if (S.weatherOfDay(W.seed, d) === kind) return d; throw new Error("no " + kind); };
const hour = (d, h) => (d - 1) * S.DAY_LEN + h;
const noon = hour(1, 4);

test("the luck of the day is seeded, within -1..1, neutral on day 1, and differs between days", () => {
  assert.equal(S.fortune(at(2, 2, { time: noon })), 0);
  const days = Array.from({ length: 40 }, (_, i) => S.fortune(at(2, 2, { time: hour(i + 2, 4) })));
  assert.ok(days.every(v => v >= -1 && v <= 1));
  assert.ok(days.some(v => v > 0.3) && days.some(v => v < -0.3), "good and bad days both occur");
  assert.equal(S.fortune(at(2, 2, { time: hour(7, 4) })), S.fortune(at(2, 2, { time: hour(7, 20) })), "one luck per day");
  assert.equal(S.fortune(at(2, 2, { time: hour(7, 4) })), S.fortune(at(2, 2, { time: hour(7, 4) })), "deterministic");
});

test("a good day lifts every chance a little, a bad day lowers it", () => {
  const days = Array.from({ length: 60 }, (_, i) => i + 2), f = d => S.fortune(at(2, 2, { time: hour(d, 4) }));
  const good = days.find(d => f(d) > 0.8), bad = days.find(d => f(d) < -0.8);
  // Weather moves chances too, so compare against the same state with the luck taken back out.
  const raw = d => { const g = at(2, 2, { time: hour(d, 4) }); return S.chance(g, "fish", W) - S.FORTUNE * f(d); };
  assert.ok(Math.abs(S.chance(at(2, 2, { time: hour(good, 4) }), "fish", W) - raw(good) - S.FORTUNE * f(good)) < 1e-9);
  assert.ok(S.chance(at(2, 2, { time: hour(good, 4) }), "fish", W) > raw(good) + 0.03);
  assert.ok(S.chance(at(2, 2, { time: hour(bad, 4) }), "fish", W) < raw(bad) - 0.03);
});

test("time: strain, darkness and weather slow work; skill, nimble hands and shelter speed it", () => {
  const base = S.pace(at(3, 1, { time: noon }), "chop");
  assert.equal(base, 1);
  assert.ok(S.pace(at(3, 1, { time: noon, injury: 2 }), "chop") > 1.3, "hurt");
  assert.ok(S.pace(at(3, 1, { time: noon, illness: 1, energy: 5, hunger: 5 }), "chop") > S.pace(at(3, 1, { time: noon, illness: 1 }), "chop"), "more strain, slower");
  assert.ok(S.pace(at(3, 1, { time: noon, warmth: 5 }), "chop") > 1, "cold hands");
  assert.ok(S.pace(at(3, 1, { time: hour(1, 20) }), "chop") > 1.1, "dark");
  assert.ok(S.pace(at(3, 1, { time: hour(1, 20), fires: [{ x: 3, y: 1, until: 999 }] }), "chop") < S.pace(at(3, 1, { time: hour(1, 20) }), "chop"), "a fire gives light");
  const storm = hour(dayOf("storm"), 4);
  assert.ok(S.pace(at(3, 1, { time: storm }), "chop") > 1.3, "storm");
  assert.ok(S.pace(at(3, 1, { time: storm, shelters: ["3,1"] }), "chop") < S.pace(at(3, 1, { time: storm }), "chop"), "shelter keeps weather out");
  assert.ok(S.pace(at(3, 1, { time: noon, char: Ch.clean({ traits: ["nimble"] }) }), "chop") < 1, "nimble");
  assert.equal(S.pace(at(3, 1, { time: noon, injury: 3 }), "eat"), 1, "eating is not work");
  for (const s of [at(3, 1, { time: storm, injury: 3, illness: 2, energy: 0, hunger: 0, thirst: 0 })]) for (const act of ["chop", "fire", "shelter"]) {
    const t = S.ACTS[act].ticks, k = S.ticksFor(s, act);
    assert.ok(k > t && k <= 2 * t, act + " " + k);
  }
  assert.ok(S.ticksFor(withSkill(at(3, 1, { time: noon, injury: 2 }), "building", 10), "chop") <= S.ACTS.chop.ticks, "skill can offset a wound");
});

test("yield: place, tools and skill raise the haul; strain, dark and weather cut it", () => {
  const forest = (o = {}) => at(3, 1, { time: noon, ...o });
  assert.equal(S.plenty(forest(), "chop", W), 1);
  assert.equal(S.plenty(forest(), "eat", W), 1, "no haul for acts that bring nothing in");
  assert.ok(S.plenty(at(1, 1, { time: noon, tools: { spear: 20 } }), "fish", W) > S.plenty(at(1, 1, { time: noon }), "fish", W), "a spear helps at the water");
  assert.ok(S.plenty(withSkill(forest(), "building", 8), "chop", W) > 1);
  assert.ok(S.plenty(forest({ injury: 3, illness: 2 }), "chop", W) < 0.7);
  assert.ok(S.plenty(forest({ time: hour(1, 20) }), "chop", W) < 1, "dark");
  assert.ok(S.plenty(forest({ time: hour(dayOf("storm"), 4) }), "chop", W) < 1, "storm");
  const f = S.plenty(forest({ injury: 3, illness: 3, energy: 0, hunger: 0, thirst: 0, time: hour(dayOf("storm"), 22) }), "chop", W);
  assert.ok(f >= 0.5 && f <= 1.6, "kept within 0.5..1.6: " + f);
  const best = S.plenty(withSkill(at(1, 1, { time: noon, tools: { spear: 20 }, char: Ch.clean({ traits: ["nimble"] }) }), "fishing", 10), "fish", W);
  assert.ok(best <= 1.6);
});

test("the haul on the ground follows the same factors", () => {
  const chop = o => { const s = at(3, 1, { time: noon, ...o }); S.doAct(s, W, "chop", SOLID); return s.inv.wood; };
  assert.equal(chop({}), 2);
  assert.ok(chop({ injury: 3, illness: 2, energy: 0 }) < chop({}), "a wreck brings home less");
  assert.ok(chop({ injury: 3, illness: 2, energy: 0 }) >= 1, "but never nothing on a success");
  assert.ok(chop({ char: Ch.clean({ traits: ["nimble"] }), xp: { building: Ch.xpFor(8) } }) >= 3);
  const fish = o => { const s = at(1, 1, { time: noon, ...o }); S.doAct(s, W, "fish", SOLID); return s.inv.fish; };
  assert.equal(fish({}), 1);
  assert.ok(S.plenty(at(1, 1, { time: noon, tools: { spear: 20 }, xp: { fishing: Ch.xpFor(10) } }), "fish", W) > 1.4, "a skilled spear fisher is close to a second fish");
  assert.equal(fish({ tools: { spear: 20 }, xp: { fishing: Ch.xpFor(10) } }), 1, "but one fish is still the usual haul at an ordinary spot");
});

test("luck: the best slice of a success is a stroke of luck (+1 haul, a tick saved), the worst slice of a failure a mishap (a tick lost)", () => {
  const p = S.chance(at(3, 1, { time: noon }), "chop", W), t = S.ticksFor(at(3, 1, { time: noon }), "chop");
  const lucky = at(3, 1, { time: noon }), a = S.doAct(lucky, W, "chop", () => 0);
  assert.equal(a.ok, true); assert.equal(lucky.inv.wood, 3); assert.match(a.msg, /stroke of luck/); assert.equal(lucky.time - noon, t - 1);
  const plain = at(3, 1, { time: noon }), b = S.doAct(plain, W, "chop", () => p * 0.5);
  assert.equal(plain.inv.wood, 2); assert.doesNotMatch(b.msg, /luck/); assert.equal(plain.time - noon, t);
  const miss = at(3, 1, { time: noon }), c = S.doAct(miss, W, "chop", () => 0.999);
  assert.equal(c.ok, false); assert.match(c.msg, /Bad luck/); assert.equal(miss.time - noon, t + 1);
  const dull = at(3, 1, { time: noon }), d = S.doAct(dull, W, "chop", () => p + (1 - p) * 0.3);
  assert.equal(d.ok, false); assert.doesNotMatch(d.msg, /luck/); assert.equal(dull.time - noon, t);
  // A one-or-two tick job gains nothing from luck (it never drops below one tick), but still loses one on a mishap.
  const quick = at(2, 2, { time: noon }), e = S.doAct(quick, W, "forage", () => 0);
  assert.equal(S.ACTS.forage.ticks, 2);
  assert.equal(quick.time - noon, S.ticksFor(at(2, 2, { time: noon }), "forage"), "no tick saved on a short job");
  assert.equal(e.ok, true);
});

test("luck is rare: about 5% of tries are strokes of luck and about 5% mishaps (seeded)", () => {
  const rng = S.seeded(2024); let lucky = 0, bad = 0; const N = 4000;
  for (let i = 0; i < N; i++) { const s = at(3, 1, { time: noon }), r = S.doAct(s, W, "chop", rng); if (/stroke of luck/.test(r.msg)) lucky++; if (/Bad luck/.test(r.msg)) bad++; }
  assert.ok(lucky / N > 0.05 && lucky / N < 0.14, "lucky " + lucky / N);   // 12% of the success band (p is about 0.9)
  assert.ok(bad / N > 0.001 && bad / N < 0.03, "bad " + bad / N);          // 12% of the small failure band
});

test("balance: seeded averages rank a good day well above a wreck in a storm", () => {
  const mean = (mk, act) => { const rng = S.seeded(99); let wood = 0, ticks = 0, wins = 0; const N = 1500;
    for (let i = 0; i < N; i++) { const s = mk(); const t0 = s.time; const r = S.doAct(s, W, act, rng); wood += s.inv.wood + s.inv.fish + s.inv.berries + s.inv.meat; ticks += s.time - t0; wins += r.ok ? 1 : 0; }
    return { haul: wood / N, ticks: ticks / N, win: wins / N }; };
  const fit = () => withSkill(at(3, 1, { time: noon }), "building", 4);
  const wreck = () => at(3, 1, { time: hour(dayOf("storm"), 4), injury: 3, illness: 2, energy: 5, hunger: 5 });
  const good = mean(fit, "chop"), poor = mean(wreck, "chop");
  assert.ok(good.win > poor.win + 0.3, `win ${good.win} vs ${poor.win}`);
  assert.ok(good.haul > poor.haul * 1.5, `haul ${good.haul} vs ${poor.haul}`);
  assert.ok(good.ticks < poor.ticks, `ticks ${good.ticks} vs ${poor.ticks}`);
  assert.ok(good.win < 0.96 && poor.win > 0.04, "luck keeps it from being certain either way");
});

test("runPlan budgets with expected time, and a wreck gets less done in the same budget", () => {
  const run = o => { const s = at(3, 1, { time: noon, ...o }); const r = S.runPlan(s, W, S.sanitizePlan({ steps: ["chop", "chop", "chop", "chop"] }, W), SOLID); return { wood: s.inv.wood, ticks: r.ticks }; };
  const fit = run({}), wreck = run({ injury: 3, illness: 2, energy: 5 });
  assert.ok(wreck.ticks > fit.ticks && wreck.wood < fit.wood, JSON.stringify([fit, wreck]));
});
