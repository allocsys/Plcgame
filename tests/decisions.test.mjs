import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url), S = require("../engine/survival.js"), Ch = require("../engine/character.js"), I = require("../engine/intent.js");
const world = S.genWorld(7), OK = () => 0.3, SICK = () => 0, NEVER = () => 0.999;
const man = (bg, o = {}, char = {}) => Object.assign(S.newGame(world, { bg, ...char }), o);
const wood = (n, extra = {}) => ({ ...S.newGame(world).inv, wood: n, ...extra });
const run = (g, steps, rng = OK) => S.runPlan(g, world, S.sanitizePlan({ steps }, world), rng);
const acts = r => r.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act + (e.ok ? "" : "!"));
const stormDay = () => { let d = 2; while (S.weatherOfDay(world.seed, d) !== "storm") d++; return d; };

test("knowledge: background, skill, intelligence and lessons each teach; unknown topics are never known", () => {
  const kn = (c, xp = {}, les = {}, t = "boil") => Ch.knows(Ch.clean(c), xp, les, t);
  assert.equal(kn({ bg: "survivalist" }), true);
  assert.equal(kn({ bg: "office" }), false);
  assert.equal(kn({ bg: "office" }, { medicine: Ch.xpFor(2) }), true, "medicine 2 knows to boil");
  assert.equal(kn({ bg: "office", int: 4 }), true); assert.equal(kn({ bg: "office", int: 4 }, {}, {}, "bed"), false);
  assert.equal(kn({ bg: "office", int: 5 }, {}, {}, "bed"), true);
  assert.equal(kn({ bg: "office" }, {}, { boil: 1 }), true, "one lesson is enough at average intelligence");
  assert.equal(kn({ bg: "office", int: 2 }, {}, { boil: 1 }), false); assert.equal(kn({ bg: "office", int: 2 }, {}, { boil: 2 }), true, "a slow mind needs two");
  assert.equal(Ch.knows(Ch.clean({ bg: "survivalist" }), {}, {}, "nonsense"), false);
  assert.deepEqual(Ch.cleanLessons({ boil: 99, cook: -4, bed: "x", storm: 1.7 }), { boil: 9, cook: 0, bed: 0, storm: 1, treat: 0, hunger: 0, thirst: 0, energy: 0 });
  assert.equal(S.cleanState({ lessons: { boil: 2, junk: 1 } }, world).lessons.boil, 2);
  assert.equal(S.newGame(world).lessons.boil, 0, "old saves without lessons get zeros");
});

test("a vague drink: the survivalist boils first, the office worker drinks from the lake", () => {
  const pro = run(man("survivalist", { inv: wood(4) }), [{ act: "drink" }]), office = run(man("office", { inv: wood(4) }), [{ act: "drink" }]);
  assert.deepEqual(acts(pro).slice(-2), ["fire", "drink"]);
  assert.match(pro.events.find(e => e.act === "drink").msg, /boiled/);
  assert.ok(pro.events.some(e => e.act === "plan" && /boil/.test(e.msg)));
  assert.deepEqual(acts(office), ["drink"]); assert.doesNotMatch(office.events.at(-1).msg, /boiled/);
});
test("a desperate drinker does not wait for the kettle", () => {
  const g = man("survivalist", { inv: wood(4), thirst: 5 });
  assert.deepEqual(acts(run(g, [{ act: "drink" }])), ["drink"]);
});
test("an order to boil is always obeyed, whoever gives it: wood is gathered if needed", () => {
  const office = man("office"), r = run(office, [{ act: "drink", boil: true }]);
  const seen = acts(r); assert.ok(seen.indexOf("chop") < seen.indexOf("fire") && seen.indexOf("fire") < seen.indexOf("drink"), seen.join());
  assert.match(r.events.find(e => e.act === "drink").msg, /boiled/);
  // ...even for a survivalist who is not thirsty at all.
  assert.match(run(man("survivalist", { inv: wood(2), thirst: 90 }), [{ act: "drink", boil: true }]).events.find(e => e.act === "drink").msg, /boiled/);
});
test("a boil order that cannot be carried out says so instead of quietly drinking from the lake", () => {
  const bare = { start: [1, 1], seed: 1, rows: ["WWG", "WSG", "GGG"] };
  const g = Object.assign(S.newGame(bare, { bg: "office" }), { thirst: 40 });
  const r = S.runPlan(g, bare, S.sanitizePlan({ steps: [{ act: "drink", boil: true }] }, bare), OK);
  assert.ok(r.events.some(e => e.act === "plan" && !e.ok && /cannot boil/.test(e.msg)));
  assert.ok(!r.events.some(e => e.act === "drink")); assert.equal(g.thirst, 40 - 0);
});
test("sanitizePlan keeps boil only on drink", () => {
  const p = S.sanitizePlan({ steps: [{ act: "drink", boil: true }, { act: "eat", boil: true }, { act: "drink", boil: "yes" }] }, world);
  assert.deepEqual(p.steps, [{ act: "drink", boil: true }, { act: "eat" }, { act: "drink" }]);
});

