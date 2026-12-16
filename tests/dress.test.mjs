import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url), S = require("../engine/survival.js");
const world = S.genWorld(7), OK = () => 0.3;
const man = (o = {}) => Object.assign(S.newGame(world, { bg: "office" }), { hunger: 90, thirst: 90, energy: 90 }, o);
const inv = (o = {}) => ({ ...S.newGame(world).inv, ...o });
const run = g => S.runPlan(g, world, S.sanitizePlan({ steps: [{ act: "chop" }] }, world), OK);
const acts = r => r.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act);

test("chilled: a better garment in the pack goes on before the work", () => {
  const g = man({ warmth: 35, gear: ["jacket"] });
  assert.equal(acts(run(g))[0], "wear");
  assert.equal(g.worn.body, "jacket");
});

test("a worse garment in the pack stays there", () => {
  const g = man({ warmth: 35, worn: { body: "jacket", head: null }, gear: ["shirt"] });
  assert.ok(!acts(run(g)).includes("wear"));
});

test("chilled with leaves in the pack: a cloak is made, once a day", () => {
  const g = man({ warmth: 35, inv: inv({ leaves: 6 }) });
  assert.ok(acts(run(g)).includes("make"));
  assert.equal(g.worn.body, "leafcloak");
  assert.equal(g.dressTry, 1);
});

test("chilled with no leaves: they are gathered first", () => {
  const g = man({ warmth: 35 }), a = acts(run(g));
  assert.ok(a.indexOf("forage") >= 0 && a.indexOf("forage") < a.indexOf("make"), a.join());
});

test("warm and clear at midday: nothing changes", () => {
  const g = man({ time: 5, gear: ["jacket"], inv: inv({ leaves: 6 }) }), a = acts(run(g));
  assert.ok(!a.includes("wear") && !a.includes("make"), a.join());
});

test("dressTry is cleaned on load", () => assert.equal(S.cleanState({ dressTry: "x" }, world).dressTry, 0));

test("overheating at midday: the heavy coat comes off, or is swapped for a light one", () => {
  const hot = o => man({ time: 5, warmth: 90, worn: { body: "hidecoat", head: null }, ...o });
  const a = hot(); run(a); assert.equal(a.worn.body, null); assert.ok(a.gear.includes("hidecoat"));
  const b = hot({ gear: ["shirt"] }); run(b); assert.equal(b.worn.body, "shirt");
  const c = hot({ worn: { body: "jacket", head: "hidecap" } }); run(c); assert.equal(c.worn.head, null); assert.equal(c.worn.body, "jacket");
});

test("soaked: he dries in the shelter he has before working", () => {
  const g = man({ time: 5, wet: 80 }); g.shelters = [g.x + "," + g.y];
  const a = acts(run(g));
  assert.ok(a.indexOf("wait") === 0 && a.includes("chop"), a.join());
});

test("soaked in clear weather with wood: a fire first", () => {
  const g = man({ time: 5, wet: 80, inv: inv({ wood: 6 }) }), a = acts(run(g));
  assert.ok(a.indexOf("fire") >= 0 && a.indexOf("fire") < a.indexOf("chop"), a.join());
});
