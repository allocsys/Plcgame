import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url), S = require("../survival.js");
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