test("mistakes teach: sick from lake water, the next vague drink boils", () => {
  const g = man("office", { inv: wood(4), thirst: 40 });
  assert.equal(S.knows(g, "boil"), false);
  const first = run(g, [{ act: "drink" }], SICK), d = first.events.find(e => e.act === "drink");
  assert.match(d.msg, /ill/); assert.ok(d.notes.some(n => /Lesson learned: boil water/.test(n)), d.notes.join());
  assert.equal(S.knows(g, "boil"), true);
  g.thirst = 40; g.fires = [];
  assert.ok(acts(run(g, [{ act: "drink" }])).includes("fire"), "now he boils");
});
test("a slow mind needs two mistakes; the first gives no lesson note", () => {
  const g = man("office", { inv: wood(4), thirst: 40 }, { int: 2 });
  const a = run(g, [{ act: "drink" }], SICK).events.find(e => e.act === "drink");
  assert.equal(a.notes.some(n => /Lesson/.test(n)), false); assert.equal(g.lessons.boil, 1); assert.equal(S.knows(g, "boil"), false);
  g.thirst = 40; g.illness = 0;
  const b = run(g, [{ act: "drink" }], SICK).events.find(e => e.act === "drink");
  assert.ok(b.notes.some(n => /Lesson/.test(n))); assert.equal(S.knows(g, "boil"), true);
});
test("raw food makes you ill and teaches cooking", () => {
  const g = man("office", { inv: wood(0, { fish: 2 }), hunger: 40 });
  const e = run(g, [{ act: "eat" }], SICK).events.find(e => e.act === "eat");
  assert.match(e.msg, /ill/); assert.ok(e.notes.some(n => /Lesson learned: cook raw/.test(n)));
});
test("the storm snuffing a fire teaches shelter first", () => {
  const g = man("office", { inv: wood(5), time: (stormDay() - 1) * 24 + 4 });
  const ev = S.doAct(g, world, "fire", OK);
  assert.equal(ev.ok, false); assert.ok(ev.notes.some(n => /Lesson learned: build a shelter/.test(n)), ev.notes.join());
  assert.equal(S.knows(g, "storm"), true);
});

test("a vague meal: who knows cooks raw fish first; the named item and the starving are not second-guessed", () => {
  const hunter = run(man("hunter", { inv: wood(2, { fish: 1 }), hunger: 50 }), [{ act: "eat" }]);
  assert.deepEqual(acts(hunter), ["fire", "cook", "eat"]); assert.match(hunter.events.at(-1).msg, /cooked/);
  assert.deepEqual(acts(run(man("office", { inv: wood(2, { fish: 1 }), hunger: 50 }), [{ act: "eat" }])), ["eat"]);
  assert.deepEqual(acts(run(man("hunter", { inv: wood(2, { fish: 1 }), hunger: 50 }), [{ act: "eat", item: "fish" }])), ["eat"], "an explicit order is obeyed");
  assert.deepEqual(acts(run(man("hunter", { inv: wood(2, { fish: 1 }), hunger: 8 }), [{ act: "eat" }])), ["eat"], "starving");
  const lit = man("hunter", { inv: wood(0, { meat: 1 }), hunger: 50 }); lit.fires = [{ x: lit.x, y: lit.y, until: 99 }];
  assert.deepEqual(acts(run(lit, [{ act: "eat" }])), ["cook", "eat"], "uses the fire that already burns");
});

