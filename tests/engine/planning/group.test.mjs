import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import Intent from "../../../engine/planning/intent.js";

const world = { rows: ["FFFFFFFFFFFF", "FFFFFFFFFFFF", "GGGGGGGGGGGG", "GGGGGGGGGGGG", "WWWWWWWWWWWW"], start: [2, 2], seed: 1 };
const party = () => S.newGame(world, { name: "Hero", bg: "castaway" }, [{ name: "Mara", bg: "fisher" }, { name: "Ivo", bg: "hunter" }]);

test("together: everyone walks to the same spot and both do the work", () => {
  const g = party(), [, mara, ivo] = g.actors;
  const p = S.makeProposal("do", { act: "chop", together: true });
  S.applyProposal(mara, p, g.time); S.applyProposal(ivo, p, g.time);
  const spots = [mara, ivo].map(a => S.candidatesFor(g, a, world).find(c => c.ordered));
  assert.deepEqual([spots[0].x, spots[0].y], [spots[1].x, spots[1].y]);
  assert.equal(spots[0].claim, null);
  S.runPlan(g, world, S.sanitizePlan({ steps: Array.from({ length: 8 }, () => ({ act: "wait" })) }, world), S.seeded(5));
  assert.ok(mara.inv.wood > 0 && ivo.inv.wood > 0, "both came back with wood");
});

test("together: only gathering work, and it survives a save", () => {
  assert.equal(S.makeProposal("do", { act: "bench", together: true }).together, undefined);
  assert.equal(S.makeProposal("do", { act: "chop", together: true, queue: true }).together, undefined);
  const g = party();
  S.applyProposal(g.actors[1], S.makeProposal("do", { act: "chop", together: true }), g.time);
  assert.equal(S.cleanState(JSON.parse(JSON.stringify(g)), world).actors[1].order.together, true);
});

test("share out: jobs spread across the crew, extras are queued", () => {
  const g = party(), [, mara, ivo] = g.actors;
  const out = S.shareOutJobs(g, ["fish", "hunt", "chop"], () => 0);
  assert.deepEqual(out.map(j => [j.name, j.queued]), [["Mara", false], ["Ivo", false], [out[2].name, true]]);
  assert.equal(mara.order.act, "fish"); assert.equal(ivo.order.act, "hunt");
  assert.equal(mara.queue.length + ivo.queue.length, 1);
});

test("share out: a refusal passes the job on; if all refuse nobody takes it", () => {
  const g = party();
  const rolls = [0.99, 0];
  const out = S.shareOutJobs(g, ["fish"], () => rolls.shift() ?? 0);
  assert.equal(out[0].name, "Ivo");
  const h = party();
  assert.equal(S.shareOutJobs(h, ["fish"], () => 0.99)[0].id, null);
});

test("typed group orders: together by default for gathering, lists are shared out", () => {
  const names = ["Mara", "Ivo"], read = t => Intent.parseProposal(t, names);
  assert.equal(read("everyone chop wood").proposal.together, true);
  assert.equal(read("all of you, gather stones together").proposal.together, true);
  assert.equal(read("everyone rest").proposal.together, undefined);
  assert.deepEqual(read("everyone chop wood, gather stones and fetch water").split, ["chop", "gather", "fill"]);
  assert.equal(read("everyone chop wood and sing"), null);
});
