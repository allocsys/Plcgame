import assert from "node:assert/strict";
import { test } from "node:test";
import * as C from "../../src/rules/combat.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import type { Command } from "../../src/sim/commands.ts";
import { applyFight } from "../../src/sim/combat.ts";
import { addItem, countOf } from "../../src/sim/inventory.ts";
import { allocateId, makeEntity, type SimState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { createIslandState } from "../helpers/island-state.ts";

const run = (state: SimState, steps: number, commands: Command[] = []): void => {
  step(state, commands);
  for (let n = 1; n < steps; n++) step(state, []);
};

function meet() {
  const state = createIslandState(7);
  state.step = STEPS_PER_DAY * 3 - 3000; // deep night, past the safe first days
  state.predators.met = true;
  const hero = state.actors[0]!;
  const wolf = makeEntity(allocateId(state), "predator", hero.x + 0.8, hero.y);
  wolf.animalMode = "chase";
  state.entities.push(wolf);
  return { state, hero, wolf };
}
const alive = (state: SimState): boolean => state.entities.some((e) => e.kind === "predator");
// Attack/dodge are sim internals now (daimon help); drive them directly.
const fight = (state: SimState, kind: "attack" | "dodge", heavy = false): void => {
  applyFight(state, state.actors[0]!, { kind, heavy }, []);
};


test("the wolf bite resolves at once, no wind-up to dodge", () => {
  const { state, hero, wolf } = meet();
  const hp = hero.needs.hp;
  run(state, 1);
  // Colony defence: the attack lands or is slipped in the same
  // step; there is no direct-play wind-up window any more.
  assert.notEqual(wolf.animalMode, "windup");
  assert.ok(hero.needs.hp <= hp);
});


test("a dodge breaks a wind-up (daimon help internal)", () => {
  const { state, hero, wolf } = meet();
  const hp = hero.needs.hp;
  wolf.animalMode = "windup";
  wolf.modeSteps = 2;
  fight(state, "dodge"); run(state, 3);
  assert.equal(wolf.animalMode, "recover");
  assert.ok(hero.needs.hp >= hp - 0.5);
});

test("a lone wolf can be beaten by hand", () => {
  const { state, hero } = meet();
  for (let n = 0; n < 600 && alive(state); n++) {
    const wolf = state.entities.find((e) => e.kind === "predator")!;
    const winding = wolf.animalMode === "windup" && wolf.modeSteps <= 2;
    if (winding) fight(state, "dodge"); else if (n % C.STRIKE_GAP === 0) fight(state, "attack");
    const commands: Command[] = [];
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

test("attack is not a player command any more", () => {
  const { state, hero } = meet();
  const events = step(state, [{ kind: "attack", actor: hero.id } as unknown as Command]);
  assert.ok(events.some((e) => e.type === "commandRejected"));
});


test("a heavy strike hits twice as hard and breaks the wind-up", () => {
  const { state, hero, wolf } = meet();
  const hp = hero.needs.hp;
  wolf.animalMode = "windup";
  wolf.modeSteps = 50;
  fight(state, "attack", true); run(state, C.STRIKE_WINDUP + 1);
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
    fight(state, "attack");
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
