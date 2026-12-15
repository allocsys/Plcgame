import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const I = require("../intent.js"), Sv = require("../survival.js");
const short = p => p && p.steps.map(s => s.to ? "goto:" + s.to : s.act).join(" ");

test("plain commands become plans", () => {
  const table = {
    "fish": "fish", "Let's fish!": "fish", "go fishing": "fish", "drink water": "drink", "eat": "eat", "cook the fish": "cook",
    "chop wood": "chop", "get some firewood": "chop", "gather berries": "forage", "forage": "forage", "hunt": "hunt",
    "light a fire": "fire", "make a campfire": "fire", "build a shelter": "shelter", "go to sleep": "sleep", "rest": "sleep",
    "wait": "wait", "treat my wound": "treat", "use herbs": "treat", "signal for rescue": "signal", "light a signal fire": "signal",
    "go to the lake": "goto:water", "head to the woods": "goto:forest", "walk to the rocks": "goto:rocks", "go back to camp": "goto:shelter"
  };
  for (const [text, want] of Object.entries(table)) assert.equal(short(I.parse(text)), want, text);
});

test("compound commands split on and, then and commas", () => {
  assert.equal(short(I.parse("chop wood, then light a fire and cook")), "chop fire cook");
  assert.equal(short(I.parse("go to the forest and then chop")), "goto:forest chop");
});

test("anything unclear goes to the AI", () => {
  for (const t of ["", "can I fish?", "where am I", "talk to Mara", "don't fish", "fish and chips", "find shelter before dark",
    "gather berries and herbs", "[OPENING] I wake up on the shore.", "sing a song", Array(Sv.MAX_STEPS + 1).fill("wait").join(", ")])
    assert.equal(I.parse(t), null, t);
});

test("plans survive the engine's sanitizer unchanged", () => {
  const world = Sv.genWorld(3), p = I.parse("go to the lake and fish");
  assert.deepEqual(Sv.sanitizePlan(p, world), p);
});

const state = o => { const w = Sv.genWorld(3); return [{ ...Sv.newGame(w), ...o }, w]; };

test("suggest: critical needs come first, worst first", () => {
  assert.equal(I.suggest(...state({ thirst: 5 }))[0], "drink");
  assert.equal(I.suggest(...state({ hunger: 5 }))[0], "forage");
  assert.equal(I.suggest(...state({ hunger: 5, inv: { ...Sv.newGame(Sv.genWorld(3)).inv, berries: 2 } }))[0], "eat");
  assert.equal(I.suggest(...state({ energy: 5 }))[0], "sleep");
  assert.equal(I.suggest(...state({ warmth: 5 }))[0], "chop wood");
  assert.deepEqual(I.suggest(...state({ thirst: 10, energy: 2 })).slice(0, 2), ["sleep", "drink"]);
});

test("suggest: injury with herbs, night, raw food", () => {
  const inv = o => ({ ...Sv.newGame(Sv.genWorld(3)).inv, ...o });
  assert.equal(I.suggest(...state({ injury: 2, inv: inv({ herbs: 1 }) }))[0], "treat myself");
  assert.equal(I.suggest(...state({ time: Sv.NIGHT_FROM, inv: inv({ wood: 2 }) }))[0], "light a fire");
  assert.equal(I.suggest(...state({ inv: inv({ fish: 1, wood: 2 }) }))[0], "light a fire");
});

test("suggest: at most 3, each one a plain command, none when over", () => {
  const got = I.suggest(...state({}));
  assert.equal(got.length, 3);
  for (const c of got) assert.ok(I.parse(c), c);
  assert.deepEqual(I.suggest(...state({ over: true })), []);
});

test("choices: AI ones only when they add something", () => {
  const local = ["drink", "forage", "fish"];
  assert.deepEqual(I.choices(local, ["chop wood"]), local);
  assert.deepEqual(I.choices(local, ["follow the smoke"]), ["drink", "forage", "follow the smoke"]);
});

test("suggestions put a shelter first when the weather turns, and never suggest a fire a storm would snuff out", () => {
  const world = { start: [2, 2], seed: 1, rows: ["WWGFFF", "WSGFFF", "GGGGGG", "GGGGGG", "GGGGGR"] };
  const day = kind => { for (let d = 2; d < 500; d++) if (Sv.weatherOfDay(1, d) === kind) return d; };
  const at = (kind, o = {}) => ({ ...Sv.newGame(world), time: (day(kind) - 1) * Sv.DAY_LEN + 4, ...o, inv: { ...Sv.newGame(world).inv, ...(o.inv || {}) } });
  // Plenty of wood in a storm: shelter, not a fire.
  const stormy = I.suggest(at("storm", { inv: { wood: 8 } }), world);
  assert.ok(stormy.includes("build a shelter"), stormy.join());
  assert.ok(!stormy.includes("light a fire"), stormy.join());
  // Cold and wet with the wood for it: the shelter is still offered.
  assert.ok(I.suggest(at("rain", { inv: { wood: 8 } }), world).includes("build a shelter"));
  assert.ok(I.suggest(at("cold", { inv: { wood: 8 } }), world).includes("build a shelter"));
  // Too little wood: go and get some.
  assert.ok(I.suggest(at("storm"), world).includes("chop wood"));
  // Under a shelter, or in clear weather, no weather advice.
  const shelter = at("storm", { inv: { wood: 8 }, shelters: ["2,2"] });
  assert.ok(!I.suggest(shelter, world).includes("build a shelter"));
  assert.ok(I.suggest(at("storm", { warmth: 10, inv: { wood: 8 }, shelters: ["2,2"] }), world).includes("light a fire"), "in a shelter a fire can be lit in a storm");
});
