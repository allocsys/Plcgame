// Hero autonomy as a leader (todo #11): an idle hero shares food
// with a companion in want beside him, as the ration policy allows,
// and it counts as conduct.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HOST_IDLE_STEPS } from "../../src/rules/companions.ts";
import { startHostDelay } from "../../src/sim/party-decide.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function party(): { state: SimState; hero: ActorState; crew: ActorState[] } {
  const state = createState(7);
  startHostDelay(state);
  const hero = state.actors[0] as ActorState;
  hero.background = "castaway"; // his drawn want (care for others) leans on it
  step(state, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  const crew = state.actors.slice(1);
  for (const actor of state.actors) {
    actor.needs.hunger = 80;
    actor.needs.thirst = 80;
  }
  for (const c of crew) {
    c.x = hero.x + 0.5;
    c.y = hero.y;
    c.task = null;
    c.order = null;
    c.decideStep = state.step + 100000; // hold still
  }
  hero.inv.berries = 3;
  hero.decideStep = state.step + HOST_IDLE_STEPS;
  return { state, hero, crew };
}
function run(state: SimState, steps: number): void {
  for (let n = 0; n < steps; n++) step(state, []);
}

test("leader hero: an idle hero feeds a hungry companion beside him", () => {
  const { state, hero, crew } = party();
  const [a] = crew as [ActorState];
  a.needs.hunger = 20;
  const score = state.conduct.score;
  run(state, HOST_IDLE_STEPS + 30);
  assert.ok((hero.inv.berries ?? 0) < 3, "he handed food over");
  assert.ok((a.inv.berries ?? 0) >= 1 || a.needs.hunger > 20, "the companion got it");
  assert.ok(state.conduct.score > score, "feeding them first is conduct");
});

test("leader hero: nobody in want, nothing handed over", () => {
  const { state, hero } = party();
  run(state, HOST_IDLE_STEPS + 30);
  assert.equal(hero.inv.berries, 3);
});

test("leader hero: hero-first keeps the food unless it is desperate", () => {
  const { state, hero, crew } = party();
  const [a] = crew as [ActorState];
  step(state, [{ kind: "ration", actor: hero.id, policy: "heroFirst" }]);
  hero.decideStep = state.step + HOST_IDLE_STEPS;
  a.needs.hunger = 25;
  run(state, HOST_IDLE_STEPS + 30);
  assert.equal(hero.inv.berries, 3, "hero-first does not share at 25");
  a.needs.hunger = 8;
  a.x = hero.x + 0.5; a.y = hero.y; // beside him, wherever he went
  hero.decideStep = state.step + 1;
  run(state, 40);
  assert.ok((hero.inv.berries ?? 0) < 3, "but a desperate companion is fed");
});
