// Hero autonomy (todo #8): left alone for a short delay the hero runs
// the shared companion decision loop (Work-style jobs near the camp);
// any command takes control straight back and restarts the delay.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HERO_IDLE_STEPS } from "../../src/rules/companions.ts";
import { startHeroAutonomy } from "../../src/sim/party-decide.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { actionModel } from "../../src/ui/model.ts";

function fresh(seed = 7): { state: SimState; hero: ActorState } {
  const state = createState(seed);
  startHeroAutonomy(state);
  return { state, hero: state.actors[0] as ActorState };
}
function run(state: SimState, steps: number): void {
  for (let n = 0; n < steps; n++) step(state, []);
}
function runUntil(state: SimState, pred: () => boolean, max: number): boolean {
  for (let n = 0; n < max; n++) {
    if (pred()) return true;
    step(state, []);
  }
  return pred();
}
// A thirsty hero with water in the pack: the drink is the first job.
function thirsty(hero: ActorState): void {
  hero.needs.thirst = 10;
  hero.water.clean = 2;
  hero.inv.flask = 1;
}

test("hero autonomy: nothing happens before the idle delay", () => {
  const { state, hero } = fresh();
  thirsty(hero);
  run(state, HERO_IDLE_STEPS - 2);
  assert.equal(hero.task, null, "no auto task yet");
  assert.equal(hero.action, null);
  assert.equal(hero.order, null);
  assert.equal(actionModel(hero), null, "HUD shows nothing while he is idle");
});

test("hero autonomy: an idle thirsty hero drinks on his own after the delay", () => {
  const { state, hero } = fresh();
  thirsty(hero);
  assert.ok(runUntil(state, () => hero.task?.act === "drink", HERO_IDLE_STEPS + 200),
    "hero picks the drink");
  assert.ok(state.step >= HERO_IDLE_STEPS, "not before the delay");
  assert.equal(hero.task?.reason, "thirsty");
  assert.equal(hero.task?.ordered, false);
  const model = actionModel(hero);
  assert.ok(model && !model.label.includes("Auto") && /^[A-Z]/.test(model.label),
    `HUD label has no Auto prefix and reads as a sentence (${model?.label})`);
  assert.ok(model?.label.includes("thirsty"), "and why");
  assert.equal(model?.canStop, true, "Stop hands control back");
  assert.ok(runUntil(state, () => hero.needs.thirst > 10, 1000), "thirst answered");
});

test("hero autonomy: a command cancels the auto task and restarts the delay", () => {
  const { state, hero } = fresh();
  thirsty(hero);
  assert.ok(runUntil(state, () => hero.task?.act === "drink", HERO_IDLE_STEPS + 200));
  step(state, [{ kind: "stop", actor: hero.id }]);
  assert.equal(hero.task, null, "auto task cleared by the tap");
  assert.equal(hero.action, null, "and the action with it");
  run(state, HERO_IDLE_STEPS - 5);
  assert.equal(hero.task, null, "he stays put while the delay runs again");
  assert.equal(hero.action, null);
  assert.ok(runUntil(state, () => hero.task !== null, 300), "then he resumes on his own");
});

test("hero autonomy: a hero asleep by the player's order is left alone", () => {
  const { state, hero } = fresh();
  step(state, [{ kind: "sleep", actor: hero.id }]);
  run(state, 50);
  assert.equal(hero.task, null, "no auto task while he sleeps by order");
});

test("hero autonomy: no claim is shared with a companion", () => {
  const state = createState(7);
  startHeroAutonomy(state);
  const hero = state.actors[0] as ActorState;
  step(state, [
    { kind: "recruit", actor: hero.id, candidate: 0 },
    { kind: "recruit", actor: hero.id, candidate: 1 },
  ]);
  for (const actor of state.actors.slice(1)) {
    step(state, [{ kind: "stance", actor: actor.id, stance: "work" }]);
  }
  hero.needs.hunger = 60;
  for (let n = 0; n < 3000; n++) {
    step(state, []);
    const claims = state.actors
      .filter((a) => !a.dead && a.task?.claim)
      .map((a) => a.task?.claim);
    assert.equal(new Set(claims).size, claims.length, `two actors hold one claim at step ${state.step}`);
  }
});

test("hero autonomy: same seed, same steps, same state", () => {
  const a = fresh(11);
  const b = fresh(11);
  for (const { hero } of [a, b]) {
    hero.needs.thirst = 20;
    hero.needs.hunger = 25;
  }
  run(a.state, 1500);
  run(b.state, 1500);
  assert.equal(JSON.stringify(a.state), JSON.stringify(b.state));
});

test("hero autonomy: an open sheet or wheel holds it, and the delay restarts on close", () => {
  const { state, hero } = fresh();
  thirsty(hero);
  state.heroAutoHold = true;
  run(state, HERO_IDLE_STEPS * 3);
  assert.equal(hero.task, null, "no auto job starts under an open menu");
  assert.equal(hero.action, null);
  state.heroAutoHold = false;
  run(state, HERO_IDLE_STEPS - 10);
  assert.equal(hero.task, null, "after it closes he waits the delay again");
  assert.ok(runUntil(state, () => hero.task?.act === "drink", 300), "then he carries on");
});

test("hero autonomy: a job already under way finishes while the UI holds it", () => {
  const { state, hero } = fresh();
  thirsty(hero);
  assert.ok(runUntil(state, () => hero.task?.act === "drink", HERO_IDLE_STEPS + 200));
  state.heroAutoHold = true;
  assert.ok(runUntil(state, () => hero.needs.thirst > 10, 1000), "he still drinks");
});
