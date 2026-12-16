import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Sfx = require("../view/sfx.js");

test("sfx: log lines map to cues", () => {
  assert.equal(Sfx.kindFor("dice ok", "STR check: success"), "good");
  assert.equal(Sfx.kindFor("dice no", "STR check: failure"), "bad");
  assert.equal(Sfx.kindFor("dice ok", "⬆ Level 2! +1 stat point"), "level");
  assert.equal(Sfx.kindFor("dice no", "⚔ Wolf (easy) attacks! 8 HP"), "hit");
  assert.equal(Sfx.kindFor("err", "You have fallen."), "bad");
  assert.equal(Sfx.kindFor("n", "The road is quiet."), null);
  assert.equal(Sfx.kindFor(undefined, undefined), null);
});

test("sfx: every cue is well formed and play is safe without audio", () => {
  for (const [k, notes] of Object.entries(Sfx.CUES)) {
    assert.ok(notes.length > 0, k);
    for (const [f, at, len, wave, g] of notes) {
      assert.ok(f > 20 && f < 5000 && at >= 0 && len > 0 && g > 0 && g <= 0.3, k);
      assert.ok(["sine", "square", "sawtooth", "triangle"].includes(wave), k);
    }
  }
  assert.equal(Sfx.play("good"), false); // no window in Node
  Sfx.setEnabled(false); assert.equal(Sfx.enabled(), false); Sfx.setEnabled(true);
  assert.equal(Sfx.play("nope"), false);
});
