// Zero-nudge baseline (plan.md section 11, before P3): with no command
// at all the autonomous hero must survive and make progress, because the
// input flip turns taps into suggestions he may refuse.
// Measured 2026-12-18 on seeds 1-24: 21 of 24 survived 3 days. Deaths
// were illness (5, 15) and thirst (20). An ill hero with no remedy now
// forages herbs (marsh first), a parched hero drinks before food jobs,
// and all 24 seeds should survive. He lights a
// campfire every time but builds no shelter or workbench. The floor below is set from those
// numbers; raise it when autonomy improves, never lower it quietly.
import assert from "node:assert/strict";
import { test } from "node:test";
import { startHeroAutonomy } from "../../src/sim/party-decide.ts";
import type { SimState } from "../../src/sim/state.ts";
import { createIslandState as createState } from "../helpers/island-state.ts";
import { step } from "../../src/sim/step.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";

const SEEDS = Array.from({ length: 24 }, (_, i) => i + 1);
const DAYS = 3;
const MIN_SURVIVORS = 24; // of 24 (all survive since herb search + thirst-first)
const MIN_SKILL_XP = 100; // a living hero has practised something

interface Outcome {
  seed: number; dead: boolean; cause: string; xp: number; campfires: number;
}

function simulate(seed: number): Outcome {
  const state: SimState = createState(seed);
  startHeroAutonomy(state);
  const hero = state.actors[0];
  if (!hero) throw new Error("no hero");
  for (let n = 0; n < STEPS_PER_DAY * DAYS && !hero.dead; n++) step(state, []);
  const xp = Object.values(hero.skillXp).reduce((sum, value) => sum + value, 0);
  const campfires = state.entities.filter((entity) => entity.kind === "campfire").length;
  return { seed, dead: hero.dead, cause: hero.deathCause, xp, campfires };
}

const outcomes = SEEDS.map(simulate);

test("zero nudges: the hero survives three days on most seeds", () => {
  const dead = outcomes.filter((outcome) => outcome.dead);
  const alive = outcomes.length - dead.length;
  assert.ok(
    alive >= MIN_SURVIVORS,
    `only ${alive}/${outcomes.length} survive; dead: ${dead.map((o) => `${o.seed}:${o.cause}`).join(", ")}`,
  );
});

test("zero nudges: a living hero has made progress", () => {
  for (const outcome of outcomes.filter((entry) => !entry.dead)) {
    assert.ok(outcome.campfires >= 1, `seed ${outcome.seed}: no campfire by day ${DAYS}`);
    assert.ok(outcome.xp >= MIN_SKILL_XP, `seed ${outcome.seed}: skill xp ${Math.round(outcome.xp)}`);
  }
});

test("zero nudges: same seed gives the same outcome", () => {
  assert.deepEqual(simulate(5), outcomes[4]);
});
