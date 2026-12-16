import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import Intent from "../../../engine/planning/intent.js";

const world = { rows: ["FFFFFFFFFFFF", "FFFFFFFFFFFF", "GGGGGGGGGGGG", "GGGGGGGGGGGG", "WWWWWWWWWWWW"], start: [2, 2], seed: 1 };
const party = () => S.newGame(world, { name: "Hero", bg: "castaway" }, [{ name: "Mara", bg: "fisher" }]);
const run = (g, n) => S.runPlan(g, world, S.sanitizePlan({ steps: Array.from({ length: n }, () => ({ act: "wait" })) }, world), S.seeded(5));
const msgs = r => r.events.flatMap(e => [e.msg, ...e.notes]).join("\n");
const job = (act, queue = true) => S.makeProposal("do", { act, queue });

test("queue: accepted jobs line up in order, capped, without a second roll when full", () => {
  const g = party(), mara = g.actors[1];
  for (const act of ["chop", "fill", "forage", "chop", "fill"]) assert.equal(S.persuade(g, mara, job(act), () => 0).outcome, "accept");
  assert.deepEqual(mara.queue.map(e => e.act), ["chop", "fill", "forage", "chop", "fill"]);
  assert.equal(mara.order, null, "queueing does not set the current order");
  const bond = mara.rel.bond;
  assert.equal(S.persuade(g, mara, job("chop"), () => 0).outcome, "queueFull");
  assert.equal(mara.rel.bond, bond);
});

test("queue: reorder, remove, clear; a stance order drops it, a direct order does not", () => {
  const g = party(), mara = g.actors[1];
  for (const act of ["chop", "fill", "forage"]) S.applyProposal(mara, job(act), g.time);
  assert.equal(S.moveQueued(mara, 2, -1), true);
  assert.equal(S.moveQueued(mara, 0, -1), false);
  assert.deepEqual(mara.queue.map(e => e.act), ["chop", "forage", "fill"]);
  S.dequeue(mara, 1);
  S.applyProposal(mara, job("dig", false), g.time);
  assert.equal(mara.order.act, "dig"); assert.equal(mara.queue.length, 2, "the direct order jumps the line");
  S.applyProposal(mara, S.makeProposal("stance", { stance: "follow" }), g.time);
  assert.deepEqual(mara.queue, []);
});

test("queue: the companion works through it, skipping what cannot be done", () => {
  const g = party(), mara = g.actors[1];
  S.applyProposal(mara, job("chop"), g.time);
  S.applyProposal(mara, job("hut"), g.time); // no shelter to upgrade
  S.applyProposal(mara, job("fill"), g.time);
  const text = msgs(run(g, 24));
  assert.match(text, /Mara: chopping wood — as Hero asked/);
  assert.match(text, /skipping to the next job/);
  assert.match(text, /Mara: fetching water — as Hero asked/);
  assert.ok(text.indexOf("chopping wood — as Hero") < text.indexOf("fetching water — as Hero"), "in order");
  assert.deepEqual(mara.queue, []);
});

test("queue: an urgent need goes first and the queued job follows", () => {
  const g = party(), mara = g.actors[1];
  mara.thirst = 15; mara.water.clean = 0; mara.water.dirty = 0;
  S.applyProposal(mara, job("chop"), g.time);
  const text = msgs(run(g, 20));
  assert.ok(text.indexOf("drinking — thirsty") > -1 && text.indexOf("drinking — thirsty") < text.indexOf("chopping wood — as Hero"), text);
});

test("queue: saves keep it, old saves load empty, junk is cleaned", () => {
  const g = party();
  S.applyProposal(g.actors[1], job("chop"), g.time);
  const trip = () => JSON.parse(JSON.stringify(g));
  assert.deepEqual(S.cleanState(trip(), world).actors[1].queue, [{ kind: "do", act: "chop", to: null }]);
  const old = trip(); for (const a of old.actors) delete a.queue;
  assert.deepEqual(S.cleanState(old, world).actors[1].queue, []);
  const junk = trip(); junk.actors[1].queue = [{ kind: "steal" }, { kind: "share" }, null, ...Array(9).fill({ kind: "rest" })];
  assert.equal(S.cleanState(junk, world).actors[1].queue.length, S.QUEUE_MAX);
});

test("queue: typed 'then …' lines a job up", () => {
  const names = ["Mara"];
  assert.deepEqual(Intent.parseProposal("Mara, then chop wood", names).proposal, { kind: "do", act: "chop", risk: 0.2, queue: true });
  assert.equal(Intent.parseProposal("everyone after that rest", names).proposal.queue, true);
  assert.equal(Intent.parseProposal("Mara, then follow me", names), null);
});
