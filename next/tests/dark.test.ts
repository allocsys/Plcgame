import test from "node:test";
import assert from "node:assert/strict";
import { DARK_SHARE, DARK_GRACE_STEPS, updateDark } from "../src/sim/dark.ts";
import type { SimEvent } from "../src/sim/events.ts";
import { startColony } from "../src/sim/colony.ts";
import { createState } from "../src/sim/state.ts";
import { darkAlpha, lightsFor } from "../src/render/darkness.ts";
import { step } from "../src/sim/step.ts";
import { STEPS_PER_DAY } from "../src/rules/time-scale.ts";
import { isNightAtStep } from "../src/rules/weather.ts";

function atNight() {
  const state = createState(1);
  startColony(state);
  while (!isNightAtStep(state.step) && state.step < STEPS_PER_DAY) state.step += 1;
  return state;
}

test("dark warns first, then hurts after the grace time", () => {
  const state = atNight();
  const hero = state.actors[0]!;
  const events: SimEvent[] = [];
  const hp = hero.needs.hp;
  // E-1 fresh-joiner grace is step-based: advance like the sim.
  for (let i = 0; i < DARK_GRACE_STEPS; i++) { updateDark(state, events); state.step += 1; }
  assert.equal(hero.needs.hp, hp);
  assert.equal(events.filter((e) => e.type === "note").length, 1);
  updateDark(state, events);
  assert.equal(hero.needs.hp, hp - hero.needs.maxHp * DARK_SHARE);
});

test("a torch keeps the dark off", () => {
  const state = atNight();
  const hero = state.actors[0]!;
  hero.torchUntilStep = state.step + 10_000;
  for (let i = 0; i <= DARK_GRACE_STEPS; i++) updateDark(state, []);
  assert.equal(state.darkSteps, undefined);
});

test("a night without light kills", () => {
  const state = atNight();
  const hero = state.actors[0]!;
  state.menuHold = true; // he does not save himself
  for (let i = 0; i <= DARK_GRACE_STEPS * 8 && !hero.dead; i++) step(state, []);
  assert.equal(hero.dead, true);
  assert.equal(hero.deathCause, "dark");
});

test("the night picture lights the hero a little, more with a torch", () => {
  const state = atNight();
  const at = { x: state.actors[0]!.x, y: state.actors[0]!.y };
  assert.ok(darkAlpha(state.step) > 0.75 && darkAlpha(state.step) <= 0.88); // E-3 brightness floor
  const bare = lightsFor(state, at).at(-1)!;
  state.actors[0]!.torchUntilStep = state.step + 100;
  const torch = lightsFor(state, at).at(-1)!;
  assert.ok(torch.r > bare.r && torch.strength > bare.strength);
});

test("an attack in the dark hurts but does not stop a fire being lit", () => {
  const state = atNight();
  const hero = state.actors[0]!;
  const hp = hero.needs.hp;
  hero.action = { actionId: "fire", targetId: null, item: null, progressSteps: 0, totalSteps: 101, keepProgress: false };
  for (let i = 0; i <= DARK_GRACE_STEPS; i++) { updateDark(state, []); state.step += 1; }
  assert.ok(hero.needs.hp < hp);
  assert.equal(hero.action?.actionId, "fire");
});
