import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url), S = require("../engine/survival.js"), P = require("../engine/planner.js");
const world = S.genWorld(7), OK = () => 0.3;
const man = (bg, o = {}) => Object.assign(S.newGame(world, { bg }), { hunger: 90, thirst: 90, energy: 90, time: 3 }, o);
const acts = g => S.runPlan(g, world, S.sanitizePlan({ steps: [{ act: "fish" }] }, world), OK).events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act);

test("a fisher carves a spear before fishing; someone who has not learned it does not", () => {
  const a = acts(man("fisher"));
  assert.ok(a.indexOf("spear") >= 0 && a.indexOf("spear") < a.indexOf("fish"), a.join());
  assert.ok(!acts(man("office")).includes("spear"));
});

test("one spear's wood is counted for any number of hunts", () => {
  const q = { acts: S.ACTS, WOOD: S.WOOD, wantsSpear: () => true, fit: () => true, travels: () => true, hasNear: () => true };
  const out = P.shortfalls({ inv: { wood: 0, leaves: 0, hides: 0 } }, [{ act: "fish" }, { act: "hunt" }, { act: "fish" }], q);
  assert.deepEqual(out.map(x => [x.item, x.total]), [["wood", S.WOOD.spear]]);
});