test("a vague sleep: who knows builds a bed of cover first, and warms up on a cold night", () => {
  const pro = run(man("survivalist", { inv: wood(4) }), [{ act: "sleep" }]);
  assert.deepEqual(acts(pro), ["shelter", "sleep"]); assert.match(pro.events.at(-1).msg, /under your shelter/);
  assert.deepEqual(acts(run(man("office", { inv: wood(4) }), [{ act: "sleep" }])), ["sleep"]);
  const night = man("survivalist", { inv: wood(6), time: 17 });
  assert.deepEqual(acts(run(night, [{ act: "sleep" }])), ["shelter", "fire", "sleep"]);
  assert.deepEqual(acts(run(man("survivalist", { inv: wood(4) }), [{ act: "shelter" }, { act: "sleep" }])), ["shelter", "sleep"], "no double shelter");
});

test("waiting out a storm: who knows shelters first, the rest just wait", () => {
  const time = (stormDay() - 1) * 24 + 4;
  assert.deepEqual(acts(run(man("survivalist", { inv: wood(4), time }), [{ act: "wait" }])), ["shelter", "wait"]);
  assert.deepEqual(acts(run(man("office", { inv: wood(4), time }), [{ act: "wait" }])), ["wait"]);
  assert.deepEqual(acts(run(man("survivalist", { inv: wood(4) }), [{ act: "wait" }])), ["wait"], "fine weather: nothing to do");
});

test("treating a wound: who knows looks for herbs first, the rest only use what they carry", () => {
  const hurt = (bg, o = {}) => man(bg, { injury: 1, ...o });
  const pro = run(hurt("medic"), [{ act: "treat" }], () => 0.1);
  assert.ok(pro.events.some(e => e.act === "forage") && pro.events.at(-1).act === "treat" && pro.events.at(-1).ok, acts(pro).join());
  assert.deepEqual(acts(run(hurt("office"), [{ act: "treat" }])), ["treat!"], "no herbs, no idea where to look");
  assert.deepEqual(acts(run(hurt("office", { inv: wood(0, { herbs: 1 }) }), [{ act: "treat" }])), ["treat"], "an order with herbs in hand is obeyed");
  assert.deepEqual(acts(run(man("medic"), [{ act: "treat" }])), ["treat!"], "nothing to treat: no foraging");
});

test("planner stays inside its limits with all this knowledge", () => {
  const g = man("survivalist", { thirst: 30, hunger: 30 }), r = run(g, [{ act: "drink" }, { act: "eat" }, { act: "sleep" }], NEVER);
  assert.ok(r.ticks <= S.MAX_TICKS + 8 && r.events.length < 140, r.ticks + " ticks, " + r.events.length + " events");
});

test("intent: boil water is a local command that asks for boiling; plain drink stays plain", () => {
  assert.deepEqual(I.parse("boil water").steps, [{ act: "drink", boil: true }]);
  assert.deepEqual(I.parse("please boil some water").steps, [{ act: "drink", boil: true }]);
  assert.deepEqual(I.parse("drink boiled water").steps, [{ act: "drink", boil: true }]);
  assert.deepEqual(I.parse("drink").steps, [{ act: "drink" }]);
  assert.deepEqual(I.parse("chop wood then boil water").steps, [{ act: "chop" }, { act: "drink", boil: true }]);
});
