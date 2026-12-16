import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url), Sv = require("../engine/survival.js"), Turn = require("../engine/turn.js");
const world = Sv.genWorld(7), game = o => Object.assign(Sv.newGame(world), o);
const line = (ctx, o) => Turn.thinkingLine(ctx, game(o), world);

test("the first call and free text have their own lines", () => {
  assert.equal(line({ kind: "open" }), "Coming to on the shore");
  assert.equal(line({ kind: "plan" }), "Thinking it through");
});

test("key moments say what is happening, most serious first", () => {
  assert.equal(line({ kind: "story", list: ["first time on forest"] }), "Pushing into a new stretch of jungle");
  assert.equal(line({ kind: "story", list: ["first time on water"] }), "Looking out over new water");
  assert.equal(line({ kind: "story", list: ["first time on grass"] }), "Checking out the new view");
  assert.equal(line({ kind: "story", list: ["first time on forest", "night falls"] }), "Night is closing in");
  assert.equal(line({ kind: "story", list: ["night falls", "a new injury"] }), "Checking the wound");
  assert.equal(line({ kind: "story", list: ["a new injury", "death"] }), "The island falls quiet");
});

test("with no moment, the line follows how he is doing, and never comes back empty", () => {
  assert.equal(line({ kind: "story", list: [] }, { warmth: 20 }), "The cold is creeping in");
  assert.equal(line({ kind: "story", list: [] }, { thirst: 20 }), "Your throat is dry");
  assert.equal(line({ kind: "story", list: [] }, { hunger: 20 }), "Your stomach is growling");
  assert.equal(line({ kind: "story", list: [] }, { energy: 20 }), "Your eyes are heavy");
  for (let t = 0; t < 6; t++) assert.ok(line({ kind: "story", list: [] }, { time: t }).length > 5);
  assert.ok(line({}, {}).length > 5, "an unknown kind still gets a line");
});

test("every terrain the moments can name has a line", () => {
  for (const code of Object.keys(Sv.TERRAIN)) {
    const l = line({ kind: "story", list: ["first time on " + Sv.TERRAIN[code].name] });
    assert.ok(l && !/undefined/.test(l), code);
  }
});
