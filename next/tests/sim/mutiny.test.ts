// Mutiny takeover in the sim: an ignored warning lands and the
// mutineer becomes the controlled hero.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

test("mutiny: an ignored warning with supporters hands the party to the mutineer", () => {
  const state = createState(25);
  const hero = state.actors[0] as ActorState;
  for (let i = 0; i < 2; i++) {
    step(state, [{ kind: "recruit", actor: hero.id, candidate: i }]);
  }
  hero.needs.hunger = 95; hero.needs.thirst = 95; hero.needs.warmth = 95;
  state.conduct.score = 5;
  for (const c of state.actors.slice(1)) {
    c.x = hero.x; c.y = hero.y;
    c.rel.grievance = 80; c.rel.bond = 10; c.mood = 5;
    c.needs.hunger = 5; c.needs.thirst = 5; c.needs.warmth = 5;
  }
  state.step = STEPS_PER_DAY;
  step(state, []);
  assert.ok(state.crisis && state.crisis.kind === "mutiny", "warning starts");
  const mutineerId = state.crisis.actorId;
  state.crisis.untilStep = state.step;
  const events = step(state, []);
  assert.ok(events.some((e) => e.type === "tookOver"));
  assert.equal(state.actors[0]?.id, mutineerId, "mutineer is now the hero");
  assert.equal(state.actors[0]?.kind, "hero");
  assert.equal(hero.kind, "companion", "old hero is demoted");
  assert.equal(state.conduct.score, 50, "conduct resets");
  assert.equal(state.ration, "equal");
});
