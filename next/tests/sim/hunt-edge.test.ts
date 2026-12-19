// HUNT-EDGE: a short hunt on slow ground must not end before the hunter
// has crept into reach; the strike waits for the creep, for at most one
// extra action length, and a hunter who cannot close in still misses.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SKILL_MAX_LEVEL, skillLevelFromXp } from "../../src/rules/actions.ts";
import { HUNT_REACH } from "../../src/rules/entities.ts";
import { passable } from "../../src/rules/terrain.ts";
import { distanceTo } from "../../src/sim/context.ts";
import { stalkRangeOf } from "../../src/sim/ranged.ts";
import { nextFloat } from "../../src/sim/rng.ts";
import type { ActorState, EntityState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function deerOf(state: SimState): EntityState {
  const found = state.entities.find((e) => e.kind === "animal" && e.species === "deer");
  assert.ok(found, "seed 7 has a deer");
  return found;
}

function luckyRng(): number {
  for (let seed = 1; seed < 100000; seed++) {
    if (nextFloat({ rng: seed }) < 0.02) return seed;
  }
  throw new Error("no lucky seed");
}

function skilled(hero: ActorState): void {
  for (const skill of ["sneaking", "hunting"]) {
    let xp = 0;
    while (skillLevelFromXp(xp) < SKILL_MAX_LEVEL) xp += 5;
    hero.skillXp[skill] = xp;
  }
}

function calm(state: SimState): void {
  for (const animal of state.entities) {
    if (animal.kind !== "animal" || animal.animalMode === "flee") continue;
    animal.animalMode = "graze";
    animal.modeSteps = 100000;
  }
}

function spotAt(state: SimState, deer: EntityState, dist: number): { x: number; y: number } {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]) {
    let clear = true;
    for (let t = 0; t <= dist + 0.01; t += 0.25) {
      if (!passable(state.world, Math.floor(deer.x + dx * t), Math.floor(deer.y + dy * t))) clear = false;
    }
    if (clear) return { x: deer.x + dx * dist, y: deer.y + dy * dist };
  }
  throw new Error("no clear line to the deer");
}

// A skilled hunter (shortest action) from the farthest start, on ground
// slow enough (speed 0.2) that the creep cannot close in before the
// action's nominal end.
function setup(speed: number): { state: SimState; hero: ActorState; deer: EntityState } {
  const state = createState(7);
  const deer = deerOf(state);
  const hero = state.actors[0];
  assert.ok(hero);
  skilled(hero);
  hero.speed = speed;
  const spot = spotAt(state, deer, stalkRangeOf(hero) - 0.1);
  hero.x = spot.x;
  hero.y = spot.y;
  calm(state);
  state.rng = luckyRng();
  step(state, [{ kind: "doAction", actor: hero.id, action: "hunt", target: deer.id }]);
  assert.ok(hero.action, "the stalk starts from the farthest range");
  return { state, hero, deer };
}

test("the strike waits for a slow creep and still lands", () => {
  const { state, hero, deer } = setup(0.2);
  const total = hero.action?.totalSteps ?? 0;
  let steps = 1;
  while (hero.action && steps < total * 3) {
    calm(state);
    step(state, []);
    steps++;
  }
  assert.ok(steps > total, "the hunt ran longer than its nominal length while he crept in");
  assert.ok(distanceTo(hero, deer) <= HUNT_REACH, "he struck from reach");
  assert.ok((hero.inv.meat ?? 0) >= 1, "the strike landed");
});

test("a hunter who cannot close in waits one extra action length, then misses", () => {
  const { state, hero, deer } = setup(0);
  const total = hero.action?.totalSteps ?? 0;
  let steps = 1;
  while (hero.action && steps < total * 4) {
    calm(state);
    step(state, []);
    steps++;
  }
  assert.ok(!hero.action, "the hunt ended");
  assert.ok(steps <= total * 2 + 3, "held no longer than one extra action length");
  assert.equal(hero.inv.meat ?? 0, 0, "no kill from out of reach");
  assert.equal(deer.animalMode, "flee", "the game bolted");
});
