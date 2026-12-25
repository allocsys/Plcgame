import assert from "node:assert/strict";
import { test } from "node:test";
import * as C from "../../src/rules/combat.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import type { Command } from "../../src/sim/commands.ts";
import { addItem, countOf } from "../../src/sim/inventory.ts";
import { allocateId, makeEntity, type SimState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { createIslandState } from "../helpers/island-state.ts";

const run = (state: SimState, steps: number, commands: Command[] = []): void => {
  step(state, commands);
  for (let n = 1; n < steps; n++) step(state, []);
};

function meet(newPlay = true) {
  const state = createIslandState(7);
  state.newPlay = newPlay;
  state.step = STEPS_PER_DAY * 3 - 3000; // deep night, past the safe first days
  state.predators.met = true;
  const hero = state.actors[0]!;
  const wolf = makeEntity(allocateId(state), "predator", hero.x + 0.8, hero.y);
  wolf.animalMode = "chase";
  state.entities.push(wolf);
  return { state, hero, wolf };
}
const alive = (state: SimState): boolean => state.entities.some((e) => e.kind === "predator");
const cmd = (state: SimState, kind: "attack" | "dodge"): Command => ({ kind, actor: state.actors[0]!.id });

test("the wolf winds up before it bites", () => {
  const { state, hero, wolf } = meet();
  const hp = hero.needs.hp;
  run(state, 1);
  assert.equal(wolf.animalMode, "windup");
  assert.equal(hero.needs.hp, hp);
  run(state, C.WOLF_WINDUP);
  assert.ok(hero.needs.hp < hp);
  assert.equal(wolf.animalMode, "recover");
});

test("a dodge timed to the wind-up avoids the bite", () => {
  const { state, hero, wolf } = meet();
  const hp = hero.needs.hp;
  run(state, 1);
  run(state, C.WOLF_WINDUP - 2);
  run(state, 3, [cmd(state, "dodge")]);
  assert.equal(wolf.animalMode, "recover");
  assert.ok(hero.needs.hp >= hp - 0.5);
});

test("a lone wolf can be beaten by hand", () => {
  const { state, hero } = meet();
  for (let n = 0; n < 600 && alive(state); n++) {
    const wolf = state.entities.find((e) => e.kind === "predator")!;
    const winding = wolf.animalMode === "windup" && wolf.modeSteps <= 2;
    const commands = winding ? [cmd(state, "dodge")] : n % C.STRIKE_GAP === 0 ? [cmd(state, "attack")] : [];
    // Stay toe to toe: this is about timing, not footwork.
    hero.x = wolf.x - 0.8;
    hero.y = wolf.y;
    hero.needs.energy = 80;
    step(state, commands);
  }
  assert.equal(alive(state), false);
  assert.equal(hero.dead, false);
  assert.ok(hero.skillXp.fighting! > 0); // he killed it; it did not just leave
});

test("running from the wolf ends the chase", () => {
  const { state, hero, wolf } = meet();
  hero.x = wolf.x + 11;
  run(state, 1);
  assert.equal(wolf.animalMode, "flee");
});

test("outside new play there is no hand fighting", () => {
  const { state } = meet(false);
  const events = step(state, [cmd(state, "attack")]);
  assert.ok(events.some((e) => e.type === "commandRejected"));
  assert.ok(!state.entities.some((e) => e.animalMode === "windup"));
});

test("a heavy strike hits twice as hard and breaks the wind-up", () => {
  const { state, hero, wolf } = meet();
  const hp = hero.needs.hp;
  run(state, 1);
  assert.equal(wolf.animalMode, "windup");
  run(state, C.STRIKE_WINDUP + 1, [{ kind: "attack", actor: hero.id, heavy: true }]);
  assert.equal(wolf.animalMode, "recover");
  const skill = 1; // a fresh hero
  assert.equal(wolf.hp, C.WOLF_HEALTH - C.STRIKE_DAMAGE.fists * C.HEAVY_DAMAGE_FACTOR * skill);
  assert.ok(hero.needs.hp >= hp - 0.5);
});

test("a bow shoots from range, one arrow a shot, and moving spoils the aim", () => {
  const { state, hero, wolf } = meet();
  hero.tools.bow = 5;
  hero.hand = "bow";
  addItem(state, hero, "arrows", 2, []);
  const shoot = (move: number): number => {
    hero.fight = {};
    hero.x = wolf.x - 3;
    hero.y = wolf.y;
    step(state, [cmd(state, "attack")]);
    hero.x += move;
    run(state, C.BOW_DRAW + 1);
    return wolf.hp ?? C.WOLF_HEALTH;
  };
  assert.equal(shoot(0), C.WOLF_HEALTH - C.STRIKE_DAMAGE.bow);
  assert.equal(shoot(-0.5), C.WOLF_HEALTH - C.STRIKE_DAMAGE.bow);
  assert.equal(countOf(hero, "arrows"), 0);
});

test("a lit fire keeps the wolf out", () => {
  const { state, hero, wolf } = meet();
  const fire = makeEntity(allocateId(state), "campfire", hero.x, hero.y);
  fire.lit = true;
  fire.fuelSteps = 100000;
  state.entities.push(fire);
  wolf.x = hero.x + 5;
  const hp = hero.needs.hp;
  run(state, 200);
  assert.ok(Math.hypot(wolf.x - hero.x, wolf.y - hero.y) >= 2.9);
  assert.ok(hero.needs.hp >= hp - 1);
});
