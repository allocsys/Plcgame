import { test } from "node:test";
import assert from "node:assert/strict";
import Sv from "../../../engine/index.js";
import Pl from "../../../engine/planning/planner.js";
import Ch from "../../../engine/character/character.js";

// Forest on the left, lake on the right, grass between.
const world = { rows: Array(5).fill("FFGGGGGGGGSW"), start: [3, 2], seed: 1 };
const game = over => Object.assign(Sv.newGame(world), over);
const run = (s, steps) => Sv.runPlan(s, world, Sv.sanitizePlan({ steps }, world), () => 0.3);
const msgs = r => r.events.map(e => e.msg);

test("wood for a camp by the water is gathered before walking there", () => {
  const s = game(), r = run(s, [{ act: "goto", to: "water" }, { act: "shelter" }, { act: "fire" }]);
  const lastChop = r.events.map(e => e.act).lastIndexOf("chop"), arrive = msgs(r).indexOf("You make your way to the water's edge.");
  assert.ok(lastChop >= 0 && arrive > lastChop, msgs(r).join("\n"));
  assert.ok(Sv.sheltered(s) && Sv.fireNear(s));
});

test("a chop listed after the walk is done before it, not twice", () => {
  const r = run(game(), [{ act: "goto", to: "water" }, { act: "chop" }, { act: "fire" }]);
  const arrive = msgs(r).indexOf("You make your way to the water's edge.");
  assert.equal(r.events.slice(arrive).filter(e => e.act === "chop").length, 0, msgs(r).join("\n"));
});

test("enough wood in the pack means no detour", () => {
  const s = game(); s.inv.wood = 6;
  assert.equal(run(s, [{ act: "goto", to: "water" }, { act: "shelter" }, { act: "fire" }]).events.filter(e => e.act === "chop").length, 0);
});

test("hunger interrupts wood chopping: eat from the pack, or go and forage", () => {
  for (const berries of [3, 0]) {
    const s = game({ hunger: 30 }); s.inv.berries = berries;
    const r = run(s, [{ act: "chop", want: { item: "wood", n: 6 } }]), acts = r.events.map(e => e.act);
    assert.ok(msgs(r).some(m => m.startsWith("I'm getting hungry")));
    assert.ok(acts.indexOf("eat") >= 0 && acts.indexOf("eat") < acts.indexOf("chop"), msgs(r).join("\n"));
    if (!berries) assert.ok(acts.includes("forage"));
    assert.ok(s.hunger >= 35);
  }
});

test("starving with nothing to be found stops the work", () => {
  const s = game({ hunger: 10 }), r = Sv.runPlan(s, world, Sv.sanitizePlan({ steps: [{ act: "chop" }] }, world), () => 0.99);
  assert.equal(r.stopped, "needs");
  assert.ok(msgs(r).at(-1).startsWith("I'm too hungry"), msgs(r).join("\n"));
});

test("every action in the registry can be run", () => {
  for (const [name, a] of Object.entries(Sv.ACTS)) if (name !== "goto") assert.equal(typeof (a.run || Sv.ACTS[a.runAs]?.run), "function", name);
});

test("a new item is one entry: pack, typing, gathering and the menu pick it up", () => {
  const { execFileSync } = process.getBuiltinModule("node:child_process");
  const code = `import Items from "./engine/items/items.js";
    Items.coconut = { name: "Coconut", icon: "berries", words: ["coconuts"], from: "forage", get: ["Gather coconuts", "look under palms"], eat: { gain: 15, order: 5 } };
    const Sv = (await import("./engine/index.js")).default, I = (await import("./engine/planning/intent.js")).default, T = (await import("./engine/story/turn.js")).default;
    const w = Sv.genWorld(1), g = Sv.newGame(w);
    g.inv.coconut = 2;
    console.log(JSON.stringify([Sv.FOOD.includes("coconut"), I.parse("gather 3 coconuts").steps[0].act, T.itemMenu("coconut", g, w).actions.map(a => a.label)]));`;
  const out = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: new URL("../../..", import.meta.url) }));
  assert.deepEqual(out, [true, "forage", ["Eat", "Stash food in the pit", "Gather coconuts"]]);
});

test("tiredness: rest before work starts to suffer, or stop when there is no time to sleep", () => {
  const s = game({ energy: 18 }), acts = run(s, [{ act: "chop" }]).events.map(e => e.act);
  assert.ok(acts.indexOf("sleep") >= 0 && acts.indexOf("sleep") < acts.indexOf("chop"));
  const t = game({ energy: 40 }), r = run(t, [{ act: "chop", want: { item: "wood", n: 30 } }]);
  assert.ok(r.events.some(e => e.act === "sleep") || r.stopped === "needs");
});

test("hunger interrupts sooner the harder food is to get", () => {
  const first = (hunger, inv, time = 0) => {
    const s = game({ hunger, time }); Object.assign(s.inv, inv);
    return msgs(run(s, [{ act: "chop" }])).some(m => m.startsWith("I'm getting hungry"));
  };
  assert.equal(first(45, { berries: 3 }), false); // ready food: not yet
  assert.equal(first(38, { fish: 1 }), true);     // only raw: a bit sooner
  assert.equal(first(45, {}), true);              // nothing: sooner still
  assert.equal(first(60, {}), false);
  assert.equal(first(60, { wood: 9 }, 13), true); // nothing and night coming
});

test("work that gets food is not interrupted to get food", () => {
  const s = game({ hunger: 45 }), r = run(s, [{ act: "forage" }]);
  assert.ok(!msgs(r).some(m => m.startsWith("I'm getting hungry")), msgs(r).join("\n"));
});

test("who he is decides how early he acts", () => {
    const hunger = Pl.NEEDS.find(n => n.key === "hunger");
  const at = (char, over = {}, level = "find") => Pl.limit(Object.assign(Sv.newGame(world, char), over), hunger, level);
  const base = at({});
  assert.equal(base, 50);
  assert.equal(at({ traits: ["cautious"] }), 60);
  assert.equal(at({ traits: ["reckless"] }), 40);
  assert.ok(at({ bg: "survivalist" }) !== base && at({ bg: "office" }) < base);
  assert.ok(at({ bg: "fisher" }) < base, "skill lets him cut it finer");
  assert.ok(at({}, { time: 24 * 30 }) > base, "seasoned");
  assert.ok(at({}, { lessons: Ch.cleanLessons({ hunger: 1 }) }) > base, "learned the hard way");
  assert.ok(at({ traits: ["reckless"], bg: "fisher" }, {}, "ready") >= 22);
  assert.deepEqual(Ch.clean({ traits: ["cautious", "reckless"] }).traits, []);
});

test("going badly hungry teaches him", () => {
  const s = game({ hunger: 10.5 }), notes = Sv.tick(s, "work", () => 0.9);
  assert.ok(s.lessons.hunger === 1 && notes.some(n => n.startsWith("Lesson learned")), notes.join(" "));
});
