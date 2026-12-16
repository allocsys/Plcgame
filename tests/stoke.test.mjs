import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

// Stoking: wood on a fire next to you, by order or by the engine itself when the fire runs low (no AI call either way).
const require = createRequire(import.meta.url), S = require("../engine/survival.js"), I = require("../engine/intent.js"), T = require("../engine/turn.js");
const world = S.genWorld(3), OK = () => 0.3;
const man = (o = {}) => { const g = S.newGame(world); Object.assign(g, o); g.inv = { ...g.inv, ...(o.inv || {}) }; return g; };
const fireAt = (g, left) => { g.fires = [{ x: g.x, y: g.y, until: g.time + left }]; return g; };
const run = (g, steps) => S.runPlan(g, world, S.sanitizePlan({ steps }, world), OK);

test("a fire that runs low next to you is stoked by the engine, for one wood", () => {
  const g = fireAt(man({ inv: { wood: 3 }, time: 4 }), 8), notes = [];
  for (let i = 0; i < 4; i++) notes.push(...S.tick(g, "work", OK));
  assert.equal(g.inv.wood, 2); assert.ok(notes.some(n => /burning low/.test(n)), notes.join());
  assert.ok(g.fires[0].until - g.time > S.FIRE_LOW, "topped up");
  assert.ok(g.fires[0].until - g.time <= S.FIRE_TICKS, "never above the cap");
});
test("no wood, no stoking: the fire burns out as before; a healthy fire takes nothing", () => {
  const dry = fireAt(man({ time: 4 }), 3); S.advance(dry, 4, "work", OK); assert.equal(dry.fires.length, 0);
  const fine = fireAt(man({ inv: { wood: 3 }, time: 4 }), 15); S.advance(fine, 3, "work", OK); assert.equal(fine.inv.wood, 3);
});
test("a sleeper does not stoke; a fire away from you is left alone", () => {
  const g = fireAt(man({ inv: { wood: 3 }, time: 4 }), 4); S.advance(g, 3, "sleep", OK); assert.equal(g.inv.wood, 3);
  const far = man({ inv: { wood: 3 }, time: 4 }); far.fires = [{ x: far.x + 5, y: far.y, until: far.time + 3 }]; S.advance(far, 2, "work", OK); assert.equal(far.inv.wood, 3);
});
test("the stoke order: one wood, ten ticks more, capped; refused with no fire, no wood or a fire burning well", () => {
  const g = fireAt(man({ inv: { wood: 2 } }), 7), r = run(g, [{ act: "stoke" }]);
  assert.equal(r.events.at(-1).act, "stoke"); assert.ok(r.events.at(-1).ok); assert.equal(g.inv.wood, 1);
  assert.equal(g.fires[0].until - g.time, 16, "7 left + 10 = 17, minus the tick it took");
  assert.match(S.doAct(g, world, "stoke", OK).msg, /burning well/);
  assert.match(S.doAct(man({ inv: { wood: 2 } }), world, "stoke", OK).msg, /no fire/);
  assert.match(S.doAct(fireAt(man(), 5), world, "stoke", OK).msg, /need 1 wood/);
});
test("stoke walks to a fire and gathers wood first when needed", () => {
  const g = man(); g.fires = [{ x: g.x, y: g.y, until: g.time + 4 }];
  const r = run(g, [{ act: "stoke" }]);
  assert.ok(r.events.some(e => e.act === "chop")); assert.ok(r.events.some(e => e.act === "stoke" && e.ok));
});
test("plain words reach it without an AI call, and it is in the menu, the work labels and the narration", () => {
  for (const t of ["stoke the fire", "feed the fire", "add wood to the fire", "put more logs on the campfire", "keep the fire going", "tend the fire", "stoke fire", "stoek the fire"]) assert.deepEqual(I.parse(t)?.steps, [{ act: "stoke" }], t);
  assert.deepEqual(I.parse("light a fire").steps, [{ act: "fire" }]);
  assert.ok(S.menuText().includes("stoke - "));
  assert.equal(T.timeline([{ act: "stoke", t: 1, v: {}, ok: true }], [[0, 0]], { t: 0, v: {} })[0].label, "Stoking the fire");
  const m = T.itemMenu("wood", fireAt(man({ inv: { wood: 3 } }), 5), world);
  assert.equal(m.actions.find(a => a.cmd === "stoke").why, "");
});

test("before sleeping on a cold night, a fire that will not last is fed", () => {
  const g = fireAt(man({ bg: undefined, inv: { wood: 4 }, time: 17, shelters: [], char: S.newGame(world, { bg: "survivalist" }).char }), 5); g.shelters = [g.x + "," + g.y];
  const r = run(g, [{ act: "sleep" }]);
  assert.deepEqual(r.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act), ["stoke", "sleep"]);
  assert.ok(g.fires.length === 1 && g.fires[0].until > 17 + 1 + S.ACTS.sleep.ticks - 1, "burns through the sleep");
});
