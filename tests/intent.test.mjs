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
