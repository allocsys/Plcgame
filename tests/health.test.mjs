import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url), S = require("../engine/survival.js");
const world = S.genWorld(7), OK = () => 0.3;
const man = (bg, o = {}) => Object.assign(S.newGame(world, { bg }), { hunger: 90, thirst: 90, energy: 90, time: 3 }, o);
const inv = (o = {}) => ({ ...S.newGame(world).inv, ...o });
const run = (g, rng = OK) => S.runPlan(g, world, S.sanitizePlan({ steps: [{ act: "chop" }] }, world), rng);
const acts = r => r.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act);

test("herbs in the pack are used before hard work", () => {
  const g = man("office", { injury: 1, inv: inv({ herbs: 1 }) });
  assert.deepEqual(acts(run(g)).slice(0, 2), ["treat", "chop"]);
  assert.equal(g.injury, 0);
});

test("a medic with no herbs looks for them; herbs found are used", () => {
  const g = man("medic", { illness: 1 }), a = acts(run(g, () => 0.1));
  assert.ok(a.indexOf("forage") >= 0 && a.indexOf("treat") > a.indexOf("forage"), a.join());
});

test("a severe wound with no cure stops the job once, not for the rest of the day", () => {
  const g = man("medic", { injury: 2 }), none = () => 0.5; // no herb turns up
  assert.equal(run(g, none).stopped, "needs");
  assert.ok(acts(run(g, none)).includes("chop"));
});

test("a mild wound and no knowledge: he just works on", () => assert.deepEqual(acts(run(man("office", { injury: 1 }))), ["chop"]));
