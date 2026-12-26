import test from "node:test";
import assert from "node:assert/strict";
import { isNightAtStep } from "../../src/rules/weather.ts";
import { NEW_PLAY_WAKE_STEPS } from "../../src/sim/dormant.ts";
import { enterNewPlay } from "../../src/sim/enter-play.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function die(night: boolean) {
  const state = createState(1);
  enterNewPlay(state);
  while (isNightAtStep(state.step) !== night) state.step += 20;
  const fallen = state.actors[0]!;
  fallen.needs.hp = 0;
  fallen.deathCause = "wolf";
  for (let i = 0; i < NEW_PLAY_WAKE_STEPS + 5; i++) step(state, []);
  return { state, fallen, hero: state.actors[0]! };
}

test("with no one in reach the daimon wakes in a stranger within seconds, years on", () => {
  const { state, fallen, hero } = die(false);
  assert.notEqual(hero, fallen);
  assert.equal(hero.dead, false);
  assert.equal(state.parasite.adrift, null);
  assert.equal(state.parasite.hosts, 2);
  assert.ok(state.parasite.era.year >= 2);
});

test("a stranger who wakes at night is left alone by the dark until dawn", () => {
  const { state, hero } = die(true);
  assert.ok(isNightAtStep(state.step));
  const hp = hero.needs.hp;
  for (let i = 0; i < 400; i++) step(state, []);
  assert.ok(hero.needs.hp >= hp);
});

test("what the dead host carried stays where he fell", () => {
  const state = createState(1);
  enterNewPlay(state);
  const fallen = state.actors[0]!;
  fallen.inv.wood = 3;
  fallen.needs.hp = 0;
  fallen.deathCause = "wolf";
  for (let i = 0; i < NEW_PLAY_WAKE_STEPS + 5; i++) step(state, []);
  assert.equal(fallen.inv.wood ?? 0, 0);
  assert.ok(state.entities.some((e) => e.kind === "item" && e.item === "wood" && e.count === 3));
});
