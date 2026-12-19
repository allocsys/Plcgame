// HUNT-CHASE / HUNT-TUNE: a hunt with no bow starts as a stalk, from
// further out the better he sneaks, and the hunter creeps in while the
// strike is lined up; game already bolting is chased, not shot at.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SKILL_MAX_LEVEL, skillLevelFromXp } from "../../src/rules/actions.ts";
import { BOW_RANGE, HUNT_REACH, HUNT_STALK_RANGE, INTERACT_REACH } from "../../src/rules/entities.ts";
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
    const holder = { rng: seed };
    if (nextFloat(holder) < 0.02) return seed;
  }
  throw new Error("no lucky seed");
}

// Give the hero just enough sneaking xp for this level.
function sneaker(hero: ActorState, level: number): void {
  let xp = 0;
  while (skillLevelFromXp(xp) < Math.min(level, SKILL_MAX_LEVEL)) xp += 5;
  hero.skillXp.sneaking = xp;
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

test("the stalking range grows with sneaking, from arm's length up to the cap", () => {
  const state = createState(7);
  const hero = state.actors[0];
  assert.ok(hero);
  assert.equal(stalkRangeOf(hero), INTERACT_REACH, "a novice starts at arm's length");
  sneaker(hero, 2);
  assert.ok(stalkRangeOf(hero) > INTERACT_REACH);
  sneaker(hero, 20);
  assert.equal(stalkRangeOf(hero), HUNT_STALK_RANGE);
});

test("a novice cannot start a stalk from a few tiles out", () => {
  const state = createState(7);
  const deer = deerOf(state);
  const hero = state.actors[0];
  assert.ok(hero);
  const spot = spotAt(state, deer, HUNT_REACH + 1);
  hero.x = spot.x;
  hero.y = spot.y;
  calm(state);
  const events = step(state, [{ kind: "doAction", actor: hero.id, action: "hunt", target: deer.id }]);
  assert.ok(events.some((e) => e.type === "commandRejected"), "out of range for a novice");
});

test("a sneaking hunter starts the stalk from further out and creeps in", () => {
  const state = createState(7);
  const deer = deerOf(state);
  const hero = state.actors[0];
  assert.ok(hero);
  sneaker(hero, 6);
  const spot = spotAt(state, deer, stalkRangeOf(hero) - 0.3);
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

test("a bow never starts a hunt from closer than the best stalk", () => {
  assert.ok(BOW_RANGE >= HUNT_STALK_RANGE, "even a novice archer shoots from at least the stalk cap");
});
