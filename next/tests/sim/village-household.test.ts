// The village start (plan.md 16, VILLAGE-3a): the household wakes with the hero.
import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultSheet } from "../../src/rules/character.ts";
import { BACKGROUNDS } from "../../src/rules/companions.ts";
import {
  HOUSE, KIN_BOND, START_PACK, START_TOOLS, householdOf, kinOptions, tradeOfSeed,
} from "../../src/rules/household.ts";
import { step } from "../../src/sim/step.ts";
import { createState, heroOf } from "../../src/sim/state.ts";
import { createIslandState } from "../helpers/island-state.ts";
import { genVillage } from "../../src/rules/village-gen.ts";

const sheet = (over: Record<string, unknown> = {}) => ({ ...defaultSheet(), name: "Livia", age: 31, ...over });

function started(seed: number, over: Record<string, unknown> = {}) {
  const state = createState(seed);
  const hero = heroOf(state)!;
  const events = step(state, [{ kind: "createCharacter", actor: hero.id, sheet: sheet(over) }]);
  return { state, hero, events };
}

test("without a sheet the village has no household yet", () => {
  const state = createState(7);
  assert.equal(state.actors.length, 1);
});

test("creating the hero wakes one bonded kin, a roof, a hearth and hand tools", () => {
  const { state, hero } = started(7);
  const kin = state.actors.slice(1);
  assert.equal(kin.length, 1);
  assert.ok((kin[0]?.rel.bond ?? 0) >= KIN_BOND, "kin start close");
  assert.equal(kin[0]?.stance, "work");
  assert.notEqual(kin[0]?.name, hero.name);
  const house = genVillage(state.seed, state.world.width, state.world.height).layout.houses[0]!;
  const roof = state.entities.find((e) => e.kind === "shelter");
  assert.ok(roof?.hut && roof.cap === HOUSE.cap, "a roof with room for three");
  assert.equal(Math.floor(roof!.x), house.x);
  assert.equal(Math.floor(roof!.y), house.y);
  const hearth = state.entities.find((e) => e.kind === "campfire");
  assert.ok(hearth && !hearth.lit, "a cold hearth");
  for (const [item, count] of Object.entries(START_PACK)) assert.equal(hero.inv[item], count, item);
  for (const [tool, uses] of Object.entries(START_TOOLS)) assert.equal(hero.tools[tool], uses, tool);
});

test("the household is deterministic and leaves a party slot open", () => {
  const a = started(11).state;
  const b = started(11).state;
  assert.equal(a.actors[1]?.name, b.actors[1]?.name);
  assert.equal(a.actors[1]?.age, b.actors[1]?.age);
  assert.ok(a.actors.filter((x) => !x.dead).length < 3, "one slot stays open for a neighbour");
});

test("kin fit the hero's age and trades come from the village", () => {
  assert.ok(!kinOptions(20).includes("spouse"));
  assert.ok(kinOptions(45).includes("child") && !kinOptions(45).includes("parent"));
  for (let seed = 1; seed <= 30; seed++) {
    const [member] = householdOf(seed, { name: "Livia", age: 45, background: "potter" });
    assert.ok(member);
    assert.ok(member.candidate.age >= 16 && member.candidate.age <= 70);
    assert.ok((BACKGROUNDS[member.candidate.background]?.weight ?? 0) > 0, member.candidate.background);
    if (member.kin === "child") assert.equal(member.candidate.background, "potter");
    assert.ok((BACKGROUNDS[tradeOfSeed(seed)]?.weight ?? 0) > 0);
  }
});

test("a second sheet cannot wake a second household", () => {
  const { state, hero } = started(7);
  const again = step(state, [{ kind: "createCharacter", actor: hero.id, sheet: sheet({ name: "Late" }) }]);
  assert.ok(again.some((e) => e.type === "commandRejected"));
  assert.equal(state.actors.length, 2);
});

test("an island world is left alone", () => {
  const state = createIslandState(24);
  const hero = heroOf(state)!;
  step(state, [{ kind: "createCharacter", actor: hero.id, sheet: sheet() }]);
  assert.equal(state.actors.length, 1);
  assert.equal(state.entities.some((e) => e.kind === "shelter"), false);
});
