import assert from "node:assert/strict";
import { test } from "node:test";
import { allocateId, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { createIslandState } from "../helpers/island-state.ts";

test("a hammer takes a building down and drops half", () => {
  const state = createIslandState(7);
  state.newPlay = true;
  const hero = state.actors[0]!;
  const bench = makeEntity(allocateId(state), "bench", hero.x, hero.y, "G");
  state.entities.push(bench);
  step(state, [{ kind: "demolish", actor: hero.id, target: bench.id }]);
  assert.ok(state.entities.includes(bench), "not without a hammer");
  hero.tools.hammer = 10;
  step(state, [{ kind: "demolish", actor: hero.id, target: bench.id }]);
  assert.ok(!state.entities.includes(bench));
  assert.equal(state.entities.find((e) => e.item === "wood")?.count, 2);
});

import { riteReason } from "../../src/sim/daimon-wants.ts";
import { addItem } from "../../src/sim/inventory.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";

function builtWell() {
  const state = createIslandState(7);
  state.newPlay = true;
  state.entities = state.entities.filter((e) => !(e.kind === "site" && e.species === "well"));
  const hero = state.actors[0]!;
  hero.tools.hammer = 10;
  const well = makeEntity(allocateId(state), "site", hero.x, hero.y, "G");
  well.species = "well";
  well.seen = true;
  well.built = true;
  state.entities.push(well);
  return { state, hero, well };
}
const dropped = (state: ReturnType<typeof createIslandState>, item: string) =>
  state.entities.filter((e) => e.item === item).reduce((n, e) => n + e.count, 0);

test("a hammer takes a built well down and drops half its stones and wood", () => {
  const { state, hero, well } = builtWell();
  step(state, [{ kind: "demolish", actor: hero.id, target: well.id }]);
  assert.ok(!state.entities.includes(well));
  assert.equal(dropped(state, "stones"), 4);
  assert.equal(dropped(state, "wood"), 2);
});

test("the village well cannot be taken down", () => {
  const { state, hero, well } = builtWell();
  delete well.built;
  step(state, [{ kind: "demolish", actor: hero.id, target: well.id }]);
  assert.ok(state.entities.includes(well));
});

test("a well-house by a built well comes down before the well", () => {
  const { state, hero, well } = builtWell();
  const house = makeEntity(allocateId(state), "wellhouse", hero.x + 1, hero.y, "G");
  state.entities.push(house);
  step(state, [{ kind: "demolish", actor: hero.id, target: well.id }]);
  assert.ok(state.entities.includes(well), "well stands while the well-house does");
  step(state, [{ kind: "demolish", actor: hero.id, target: house.id }]);
  assert.ok(!state.entities.includes(house));
  step(state, [{ kind: "demolish", actor: hero.id, target: well.id }]);
  assert.ok(!state.entities.includes(well));
});

test("the rite at a built well, then the well comes down", () => {
  const { state, hero, well } = builtWell();
  addItem(state, hero, "berries", 3, []);
  step(state, [{ kind: "rite", actor: hero.id }]);
  assert.match(riteReason(state, hero) ?? "", /week/, "rite held at the built well");
  step(state, [{ kind: "demolish", actor: hero.id, target: well.id }]);
  assert.ok(!state.entities.includes(well));
  assert.match(riteReason(state, hero) ?? "", /stand by the well/);
});

test("a companion sent to the well stops when it comes down", () => {
  const { state, hero, well } = builtWell();
  const mate = state.actors[1] ?? hero;
  mate.action = { actionId: "fill", targetId: well.id, item: null,
    progressSteps: 0, totalSteps: 10, keepProgress: false };
  mate.order = { kind: "interact", target: well.id, action: "fill" };
  mate.queue = [{ kind: "do", action: "fill", target: well.id }];
  step(state, [{ kind: "demolish", actor: hero.id, target: well.id }]);
  assert.equal(mate.action, null);
  assert.equal(mate.order, null);
  assert.deepEqual(mate.queue, []);
});

test("the built mark survives a save; an old save loads it unbuilt", () => {
  const { state, well } = builtWell();
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  if (loaded.ok) {
    assert.equal(loaded.state.entities.find((e) => e.id === well.id)?.built, true);
  }
  const text = serializeSave(state).replace('"built":true', '"built":"yes"');
  const old = parseSave(text);
  assert.ok(old.ok);
  if (old.ok) assert.notEqual(old.state.entities.find((e) => e.id === well.id)?.built, true);
});
