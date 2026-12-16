import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import Intent from "../../../engine/planning/intent.js";

// Grass island with a forest strip; camp structures are placed by hand.
const world = { rows: ["FFFFFFFFFFFFFFFFFFFF", "GGGGGGGGGGGGGGGGGGGG", "GGGGGGGGGGGGGGGGGGGG",
  "GGGGGGGGGGGGGGGGGGGG", "WWWWWWWWWWWWWWWWWWWW"], start: [2, 2], seed: 1 };
const man = (char = {}, o = {}) => Object.assign(S.newGame(world, { name: "Hero", bg: "castaway", ...char }), o);
const run = (g, steps, rng = S.seeded(5)) => S.runPlan(g, world, S.sanitizePlan({ steps }, world), rng);
const msgs = r => r.events.flatMap(e => [e.msg, ...e.notes]).join("\n");

test("camp sense: no duplicate fire near camp at any intelligence (the observed bug)", () => {
  for (const int of [1, 3, 5]) {
    const g = man({ int }, { x: 5, y: 2, fires: [{ x: 2, y: 2, until: 40 }] });
    g.inv.wood = 6;
    const r = run(g, [{ act: "fire" }]);
    assert.equal(g.fires.length, 1, "int " + int + ": still one fire");
    assert.match(msgs(r), /No sense in two fires/, "the lesson is named in the log");
    assert.ok(Math.abs(g.x - 2) + Math.abs(g.y - 2) <= 1, "he walked to the camp fire instead");
    assert.ok(g.actors[0].campSense > 0, "the mistake taught camp sense");
  }
  // A fire too far to serve the need does not block a new one.
  const far = man({}, { x: 15, y: 2, fires: [{ x: 2, y: 2, until: 40 }] });
  far.inv.wood = 6;
  run(far, [{ act: "fire" }], () => 0.1);
  assert.equal(far.fires.length, 2, "13 tiles away is another camp");
  // A low camp fire is stoked, not doubled.
  const low = man({}, { x: 4, y: 2, fires: [{ x: 2, y: 2, until: 5 }] });
  low.inv.wood = 6;
  const r = run(low, [{ act: "fire" }]);
  assert.equal(low.fires.length, 1);
  assert.ok(low.fires[0].until > 5, "stoked instead: " + msgs(r));
  // Suggestions agree: never "light a fire" beside a burning camp fire.
  const cold = man({}, { x: 5, y: 2, fires: [{ x: 2, y: 2, until: 40 }], warmth: 10 });
  cold.inv.wood = 6;
  const got = Intent.suggest(cold, world);
  assert.ok(!got.includes("light a fire"), got.join(", "));
  assert.ok(got.includes("go to my fire") || got.includes("stoke the fire"), got.join(", "));
});

test("camp sense: no duplicate shelter/rack/bench/storage/firepit within camp range", () => {
  const cases = [
    ["shelter", { shelters: ["2,2"] }, g => g.shelters.length],
    ["rack", { racks: [[2, 2]] }, g => g.racks.length],
    ["bench", { benches: [[2, 2]] }, g => g.benches.length],
    ["storage", { stores: [{ x: 2, y: 2, food: {} }] }, g => g.stores.length],
    ["firepit", { firepits: [[2, 2, 3]] }, g => g.firepits.length]
  ];
  for (const [act, placed, count] of cases) {
    const g = man({}, { x: 5, y: 2, ...placed });
    Object.assign(g.inv, { wood: 20, stones: 20, leaves: 10 });
    const r = run(g, [{ act }]);
    assert.equal(count(g), 1, act + ": no duplicate within camp range");
    assert.match(msgs(r), /No sense in two/, act + ": lesson named");
  }
  // A full storage pit earns a second one.
  const full = man({}, { x: 5, y: 2, stores: [{ x: 2, y: 2, food: { cooked: [[12, 0, 0]] } }] });
  Object.assign(full.inv, { wood: 20, stones: 20 });
  run(full, [{ act: "storage" }]);
  assert.equal(full.stores.length, 2, "full pit: building anew is right");
  // Gone or too far: building anew is right.
  const far = man({}, { x: 15, y: 2, benches: [[2, 2]] });
  Object.assign(far.inv, { wood: 20, stones: 20 });
  run(far, [{ act: "bench" }]);
  assert.equal(far.benches.length, 2, "13 tiles away is another camp");
});

