import assert from "node:assert/strict";
import { test } from "node:test";
import * as C from "../../src/rules/combat.ts";
import type { Command } from "../../src/sim/commands.ts";
import { countOf } from "../../src/sim/inventory.ts";
import type { SimState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { applyFight } from "../../src/sim/combat.ts";
import { createIslandState } from "../helpers/island-state.ts";

function meet() {
  const state = createIslandState(7);
  const hero = state.actors[0]!;
  const deer = state.entities.find((e) => e.species === "deer")!;
  hero.x = deer.x - 0.8;
  hero.y = deer.y;
  hero.tools.spear = 20;
  hero.hand = "spear";
  return { state, hero, deer };
}
const strike = (state: SimState, _commands: Command[]): void => {
  applyFight(state, state.actors[0]!, { kind: "attack" }, []);
  step(state, []);
  for (let n = 0; n <= C.STRIKE_WINDUP; n++) step(state, []);
};

test("a deer takes two spear blows and then goes in the pack", () => {
  const { state, hero, deer } = meet();
  const attack: Command[] = [];
  strike(state, attack);
  assert.equal(deer.hp, C.ANIMAL_HEALTH.deer! - C.STRIKE_DAMAGE.spear);
  assert.equal(countOf(hero, "meat"), 0);
  for (let n = 0; n < C.STRIKE_GAP; n++) step(state, []);
  hero.x = deer.x - 0.8;
  hero.y = deer.y;
  strike(state, attack);
  assert.ok(countOf(hero, "meat") >= 2);
  assert.equal(deer.hp, undefined);
});


function boarHunt() {
  const { state, hero } = meet();
  const boar = state.entities.find((e) => e.species === "boar")!;
  hero.x = boar.x - 0.8;
  hero.y = boar.y;
  strike(state, []);
  assert.equal(boar.animalMode, "windup");
  return { state, hero, boar };
}
const rushOut = (state: SimState): void => {
  for (let n = 0; n < C.BOAR_WINDUP + C.BOAR_CHARGE_STEPS; n++) step(state, []);
};

test("a wounded boar charges and gores a hunter who stands still", () => {
  const { state, hero } = boarHunt();
  const hp = hero.needs.hp;
  rushOut(state);
  assert.ok(hero.needs.hp <= hp - C.BOAR_DAMAGE + 0.5);
});

test("stepping off the line escapes the charge", () => {
  const { state, hero } = boarHunt();
  const hp = hero.needs.hp;
  hero.y += 1.5;
  rushOut(state);
  assert.ok(hero.needs.hp >= hp - 0.5);
});
