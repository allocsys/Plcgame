// HUNT-CHASE: a hunt with no bow starts as a stalk from a few tiles out and
// the hunter creeps in while the strike is lined up; game already bolting
// is chased, not shot at.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HUNT_REACH, HUNT_STALK_RANGE } from "../../src/rules/entities.ts";
import { passable } from "../../src/rules/terrain.ts";
import { distanceTo } from "../../src/sim/context.ts";
import { nextFloat } from "../../src/sim/rng.ts";
import type { EntityState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function deerOf(state: SimState): EntityState {
  const found = state.entities.find((e) => e.kind === "animal" && e.species === "deer");
  assert.ok(found, "seed 7 has a deer");
  return found;
}

function luckyRng(): number {
  for (let seed = 1; seed < 100000; seed++) {
    const holder = { rng: seed };
    if (nextFloat(holder) < 0.02) return seed;
  }
  throw new Error("no lucky seed");
}

function calm(state: SimState): void {
  for (const animal of state.entities) {
    if (animal.kind !== "animal" || animal.animalMode === "flee") continue;
    animal.animalMode = "graze";
    animal.modeSteps = 100000;
  }
}

// A spot `dist` tiles from the deer with dry ground the whole way.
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

test("a hunt with no bow starts from stalking range and the hunter creeps in", () => {
  const state = createState(7);
  const deer = deerOf(state);
  const hero = state.actors[0];
  assert.ok(hero);
  const spot = spotAt(state, deer, HUNT_STALK_RANGE - 0.3);
  hero.x = spot.x;
  hero.y = spot.y;
  calm(state);
  state.rng = luckyRng();
  const events = step(state, [{ kind: "doAction", actor: hero.id, action: "hunt", target: deer.id }]);
  assert.ok(!events.some((e) => e.type === "commandRejected"), "the stalk starts from a few tiles out");
  assert.ok(hero.action, "hunting");
  const from = distanceTo(hero, deer);
  const { x, y } = deer;
  for (let i = 0; i < 40 && hero.action; i++) {
    calm(state);
    step(state, []);
  }
  assert.ok(distanceTo(hero, deer) < from - 1, "he closed in while the strike was lined up");
  assert.equal(deer.x, x, "the prey stayed held");
  assert.equal(deer.y, y);
  for (let i = 0; i < 2000 && hero.action; i++) {
    calm(state);
    step(state, []);
  }
  assert.ok(distanceTo(hero, deer) <= HUNT_REACH, "he struck from arm's length");
  assert.ok((hero.inv.meat ?? 0) >= 1, "the strike landed");
});

test("game already bolting is chased, not shot at", () => {
  const state = createState(7);
  const deer = deerOf(state);
  const hero = state.actors[0];
  assert.ok(hero);
  const spot = spotAt(state, deer, 2);
  hero.x = spot.x;
  hero.y = spot.y;
  calm(state);
  deer.animalMode = "flee";
  deer.modeSteps = 60;
  deer.heading = Math.atan2(deer.y - hero.y, deer.x - hero.x);
  step(state, [{ kind: "interact", actor: hero.id, target: deer.id, action: "hunt" }]);
  assert.equal(hero.action, null, "no hunt starts on a bolting animal");
  assert.equal(hero.order?.kind, "interact", "the order stands: he keeps after it");
});
