// Sneak approach and boar charge (todos #2, #5, #6, #7, #8): who counts as
// sneaking, how the shrunken flee radius scales, and the boar's goring on
// a failed hunt (never with a bow from range).
import assert from "node:assert/strict";
import { test } from "node:test";
import { SNEAK_LEVEL, sneakFleeShare } from "../../src/rules/animals.ts";
import { BOW_RANGE } from "../../src/rules/entities.ts";
import { isSneaking } from "../../src/sim/sneak.ts";
import type { EntityState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const SKILLED = 1_000_000;

function animalOf(state: SimState, species: string): EntityState {
  const found = state.entities.find((e) => e.kind === "animal" && e.species === species);
  assert.ok(found, `seed 7 has a ${species}`);
  return found;
}

function order(state: SimState, target: EntityState, action?: string): void {
  const hero = state.actors[0];
  assert.ok(hero);
  hero.action = null;
  hero.order = action
    ? { kind: "interact", target: target.id, action, x: target.x, y: target.y }
    : { kind: "interact", target: target.id, x: target.x, y: target.y };
}

test("sneaking shrinks the flee radius and needs the sneaking level", () => {
  assert.ok(sneakFleeShare(SNEAK_LEVEL) < 1, "a sneaking hunter spooks prey from less");
  const state = createState(7);
  const deer = animalOf(state, "deer");
  const hero = state.actors[0];
  assert.ok(hero);
  hero.skillXp.sneaking = 0;
  order(state, deer);
  assert.equal(isSneaking(state, hero), false, "a novice runs up");
  hero.skillXp.sneaking = SKILLED;
  assert.equal(isSneaking(state, hero), true, "a skilled hunter creeps");
});

test("only a hunt sneaks: foraging a nest or crabs does not", () => {
  const state = createState(7);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.skillXp.sneaking = SKILLED;
  const bird = animalOf(state, "bird");
  order(state, bird, "forage");
  assert.equal(isSneaking(state, hero), false, "an ordered forage of the nest");
  order(state, bird);
  assert.equal(isSneaking(state, hero), true, "a tap on a bird now hunts it");
  const crab = animalOf(state, "crab");
  order(state, crab);
  assert.equal(isSneaking(state, hero), false, "crabs are foraged, not stalked");
});

// One hunt at a boar, run to the end; returns what happened to the hero.
function boarHunt(seed: number, bow: boolean): { injury: number; meat: number } {
  const state = createState(7);
  const boar = animalOf(state, "boar");
  const hero = state.actors[0];
  assert.ok(hero);
  hero.x = bow ? boar.x + BOW_RANGE - 1 : boar.x;
  hero.y = boar.y;
  hero.injury = 0;
  if (bow) {
    hero.tools.bow = 50;
    hero.inv.arrows = 5;
  }
  state.rng = seed;
  step(state, [{ kind: "doAction", actor: hero.id, action: "hunt", target: boar.id }]);
  for (let i = 0; i < 2000 && hero.action; i++) {
    for (const a of state.entities) {
      if (a.kind === "animal" && a.animalMode !== "flee") {
        a.animalMode = "graze";
        a.modeSteps = 100000;
      }
    }
    step(state, []);
  }
  return { injury: hero.injury, meat: hero.inv.meat ?? 0 };
}

test("a failed boar hunt can gore the hero, but never from bow range", () => {
  let gored = 0;
  let failed = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const bare = boarHunt(seed * 7919, false);
    if (bare.meat === 0) failed += 1;
    if (bare.injury > 0) gored += 1;
    assert.ok(bare.injury <= 1, "one injury level at most per charge");
    assert.equal(boarHunt(seed * 7919, true).injury, 0, "a bow shot is never reached");
  }
  assert.ok(failed > 0, "a bare-handed boar hunt often fails");
  assert.ok(gored > 0, "some failed hunts end in a goring");
  assert.ok(gored <= failed, "only a failed hunt gores");
});
