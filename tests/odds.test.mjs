import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url), S = require("../engine/survival.js"), Ch = require("../engine/character.js");
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
const ALWAYS = () => 0, NEVER = () => 0.999;
// A roll that succeeds without being a stroke of luck (ALWAYS, at 0, is the luckiest roll there is: one extra in the haul).
const SOLID = () => 0.2;

const W = { start: [2, 2], seed: 1, rows: ["WWGFFF", "WSGFFF", "GGGGGG", "GGGGGR", "GGGGRR"] };
const game = (o = {}) => Object.assign(S.newGame(W), o);
const at = (x, y, o = {}) => game({ x, y, ...o });
const withSkill = (s, k, lvl) => { s.xp = { ...s.xp, [k]: Ch.xpFor(lvl) }; return s; };
const dayOf = kind => { for (let d = 2; d < 500; d++) if (S.weatherOfDay(W.seed, d) === kind) return d; throw new Error("no " + kind + " day"); };
const hour = (d, h) => (d - 1) * S.DAY_LEN + h;
const wood = n => ({ ...S.newGame(W).inv, wood: n });

test("skill adds to the chance of its own act, and only that act", () => {
  const base = S.chance(at(2, 2), "fish", W);
  assert.ok(Math.abs(S.chance(withSkill(at(2, 2), "fishing", 5), "fish", W) - (base + 0.2)) < 1e-9);
  assert.equal(S.chance(withSkill(at(2, 2), "hunting", 5), "fish", W), base);
  assert.equal(S.chance(withSkill(at(2, 2, { tools: { spear: 20 } }), "fishing", 10), "fish", W), 0.95, "capped");
});
test("hunting also leans on sneaking, and a quiet build helps", () => {
  const forest = (o = {}) => at(3, 1, o), base = S.chance(forest(), "hunt", W);
  assert.ok(S.chance(withSkill(forest(), "sneaking", 4), "hunt", W) > base);
  assert.ok(S.chance(withSkill(forest(), "sneaking", 4), "forage", W) === S.chance(forest(), "forage", W), "other acts ignore sneaking");
  const quiet = forest({ char: Ch.clean({ traits: ["featherweight"] }) });
  assert.ok(S.chance(quiet, "hunt", W) > base);
});
test("tired, hungry or thirsty hands work worse, each state costing a little", () => {
  const base = S.chance(at(2, 2), "fish", W);
  const one = S.chance(at(2, 2, { energy: 10 }), "fish", W), three = S.chance(at(2, 2, { energy: 10, hunger: 10, thirst: 10 }), "fish", W);
  assert.ok(Math.abs(one - (base - 0.05)) < 1e-9);
  assert.ok(Math.abs(three - (base - 0.15)) < 1e-9);
  assert.equal(S.weak(at(2, 2)), 0);
});
test("skilled hands are quicker, never below half the time; yields grow with skill", () => {
  assert.equal(S.ticksFor(at(2, 2), "chop"), S.ACTS.chop.ticks);
  assert.equal(S.ticksFor(withSkill(at(2, 2), "building", 10), "chop"), Math.ceil(S.ACTS.chop.ticks / 2));
  assert.equal(S.ticksFor(withSkill(at(2, 2), "fishing", 10), "wait"), S.ACTS.wait.ticks, "one-tick acts stay one tick");
  const chop = lvl => { const s = withSkill(at(3, 1), "building", lvl), t0 = s.time; S.doAct(s, W, "chop", SOLID); return { wood: s.inv.wood, ticks: s.time - t0 }; };
  assert.equal(chop(0).wood, 2); assert.equal(chop(4).wood, 3);
  assert.ok(chop(6).ticks < chop(0).ticks);
  const forage = lvl => { const s = withSkill(at(2, 2), "foraging", lvl); S.doAct(s, W, "forage", SOLID); return s.inv.berries; };
  assert.equal(forage(4), forage(0) + 1);
});

