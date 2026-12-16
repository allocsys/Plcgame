import { test } from "node:test";
import assert from "node:assert/strict";
import S from "../../../engine/index.js";
import { buildNeeds, pullMaterials } from "../../../engine/planning/party.js";

// Forest north, grass camp, water south. Start (2,2) on grass by the trees.
const world = { rows: ["FFFFFFFFFFFF", "FFFFFFFFFFFF", "GGGGGGGGGGGG", "GGGGGGGGGGGG", "WWWWWWWWWWWW"],
  start: [2, 2], seed: 1 };
const party = () => S.newGame(world, { name: "Hero", bg: "castaway" },
  [{ name: "Mara", bg: "fisher" }, { name: "Ivo", bg: "hunter" }]);

test("pool: a builder takes the shortfall from the other companions, never from the hero", () => {
  const g = party(), [hero, mara, ivo] = g.actors;
  hero.inv.wood = 9; ivo.inv.wood = 4; mara.inv.wood = 1;
  const r = pullMaterials(g, mara, "shelter", null);
  assert.equal(r.ok, true);
  assert.equal(mara.inv.wood, 4, "Mara holds the 4 wood a shelter costs");
  assert.equal(ivo.inv.wood, 1, "Ivo gave the 3 she lacked");
  assert.equal(hero.inv.wood, 9, "the hero's pack is untouched");
  assert.deepEqual(r.taken.map(t => [t.from, t.item, t.n]), [[ivo, "wood", 3]]);
});

test("pool: nothing moves when the companions cannot pay between them", () => {
  const g = party(), [hero, mara, ivo] = g.actors;
  hero.inv.wood = 20; ivo.inv.wood = 2; mara.inv.wood = 1;
  const r = pullMaterials(g, mara, "shelter", null);
  assert.equal(r.ok, false);
  assert.deepEqual(r.taken, []);
  assert.equal(mara.inv.wood, 1); assert.equal(ivo.inv.wood, 2);
});

test("pool: an act with no material cost, or an unknown one, takes nothing", () => {
  const g = party(), mara = g.actors[1];
  assert.equal(buildNeeds(g, "chop", null), null);
  assert.deepEqual(pullMaterials(g, mara, "chop", null), { ok: true, taken: [] });
});

test("pool: a companion plans a shelter from wood another companion carries", () => {
  const g = party(), [, mara, ivo] = g.actors;
  mara.stance = "work"; ivo.stance = "work";
  ivo.inv.wood = 4; // Mara has none herself
  const jobs = S.candidatesFor(g, mara, world);
  assert.ok(jobs.some(j => j.act === "shelter"), "shelter is a candidate: " + jobs.map(j => j.act).join(","));
});
