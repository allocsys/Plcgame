import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url), S = require("../engine/survival.js");
const world = S.genWorld(7), OK = () => 0.3;
const man = (bg, o = {}, char = {}) => Object.assign(S.newGame(world, { bg, ...char }), o);
const inv = (o = {}) => ({ ...S.newGame(world).inv, ...o });
const run = (g, steps, rng = OK) => S.runPlan(g, world, S.sanitizePlan({ steps }, world), rng);
const acts = r => r.events.filter(e => e.act !== "goto" && e.act !== "plan").map(e => e.act + (e.ok ? "" : "!"));
const at = g => g.x + "," + g.y;

test("a bed inside a shelter is the best rest, then the shelter, then the bed alone, then bare ground", () => {
  const g = man("survivalist"), here = at(g);
  const q = o => S.restQuality({ ...g, shelters: [], beds: [], ...o });
  assert.ok(q({ shelters: [here], beds: [here] }) > q({ shelters: [here] }));
  assert.ok(q({ shelters: [here] }) > q({ beds: [here] }) && q({ beds: [here] }) > q({}));
});

test("a bed can be laid inside a shelter, once", () => {
  const g = man("survivalist", { inv: inv({ leaves: 8 }) }); g.shelters = [at(g)];
  const first = S.doAct(g, world, "bed", OK), second = S.doAct(g, world, "bed", OK);
  assert.ok(first.ok && /inside your shelter/.test(first.msg));
  assert.ok(!second.ok && /already have a bed/.test(second.msg));
  assert.ok(S.statusText(g, world).includes("laid in your shelter"));
});

test("sleep: a builder with leaves in the pack lays a bed in the shelter; without leaves a plain shelter; no knowledge, no cover", () => {
  const withLeaves = run(man("survivalist", { inv: inv({ wood: 6, leaves: 4 }) }), [{ act: "sleep" }]);
  assert.deepEqual(acts(withLeaves), ["shelter", "bed", "sleep"]);
  assert.match(withLeaves.events.at(-1).msg, /bed of leaves under your shelter/);
  assert.deepEqual(acts(run(man("survivalist", { inv: inv({ wood: 6 }) }), [{ act: "sleep" }])), ["shelter", "sleep"]);
  assert.deepEqual(acts(run(man("office", { inv: inv({ wood: 6, leaves: 4 }) }), [{ act: "sleep" }])), ["sleep"]);
});

test("sleep with wood short and leaves in the pack: a bed alone, no foraging in the dark", () => {
  const r = run(man("survivalist", { inv: inv({ leaves: 4 }), time: 18 }), [{ act: "sleep" }]);
  assert.ok(acts(r).includes("bed") && !acts(r).includes("forage"));
});

test("the energy need builds the camp too: worn out in the field, he makes cover before sleeping", () => {
  const g = man("survivalist", { inv: inv({ wood: 6, leaves: 4 }), energy: 20 });
  const r = run(g, [{ act: "fish" }]);
  assert.ok(acts(r).indexOf("shelter") >= 0 && acts(r).indexOf("sleep") > acts(r).indexOf("shelter"), acts(r).join());
});

test("dusk camp: a builder puts up shelter, bed and fire by himself before hard work, once a day", () => {
  const g = man("survivalist", { inv: inv({ wood: 12, leaves: 4 }), time: 12, energy: 70, hunger: 70, thirst: 70 });
  const r = run(g, [{ act: "forage" }]), a = acts(r);
  assert.ok(a.indexOf("shelter") >= 0 && a.indexOf("shelter") < a.indexOf("forage"), a.join());
  assert.ok(a.includes("bed") && a.includes("fire"));
  assert.equal(g.campTry, 1);
  const again = acts(run(g, [{ act: "forage" }]));
  assert.ok(!again.includes("shelter"), "only once, and he already has a camp: " + again.join());
});

test("dusk camp: not at midday, not for someone who does not know how", () => {
  const noon = man("survivalist", { inv: inv({ wood: 12, leaves: 4 }), time: 5 });
  assert.ok(!acts(run(noon, [{ act: "forage" }])).includes("shelter"));
  const clerk = man("office", { inv: inv({ wood: 12, leaves: 4 }), time: 12 });
  assert.ok(!acts(run(clerk, [{ act: "forage" }])).includes("shelter"));
});

test("tiredness and hunger do not decide who builds a camp: the same man builds it half-starved, only slower", () => {
  const fit = man("survivalist", { inv: inv({ wood: 12, leaves: 4 }), time: 12, energy: 90, hunger: 90, thirst: 90 });
  const weak = man("survivalist", { inv: inv({ wood: 12, leaves: 4, berries: 3 }), time: 12, energy: 45, hunger: 45, thirst: 70 });
  const a = acts(run(fit, [{ act: "forage" }])), b = acts(run(weak, [{ act: "forage" }]));
  assert.ok(a.includes("shelter") && b.includes("shelter"), b.join());
  assert.ok(weak.time - 12 > 0);
});

test("a campTry in an old save is cleaned", () => {
  assert.equal(S.cleanState({ campTry: "x" }, world).campTry, 0);
  assert.equal(S.cleanState({ campTry: 3 }, world).campTry, 3);
});