test("fire: dry tinder lights, wet wood is worse, cover and firemaking help; a failure wastes only one wood", () => {
  const rainDay = hour(dayOf("rain"), 4), clear = at(2, 2, { time: hour(1, 4) });
  const rain = (o = {}) => at(2, 2, { time: rainDay, ...o });
  assert.equal(S.chance(clear, "fire", W), 0.8);
  assert.ok(Math.abs(S.chance(rain(), "fire", W) - S.FORTUNE * S.fortune(rain()) - 0.6) < 1e-9, "wet wood (less the luck of the day)");
  assert.ok(S.chance(rain({ shelters: ["2,2"] }), "fire", W) > S.chance(clear, "fire", W) - 1e-9, "cover keeps tinder dry");
  assert.ok(S.chance(withSkill(rain(), "firemaking", 4), "fire", W) > S.chance(rain(), "fire", W));
  // Night does not hurt tinder.
  assert.equal(S.chance(at(2, 2, { time: hour(1, 18) }), "fire", W), 0.8);
  const s = rain({ inv: wood(5) }), r = S.doAct(s, W, "fire", NEVER);
  assert.equal(r.ok, false); assert.match(r.msg, /wet wood/i);
  assert.equal(s.inv.wood, 4); assert.equal(s.fires.length, 0); assert.ok(s.time > rainDay);
  const dryTry = at(2, 2, { time: hour(1, 4), inv: wood(5) }), d = S.doAct(dryTry, W, "fire", NEVER);
  assert.match(d.msg, /tinder/i); assert.equal(dryTry.inv.wood, 4);
  const lit = at(2, 2, { time: hour(1, 4), inv: wood(5) }); assert.equal(S.doAct(lit, W, "fire", ALWAYS).ok, true); assert.equal(lit.inv.wood, 3);
});
test("fire: a failed attempt is trained a little, a success more, and levelling is announced", () => {
  const miss = at(2, 2, { inv: wood(5) }); S.doAct(miss, W, "fire", NEVER);
  const hit = at(2, 2, { inv: wood(5) }); S.doAct(hit, W, "fire", ALWAYS);
  assert.ok(miss.xp.firemaking > 0 && miss.xp.firemaking < hit.xp.firemaking);
});
test("planner: a fire that will not catch is tried again with fresh wood, and the plan still ends with a meal", () => {
  const world = S.genWorld(7), g = S.newGame(world);
  g.hunger = 30; g.inv.fish = 1; g.inv.wood = 4;
  // Rolls: the first fire fails (0.99), then everything works.
  let first = true; const rng = () => { if (first && g.inv.wood < 4) { first = false; return 0.99; } return 0.1; };
  const r = S.runPlan(g, world, S.sanitizePlan({ steps: [{ act: "cook" }, { act: "eat" }] }, world), rng);
  const fires = r.events.filter(e => e.act === "fire");
  assert.ok(fires.length >= 2 && !fires[0].ok && fires.at(-1).ok, "retried: " + fires.map(f => f.ok));
  assert.ok(r.events.some(e => e.act === "cook" && e.ok) && r.events.some(e => e.act === "eat" && e.ok));
});

// ---- Boar ----
const boarWorld = S.genWorld(7), boar = S.animals(boarWorld).find(a => a.kind === "boar");
const onBoar = (o = {}) => Object.assign(S.newGame(boarWorld), { x: boar.x, y: boar.y, time: hour(1, 4) }, o);
test("boar: a fighter fights, a nervous office worker runs, and odds follow skill, spear and condition", () => {
  assert.ok(boar, "the test world has a boar");
  const office = onBoar(), fighter = withSkill(onBoar({ tools: { spear: 20 } }), "fighting", 4);
  const o = S.boarOdds(office), f = S.boarOdds(fighter);
  assert.ok(o.flee > o.fight, "untrained: running is the better bet");
  assert.ok(f.fight > f.flee, "trained with a spear: fight");
  assert.ok(S.boarOdds(withSkill(onBoar(), "sneaking", 5)).flee > o.flee);
  assert.ok(S.boarOdds(onBoar({ injury: 2 })).fight < o.fight);
  for (const x of [o, f]) for (const v of [x.fight, x.flee]) assert.ok(v >= 0.05 && v <= 0.9);
});
// Rolls for a boar hunt: the hunt roll, whether the boar charges, the outcome roll.
test("boar: a fight can be won (3 meat) or lost (hurt); training follows the choice", () => {
  const won = withSkill(onBoar({ tools: { spear: 20 } }), "fighting", 4), a = S.doAct(won, boarWorld, "hunt", seq(0.99, 0.1, 0.0));
  assert.equal(a.ok, true); assert.equal(a.enc, "fight"); assert.equal(won.inv.meat, 4, "3 meat, one more for the spear and the boar's ground"); assert.equal(won.injury, 0);
  assert.ok(won.xp.fighting > Ch.xpFor(4), "fighting trained");
  const lost = withSkill(onBoar({ tools: { spear: 20 } }), "fighting", 4), b = S.doAct(lost, boarWorld, "hunt", seq(0.99, 0.1, 0.99));
  assert.equal(b.ok, false); assert.equal(lost.inv.meat, 0); assert.equal(lost.injury, 1); assert.match(b.msg, /lose the fight/);
});
test("boar: fleeing works or fails, trains sneaking, and a boar may also just wander off", () => {
  const ok = onBoar(), a = S.doAct(ok, boarWorld, "hunt", seq(0.99, 0.1, 0.0));
  assert.equal(a.enc, "flee"); assert.equal(a.won, true); assert.equal(ok.injury, 0); assert.match(a.msg, /slip away/);
  const hurt = onBoar(), b = S.doAct(hurt, boarWorld, "hunt", seq(0.99, 0.1, 0.99));
  assert.equal(hurt.injury, 1); assert.match(b.msg, /outrun/);
  assert.ok(hurt.xp.sneaking > 0, "sneaking trained by the run");
  const calm = onBoar(), c = S.doAct(calm, boarWorld, "hunt", seq(0.99, 0.9));
  assert.equal(c.enc, undefined); assert.equal(calm.injury, 0); assert.match(c.msg, /scent/);
  const feather = onBoar({ char: Ch.clean({ traits: ["featherweight"] }) }), d = S.doAct(feather, boarWorld, "hunt", seq(0.99, 0.1, 0.99));
  assert.equal(feather.injury, 2, "featherweight takes injuries harder");
  assert.equal(d.ok, false);
});
test("boar: a clean hunt still just brings it down for the meat", () => {
  const s = onBoar(); const r = S.doAct(s, boarWorld, "hunt", SOLID);
  assert.equal(r.ok, true); assert.equal(s.inv.meat, 2); assert.equal(r.enc, undefined);
});