test("camp sense: upgrading is preferred over building anew nearby", () => {
  // Shelter -> hut when the materials are in hand.
  const g = man({}, { x: 4, y: 2, shelters: ["2,2"] });
  Object.assign(g.inv, { wood: 20, leaves: 10, hides: 2 });
  const r = run(g, [{ act: "shelter" }]);
  assert.equal(g.shelters.length, 1);
  assert.deepEqual(g.huts, ["2,2"], "upgraded instead of doubled: " + msgs(r));
  // Firepit -> hearth when clay and bricks are in hand.
  const p = man({}, { x: 4, y: 2, firepits: [[2, 2]] });
  Object.assign(p.inv, { stones: 20, clay: 6, bricks: 4 });
  run(p, [{ act: "firepit" }]);
  assert.deepEqual(p.firepits, [[2, 2, 2]], "hearth instead of a second pit");
});

test("camp sense: placement distance shrinks with intelligence and experience", () => {
  const camp = () => man({}, { x: 14, y: 2, shelters: ["2,2"], fires: [{ x: 2, y: 2, until: 99 }] });
  const dull = camp(); dull.actors[0].char = { ...dull.char, int: 1 };
  const sharp = camp(); sharp.actors[0].char = { ...sharp.char, int: 5 };
  sharp.actors[0].xp = { ...sharp.xp, building: 250 }; // level 5
  const dDull = S.campPlacement(dull, world, dull.actors[0], "bench").d;
  const dSharp = S.campPlacement(sharp, world, sharp.actors[0], "bench").d;
  assert.ok(dSharp < dDull, `sharp sites tighter (${dSharp}) than dull (${dDull})`);
  assert.ok(dSharp <= 2, "a sharp seasoned actor lays out a tight camp");
  assert.ok(S.campReach(sharp.actors[0]) < S.campReach(dull.actors[0]));
  // Learning shrinks it too, at the actor's own rate.
  const before = S.campPlacement(dull, world, dull.actors[0], "bench").d;
  S.learnCamp(dull.actors[0], "duplicate"); S.learnCamp(dull.actors[0], "siting");
  const after = S.campPlacement(dull, world, dull.actors[0], "bench").d;
  assert.ok(after < before, `lessons tighten placement (${before} -> ${after})`);
});

test("camp sense: a low-intelligence actor who made the mistake does not repeat it", () => {
  const g = man({ int: 1 }, { x: 5, y: 2, benches: [[2, 2]] });
  Object.assign(g.inv, { wood: 20, stones: 20 });
  run(g, [{ act: "bench" }]);
  assert.equal(g.benches.length, 1, "first duplicate attempt is redirected");
  const sense1 = g.actors[0].campSense;
  assert.ok(sense1 >= 15, "one wasted duplicate teaches anyone: " + sense1);
  g.x = 6; g.y = 3;
  const r = run(g, [{ act: "bench" }]);
  assert.equal(g.benches.length, 1, "and it is not repeated");
  assert.match(msgs(r), /No sense in two/);
  // Badly sited building teaches siting; the next placement is tighter.
  const far = man({ int: 1 }, { x: 12, y: 2, shelters: ["2,2"], fires: [{ x: 2, y: 2, until: 99 }] });
  Object.assign(far.inv, { wood: 20, stones: 20 });
  run(far, [{ act: "bench" }]);
  assert.equal(far.benches.length, 1);
  assert.ok(far.actors[0].campSense > 0, "siting lesson recorded");
  const d = Math.abs(far.benches[0][0] - 2) + Math.abs(far.benches[0][1] - 2);
  assert.ok(d <= S.campReach(far.actors[0]) + 2, "sited within reach of camp: " + d);
});

test("camp sense: a smart companion counter-proposes a badly sited order", () => {
  const g = S.newGame(world, { name: "Hero" }, [{ name: "Mara", bg: "survivalist", int: 5 }]);
  g.fires = [{ x: 2, y: 2, until: 40 }];
  g.actors[1].x = 5; g.actors[1].y = 2; g.actors[1].inv.wood = 4;
  const answer = S.persuade(g, g.actors[1], S.makeProposal("do", { act: "fire" }), () => 0);
  assert.equal(answer.outcome, "counter", "she spots the wasted second fire");
  assert.ok(answer.reasons.some(r => /camp already has one/.test(r)), answer.reasons.join("; "));
  assert.equal(g.actors[1].order, null, "the bad order was not taken up");
  // A dull companion accepts — and the planner still never doubles the fire.
  const dull = S.newGame(world, { name: "Hero" }, [{ name: "Ivo", bg: "office", int: 1 }]);
  dull.fires = [{ x: 2, y: 2, until: 40 }];
  dull.actors[1].x = 5; dull.actors[1].y = 2; dull.actors[1].inv.wood = 4;
  const dullAnswer = S.persuade(dull, dull.actors[1], S.makeProposal("do", { act: "fire" }), () => 0);
  assert.equal(dullAnswer.outcome, "accept");
  run(dull, [{ act: "wait" }, { act: "wait" }, { act: "wait" }, { act: "wait" }]);
  assert.equal(dull.fires.length, 1, "ordered or not, no second fire near camp");
});
