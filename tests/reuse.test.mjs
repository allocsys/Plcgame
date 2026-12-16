import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

// What you already own is used, not built again: a shelter, a bed or a fire within reach is walked back to.
const require = createRequire(import.meta.url), S = require("../engine/survival.js"), I = require("../engine/intent.js");
// Water on the left, open grass, a forest strip at the bottom. Start at 6,2.
const world = { start: [6, 2], seed: 1, rows: ["WWGGGGGGGGGGGGGGGGGGGGGGGGGG", "WWGGGGGGGGGGGGGGGGGGGGGGGGGG", "WWGGGGGGGGGGGGGGGGGGGGGGGGGG", "WWGGGGGGGGGGGGGGGGGGGGGGGGGG", "WWGGGGGGGGGGGGGGGGGGGGGGGGGG", "FFFFFFFFFFFFGGGGGGGGGGGGGGGG"] };
const OK = () => 0.3;
const man = (bg, o = {}) => Object.assign(S.newGame(world, { bg }), o);
const inv = (o = {}) => ({ ...S.newGame(world).inv, ...o });
const run = (g, steps, rng = OK) => S.runPlan(g, world, S.sanitizePlan({ steps }, world), rng);
const acts = r => r.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act + (e.ok ? "" : "!"));
const dayOf = kind => { for (let d = 2; d < 500; d++) if (S.weatherOfDay(world.seed, d) === kind) return d; };
const storm = () => (dayOf("storm") - 1) * S.DAY_LEN + 4;

test("sleeping: the shelter a few tiles away is used, no second one is built", () => {
  for (const bg of ["survivalist", "office"]) {
    const g = man(bg, { inv: inv({ wood: 8 }), shelters: ["9,2"] }), r = run(g, [{ act: "sleep" }]);
    assert.deepEqual(acts(r), ["sleep"], bg);
    assert.deepEqual(g.shelters, ["9,2"], bg + ": still one shelter");
    assert.equal(g.x + "," + g.y, "9,2"); assert.match(r.events.at(-1).msg, /under your shelter/);
  }
});
test("sleeping with a shelter out of reach builds a new one where you are", () => {
  const g = man("survivalist", { inv: inv({ wood: 8 }), shelters: ["27,0"] }), r = run(g, [{ act: "sleep" }]);
  assert.deepEqual(acts(r), ["shelter", "sleep"]); assert.equal(g.shelters.length, 2);
});
test("sleeping on a cold night: walk back to the shelter, then light the fire there", () => {
  const g = man("survivalist", { inv: inv({ wood: 6 }), shelters: ["9,2"], time: 17 }), r = run(g, [{ act: "sleep" }]);
  assert.deepEqual(acts(r), ["fire", "sleep"]); assert.equal(g.shelters.length, 1);
  assert.ok(g.fires.some(f => f.x === 9 && f.y === 2));
});
test("sleeping: a bed close by is used instead of making another", () => {
  const g = man("survivalist", { inv: inv({ leaves: 8 }), beds: ["8,2"] }), r = run(g, [{ act: "sleep" }]);
  assert.deepEqual(acts(r), ["sleep"]); assert.deepEqual(g.beds, ["8,2"]); assert.equal(g.x + "," + g.y, "8,2");
  assert.match(r.events.at(-1).msg, /bed of leaves/);
});
test("sleeping on your own bed does not send you off for wood", () => {
  const g = man("survivalist", { beds: ["6,2"] }), r = run(g, [{ act: "sleep" }]);
  assert.deepEqual(acts(r), ["sleep"]); assert.equal(g.shelters.length, 0);
});
test("with no cover about, nothing changes: the learned build one, the rest sleep rough", () => {
  assert.deepEqual(acts(run(man("survivalist", { inv: inv({ wood: 4 }) }), [{ act: "sleep" }])), ["shelter", "sleep"]);
  assert.deepEqual(acts(run(man("office", { inv: inv({ wood: 4 }) }), [{ act: "sleep" }])), ["sleep"]);
});

test("waiting out a storm: the shelter you have is used", () => {
  for (const bg of ["survivalist", "office"]) {
    const g = man(bg, { inv: inv({ wood: 4 }), shelters: ["9,2"], time: storm() }), r = run(g, [{ act: "wait" }]);
    assert.deepEqual(acts(r), ["wait"], bg); assert.deepEqual(g.shelters, ["9,2"]); assert.equal(g.x + "," + g.y, "9,2");
  }
});
test("cooking in a storm: back to the shelter, a fire there, no new shelter", () => {
  const g = man("hunter", { inv: inv({ wood: 4, fish: 2 }), shelters: ["9,2"], time: storm() }), r = run(g, [{ act: "cook" }]);
  assert.deepEqual(acts(r), ["fire", "cook"]); assert.deepEqual(g.shelters, ["9,2"]);
});
test("an order to boil in a storm: the shelter you have, then a fire there; no shelter built, no walk out into the rain", () => {
  const g = man("office", { inv: inv({ wood: 4 }), shelters: ["9,2"], time: storm() }), r = run(g, [{ act: "drink", boil: true }]);
  assert.deepEqual(acts(r), ["fire", "drink"]); assert.deepEqual(g.shelters, ["9,2"]); assert.equal(g.x + "," + g.y, "9,2");
  assert.match(r.events.at(-1).msg, /boiled/);
});
test("a boil order in a storm with no shelter builds exactly one, and boils beside it", () => {
  const g = man("office", { inv: inv({ wood: 8 }), time: storm() }), r = run(g, [{ act: "drink", boil: true }]);
  assert.deepEqual(acts(r), ["shelter", "fire", "drink"]); assert.equal(g.shelters.length, 1);
});
test("boiling water: a fire already burning at the shore is used, not rebuilt", () => {
  const g = man("survivalist", { inv: inv({ wood: 4 }), x: 4, y: 2, fires: [{ x: 2, y: 3, until: 99 }] });
  const r = run(g, [{ act: "drink", boil: true }]);
  assert.deepEqual(acts(r), ["drink"]); assert.equal(g.fires.length, 1); assert.match(r.events.at(-1).msg, /boiled/);
});

test("suggestions: a shelter close by is offered instead of building a new one", () => {
  const night = { ...man("office", { inv: inv({ wood: 8 }), shelters: ["9,2"] }), time: 17 };
  const got = I.suggest(night, world);
  assert.ok(got.includes("go to my shelter"), got.join()); assert.ok(!got.includes("build a shelter"), got.join());
  assert.deepEqual(I.parse("go to my shelter").steps, [{ act: "goto", to: "shelter" }]);
  const far = { ...man("office", { inv: inv({ wood: 8 }), shelters: ["27,0"] }), time: 17 };
  assert.ok(I.suggest(far, world).includes("build a shelter"), "too far to walk back");
});