test("hunt stances: sneak adds 10 points to the shot, fight or flee forces the answer to a charge", () => {
  const base = S.chance(onBoar(), "hunt", boarWorld), sneaky = S.chance(onBoar(), "hunt", boarWorld, { sneak: true });
  assert.ok(Math.abs(sneaky - base - 0.1) < 1e-9, "sneak +10%: " + base + " -> " + sneaky);
  assert.equal(S.chance(onBoar(), "fish", boarWorld, { sneak: true }), S.chance(onBoar(), "fish", boarWorld), "only a hunt benefits");
  // The untrained office worker would run; told to fight, he fights. The trained spear fighter would fight; told to flee, he runs.
  const forced = S.doAct(onBoar(), boarWorld, "hunt", seq(0.99, 0.1, 0.99), { fight: true });
  assert.equal(forced.enc, "fight"); assert.match(forced.msg, /lose the fight/);
  const ran = S.doAct(withSkill(onBoar({ tools: { spear: 20 } }), "fighting", 4), boarWorld, "hunt", seq(0.99, 0.1, 0.0), { flee: true });
  assert.equal(ran.enc, "flee"); assert.equal(ran.won, true); assert.match(ran.msg, /slip away/);
  assert.equal(S.doAct(onBoar(), boarWorld, "hunt", seq(0.99, 0.1, 0.0), { fight: true, flee: true }).enc, "fight", "fight wins if both are given");
});
test("hunt stances survive the sanitizer, and only on a hunt", () => {
  const plan = S.sanitizePlan({ steps: [{ act: "hunt", flee: true, sneak: true }, { act: "hunt", fight: true, flee: true }, { act: "fish", sneak: true, fight: true }, { act: "hunt", sneak: "yes" }] }, boarWorld).steps;
  assert.deepEqual(plan, [{ act: "hunt", flee: true, sneak: true }, { act: "hunt", fight: true }, { act: "fish" }, { act: "hunt" }]);
});

// ---- Balance: seeded simulations keep the numbers in sensible bands ----
const rate = (n, trial) => { const rng = S.seeded(12345); let k = 0; for (let i = 0; i < n; i++) if (trial(rng)) k++; return k / n; };
test("balance: fire odds across skill and weather stay in sensible bands (seeded)", () => {
  const light = (lvl, o) => rate(2000, rng => S.doAct(withSkill(at(2, 2, { inv: wood(5), ...o }), "firemaking", lvl), W, "fire", rng).ok);
  const clearDay = { time: hour(1, 4) }, rainDay = { time: hour(dayOf("rain"), 4) };
  const clear0 = light(0, clearDay), wet0 = light(0, rainDay), wet5 = light(5, rainDay), cover0 = light(0, { ...rainDay, shelters: ["2,2"] });
  assert.ok(clear0 > 0.75 && clear0 < 0.85, "clear, no skill ~80%: " + clear0);
  assert.ok(wet0 > 0.55 && wet0 < 0.65, "wet, no skill ~60%: " + wet0);
  assert.ok(wet5 > 0.75, "skill makes up for the rain: " + wet5);
  assert.ok(cover0 > clear0 - 0.02, "shelter beats the rain: " + cover0);
});
test("balance: a boar is dangerous for the untrained and a fair fight for a trained hunter (seeded)", () => {
  const run = make => { const rng = S.seeded(777); let meat = 0, hurt = 0; const n = 2000; for (let i = 0; i < n; i++) { const s = make(); S.doAct(s, boarWorld, "hunt", rng); if (s.inv.meat) meat++; if (s.injury) hurt++; } return { meat: meat / n, hurt: hurt / n }; };
  const green = run(() => onBoar()), hunter = run(() => withSkill(withSkill(withSkill(onBoar({ tools: { spear: 20 } }), "hunting", 3), "sneaking", 3), "fighting", 3));
  assert.ok(hunter.meat > green.meat + 0.15, "hunter feeds more often: " + JSON.stringify([green, hunter]));
  assert.ok(green.hurt > hunter.hurt && green.hurt < 0.4, "injuries stay survivable: " + JSON.stringify([green, hunter]));
  assert.ok(hunter.hurt < 0.25);
});
test("balance: a whole day's chance table is deterministic for a seed", () => {
  const a = rate(500, rng => S.doAct(at(1, 1), W, "fish", rng).ok), b = rate(500, rng => S.doAct(at(1, 1), W, "fish", rng).ok);
  assert.equal(a, b);
  assert.ok(a > 0.4 && a < 0.6, "fishing ~50% for a beginner: " + a);
});
