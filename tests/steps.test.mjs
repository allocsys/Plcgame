import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url), St = require("../engine/steps.js"), Turn = require("../engine/turn.js"), Sv = require("../engine/survival.js");

const ok = (st) => st.every((s, i) => s.b > s.a && (i == 0 ? s.a === 0 : Math.abs(s.a - st[i - 1].b) < 1e-9)) && st.at(-1).b === 1;

test("every action the engine has gets real stages, in order, covering the whole bar", () => {
  const acts = Object.keys(Sv.ACTS).filter(a => a != "goto");
  for (const act of acts) {
    assert.ok(St.ACTS.includes(act), act + " has no stages");
    for (const ticks of [1, 2, 3, 6, 12]) for (const win of [true, false]) {
      const st = St.stagesFor(act, { seed: 5, ticks, ok: win });
      assert.ok(st.length >= St.MIN && st.length <= St.MAX, act + " " + st.length);
      assert.ok(ok(st), act + " segments must tile 0..1");
      assert.ok(st.every(s => s.label && s.label.length <= 30), act + " labels must be short");
    }
  }
});

test("a campfire reads like a campfire: tinder, base, spark; failure ends differently", () => {
  const all = (win) => new Set(Array.from({ length: 60 }, (_, i) => St.stagesFor("fire", { seed: i, ticks: 3, ok: win }).map(s => s.label).join("|")));
  const good = [...all(true)], bad = [...all(false)];
  assert.ok(good.length > 5, "runs should vary");
  assert.ok(good.every(l => /twigs|tinder|bark/i.test(l) && /base|pit|ground/i.test(l) && /spark|fire stick/i.test(l)));
  assert.ok(bad.every(l => /will not catch|dies away/.test(l.split("|").at(-1))));
  assert.ok(good.every(l => !/will not catch|dies away/.test(l)));
});

test("the same seed always gives the same stages, a different one usually differs", () => {
  const a = St.stagesFor("chop", { seed: 9, ticks: 3 }), b = St.stagesFor("chop", { seed: 9, ticks: 3 });
  assert.deepEqual(a, b);
  const seen = new Set(Array.from({ length: 30 }, (_, i) => JSON.stringify(St.stagesFor("chop", { seed: i, ticks: 3 }))));
  assert.ok(seen.size > 10);
});

test("short jobs show fewer stages than long ones, and optional ones drop out first", () => {
  const n = t => St.stagesFor("shelter", { seed: 3, ticks: t }).length;
  assert.ok(n(1) < n(6));
  assert.equal(n(1), St.MIN);
  assert.equal(n(20), St.MAX);
  const short = St.stagesFor("fire", { seed: 1, ticks: 2 }).map(s => s.label).join("|");
  assert.ok(!/kindling|nest|tent/i.test(short), short);
});

test("an action with no table still shows one stage", () => {
  assert.deepEqual(St.stagesFor("mystery", { label: "Working away" }), [{ label: "Working away", a: 0, b: 1 }]);
});

test("stageAt finds the stage for a progress value", () => {
  const st = St.stagesFor("fire", { seed: 2, ticks: 3 });
  assert.equal(St.stageAt(st, 0), 0);
  assert.equal(St.stageAt(st, 1), st.length - 1);
  assert.equal(St.stageAt(st, st[1].a + 1e-6), 1);
  assert.equal(St.stageAt([], 0.5), 0);
});

test("timeline: a work step carries its stages (and a failure its own ending)", () => {
  const ev = ok => [{ act: "fire", ok, msg: "", notes: [], t: 3, at: 0, v: {} }];
  const w = Turn.timeline(ev(true), [[0, 0]], { t: 0, v: {} }, 7)[0], f = Turn.timeline(ev(false), [[0, 0]], { t: 0, v: {} }, 7)[0];
  assert.ok(w.stages.length >= 3 && ok(w.stages));
  assert.ok(/catch|dies/.test(f.stages.at(-1).label) && !/catch|dies/.test(w.stages.at(-1).label));
  assert.deepEqual(Turn.timeline(ev(true), [[0, 0]], { t: 0, v: {} }, 7)[0].stages, w.stages);
});
