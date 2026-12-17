import assert from "node:assert/strict";
import { test } from "node:test";
import { passable } from "../../src/rules/terrain.ts";
import type { Command } from "../../src/sim/commands.ts";
import { hashState } from "../../src/sim/hash.ts";
import { advanceLoop } from "../../src/sim/loop.ts";
import type { SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

const TOTAL_STEPS = 900;
const SEED = 123456789;

// Walk targets picked from the generated island itself: the passable tile
// farthest from spawn, then the passable tile farthest from that one, so
// the scenario crosses the island and redirects mid-walk on any seed.
function walkTargets(state: SimState): [{ x: number; y: number }, { x: number; y: number }] {
  const hero = state.actors[0] as { x: number; y: number };
  const farthestFrom = (from: { x: number; y: number }): { x: number; y: number } => {
    let best = { x: hero.x, y: hero.y };
    let bestDistance = -1;
    for (let y = 0; y < state.world.height; y++) {
      for (let x = 0; x < state.world.width; x++) {
        if (!passable(state.world, x, y)) continue;
        const d = Math.hypot(x + 0.5 - from.x, y + 0.5 - from.y);
        if (d > bestDistance) {
          bestDistance = d;
          best = { x: x + 0.5, y: y + 0.5 };
        }
      }
    }
    return best;
  };
  const first = farthestFrom(hero);
  return [first, farthestFrom(first)];
}

const TARGETS = walkTargets(createState(SEED));

// Commands keyed by the step they apply at, so frame schedule cannot change
// which step a command lands on.
function commandsAt(state: SimState, stepIndex: number): Command[] {
  const hero = state.players[0]?.actorId ?? 0;
  switch (stepIndex) {
    case 0:
      return [{ kind: "moveTo", actor: hero, x: TARGETS[0].x, y: TARGETS[0].y }];
    case 100: // redirect mid-walk, long before the first target is reached
      return [{ kind: "moveTo", actor: hero, x: TARGETS[1].x, y: TARGETS[1].y }];
    case 700:
      return [{ kind: "say", actor: hero, text: "land" }];
    case 800:
      return [{ kind: "craft", actor: hero, recipe: "campfire" }];
    default:
      return [];
  }
}

// Runs frames of the given durations (cycling) until TOTAL_STEPS sim steps
// have run. Long frames hit the catch-up cap and drop time, so an irregular
// schedule needs more frames to reach the same step count.
function runSchedule(frameMs: number[], reloadAtStep: number | null): SimState {
  let state = createState(SEED);
  let accumulatorMs = 0;
  let frame = 0;
  while (state.step < TOTAL_STEPS) {
    const elapsed = frameMs[frame % frameMs.length] ?? 50;
    frame += 1;
    const advance = advanceLoop(accumulatorMs, elapsed);
    accumulatorMs = advance.accumulatorMs;
    for (let i = 0; i < advance.steps && state.step < TOTAL_STEPS; i++) {
      step(state, commandsAt(state, state.step));
      if (reloadAtStep !== null && state.step === reloadAtStep) {
        state = JSON.parse(JSON.stringify(state)) as SimState;
      }
    }
    if (frame > 100000) throw new Error("schedule never reached the step target");
  }
  return state;
}

test("same seed and commands give equal hashes on steady and irregular schedules", () => {
  const steady = runSchedule([50], null);
  const irregular = runSchedule([16, 17, 33, 7, 100, 250, 1000, 41], null);
  assert.equal(steady.step, TOTAL_STEPS);
  assert.equal(irregular.step, TOTAL_STEPS);
  assert.equal(hashState(irregular), hashState(steady));
  assert.deepEqual(irregular, steady);
});

test("save and reload in the middle does not change the end state", () => {
  const plain = runSchedule([50], null);
  // Reload mid-walk, with a live path in state, not just between orders.
  const reloaded = runSchedule([16, 33, 100], 150);
  assert.equal(hashState(reloaded), hashState(plain));
});

test("the movement scenario really walks across the island and redirects", () => {
  const state = createState(SEED);
  const hero = state.actors[0] as { x: number; y: number; order: unknown };
  const spawn = { x: hero.x, y: hero.y };
  for (let i = 0; i < TOTAL_STEPS; i++) step(state, commandsAt(state, state.step));
  const walked = Math.hypot(hero.x - spawn.x, hero.y - spawn.y);
  assert.ok(walked > 10, `hero only ended ${walked} tiles from spawn`);
  // He arrived at the redirect target, not the first one.
  assert.ok(Math.hypot(hero.x - TARGETS[1].x, hero.y - TARGETS[1].y) <= 0.1);
  assert.ok(Math.hypot(hero.x - TARGETS[0].x, hero.y - TARGETS[0].y) > 5);
});

test("a different seed or command stream gives a different hash", () => {
  const base = createState(SEED);
  const otherSeed = createState(SEED + 1);
  assert.notEqual(hashState(otherSeed), hashState(base));
  const hero = base.players[0]?.actorId ?? 0;
  const spawn = base.actors[0] as { x: number; y: number };
  step(base, [{ kind: "moveTo", actor: hero, x: spawn.x, y: spawn.y }]);
  step(otherSeed, []);
  assert.notEqual(hashState(otherSeed), hashState(base));
});
