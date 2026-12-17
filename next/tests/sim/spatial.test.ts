// Entity index (#254): every query must equal the plain scan it replaces,
// in the same order, and stay right when entities are added or removed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildingNear, buildingsOf } from "../../src/sim/camp.ts";
import { entitiesNear, entitiesOfKind, entitiesOfKinds } from "../../src/sim/spatial.ts";
import { allocateId, createState, makeEntity } from "../../src/sim/state.ts";

const KIND_SETS = [["tree"], ["bush", "tree", "swamp"], ["water", "swamp"], ["campfire"], ["animal"]];

test("kind and near queries equal the plain scans on several islands", () => {
  for (const seed of [1, 7, 42, 99]) {
    const state = createState(seed);
    for (const kinds of KIND_SETS) {
      const plain = state.entities.filter((e) => kinds.includes(e.kind));
      assert.deepEqual(entitiesOfKinds(state, kinds), plain, `${seed} ${kinds.join(",")}`);
      for (const [x, y, range] of [[12, 12, 3], [4, 20, 6], [0, 0, 30], [23.5, 23.5, 0.5]] as const) {
        const want = plain.filter((e) => Math.hypot(e.x - x, e.y - y) <= range);
        assert.deepEqual(entitiesNear(state, kinds, x, y, range), want,
          `${seed} ${kinds.join(",")} @${x},${y} r${range}`);
      }
    }
    assert.equal(entitiesOfKind(state, "no-such-kind").length, 0);
  }
});

test("the index follows entities added and removed", () => {
  const state = createState(7);
  const before = entitiesOfKind(state, "bench").length;
  state.entities.push(makeEntity(allocateId(state), "bench", 5.5, 5.5));
  assert.equal(entitiesOfKind(state, "bench").length, before + 1);
  assert.equal(buildingsOf(state, "bench").length, before + 1);
  assert.ok(buildingNear(state, "bench", 5.5, 5.5));
  assert.equal(entitiesNear(state, ["bench"], 5.5, 5.5, 1).length, 1);
  // Pushed with a hand-picked id and no allocateId: length still changes.
  state.entities.push(makeEntity(9000, "bench", 8.5, 8.5));
  assert.equal(entitiesOfKind(state, "bench").length, before + 2);
  state.entities = state.entities.filter((e) => e.kind !== "bench");
  assert.equal(entitiesOfKind(state, "bench").length, 0);
  assert.equal(buildingNear(state, "bench", 5.5, 5.5), null);
});

test("moving kinds are read live, not from a stale grid", () => {
  const state = createState(7);
  const animal = makeEntity(allocateId(state), "animal", 2.5, 2.5);
  state.entities.push(animal);
  assert.ok(entitiesNear(state, ["animal"], 2.5, 2.5, 1).includes(animal));
  animal.x = 20.5;
  animal.y = 20.5;
  assert.ok(!entitiesNear(state, ["animal"], 2.5, 2.5, 1).includes(animal));
  assert.ok(entitiesNear(state, ["animal"], 20.5, 20.5, 1).includes(animal));
});

test("results keep entity-list order across kinds", () => {
  const state = createState(7);
  const merged = entitiesOfKinds(state, ["tree", "bush"]);
  const ids = merged.map((e) => state.entities.indexOf(e));
  assert.deepEqual(ids, [...ids].sort((a, b) => a - b));
});
