import assert from "node:assert/strict";
import { test } from "node:test";
import { ANIMALS as OLD_ANIMALS, animals as oldAnimals } from "../../../engine/world/animals.js";
import { SPENT_MSG as OLD_SPENT, STOCKS as OLD_STOCKS } from "../../../engine/world/depletion.js";
import { genWorld as oldGenWorld } from "../../../engine/world/gen.js";
import { ANIMALS, MAX_ANIMALS, spawnAnimals } from "../../src/rules/animals.ts";
import { SPENT_MSG, STOCKS, stockAvailable, stockSpent } from "../../src/rules/entities.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { hashState } from "../../src/sim/hash.ts";
import { nextFloat } from "../../src/sim/rng.ts";
import type { EntityState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function animalsOf(state: SimState): EntityState[] {
  return state.entities.filter((e) => e.kind === "animal");
}

function findAnimal(state: SimState, species: string): EntityState {
  const found = animalsOf(state).find((e) => e.species === species);
  assert.ok(found, `seed has a ${species}`);
  return found;
}

// An rng state whose next draw is tiny, so the next success roll
// lands however poor the odds.
function luckyRng(): number {
  for (let seed = 1; seed < 100000; seed++) {
    const holder = { rng: seed };
    if (nextFloat(holder) < 0.02) return seed;
  }
  throw new Error("no lucky seed");
}

// Freeze every animal grazing so no rng draws happen between the
// order and the effect roll (fleeing itself draws nothing).
function freezeAnimals(state: SimState): void {
  for (const animal of animalsOf(state)) {
    animal.animalMode = "graze";
    animal.modeSteps = 100000;
  }
}

function actOn(state: SimState, action: string, target: EntityState): void {
  const hero = state.actors[0];
  assert.ok(hero);
  hero.x = target.x;
  hero.y = target.y;
  freezeAnimals(state);
  state.rng = luckyRng();
  step(state, [{ kind: "doAction", actor: hero.id, action, target: target.id }]);
  // Bound above the longest retuned duration (hunt 36s = 720 steps).
  for (let i = 0; i < 2000 && hero.action; i++) {
    freezeAnimals(state); // flee expiry would draw rng; keep the roll lucky
    step(state, []);
  }
  assert.equal(hero.action, null, `${action} completed`);
}

test("S3-T2 equality: species table and spawn spots match the old engine", () => {
  for (const [kind, def] of Object.entries(ANIMALS)) {
    const old = OLD_ANIMALS[kind];
    assert.ok(old, kind);
    assert.deepEqual([...def.homes], old.homes, kind);
    assert.equal(def.spots, old.spots, kind);
    assert.equal(def.hunt, old.hunt, kind);
    assert.equal(def.meat, old.meat, kind);
    assert.equal(def.hide, old.hide, kind);
    assert.equal(def.sign, old.sign, kind);
  }
  for (const seed of [1, 2, 3, 7, 13, 42, 99, 777, 2024, 31337]) {
    const oldWorld = oldGenWorld(seed);
    const expected = oldAnimals({ seed, rows: oldWorld.rows });
    const state = createState(seed);
    const mine = spawnAnimals(state.world, seed).map((a) => ({ x: a.tileX, y: a.tileY, kind: a.kind }));
    assert.deepEqual(mine, expected, `seed ${seed}`);
    // Entities in state carry the same spots, capped for perf.
    const entities = animalsOf(state);
    assert.equal(entities.length, expected.length, `seed ${seed}`);
    assert.ok(entities.length <= MAX_ANIMALS);
    assert.ok(entities.length >= 15, `seed ${seed} animals ${entities.length}`);
  }
});

test("depletion stocks: old caps and messages, regrowth retuned S3-T6", () => {
  // Capacities and spent messages still match the old table; the
  // regrowth of the four food/wood acts doubled in S3-T6 (12.3), so
  // a worked-out patch sends the gatherer walking.
  for (const [act, old] of Object.entries(OLD_STOCKS)) {
    assert.equal(STOCKS[act]?.cap, old.cap, act);
    const doubled = ["forage", "chop", "fish", "hunt"].includes(act);
    assert.equal(STOCKS[act]?.back, doubled ? old.back * 2 : old.back, act);
  }
  assert.deepEqual(SPENT_MSG, OLD_SPENT);
});

test("animals wander deterministically and flee a close hero", () => {
  const a = createState(7);
  const b = createState(7);
  for (let i = 0; i < 3000; i++) {
    step(a, []);
    step(b, []);
  }
  assert.equal(hashState(a), hashState(b));
  const moved = animalsOf(a).some(
    (e) => Math.hypot(e.x - e.homeX, e.y - e.homeY) > 0.05,
  );
  assert.ok(moved, "some animal wandered from home");

  const state = createState(7);
  const deer = findAnimal(state, "deer");
  const hero = state.actors[0];
  assert.ok(hero);
  deer.animalMode = "graze";
  deer.modeSteps = 100000;
  hero.x = deer.x + 1;
  hero.y = deer.y;
  const before = Math.hypot(deer.x - hero.x, deer.y - hero.y);
  step(state, []);
  assert.equal(deer.animalMode, "flee");
  for (let i = 0; i < 20; i++) step(state, []);
  const after = Math.hypot(deer.x - hero.x, deer.y - hero.y);
  assert.ok(after > before + 0.5, `deer fled ${before} -> ${after}`);
});

test("hunt yields are per species: deer meat+hide, turtle meat+shell, bird meat+feathers", () => {
  for (const [species, extra] of [["deer", "hides"], ["turtle", "shell"], ["bird", "feathers"]] as const) {
    const state = createState(7);
    const prey = findAnimal(state, species);
    actOn(state, "hunt", prey);
    const hero = state.actors[0];
    assert.ok(hero);
    assert.ok((hero.inv.meat ?? 0) >= 1, `${species} meat ${hero.inv.meat}`);
    assert.ok((hero.inv[extra] ?? 0) >= 1, `${species} ${extra} ${hero.inv[extra]}`);
    // The hunt stock was drawn on.
    const stock = prey.stocks.hunt;
    assert.ok(stock && stockAvailable(stock, "hunt", state.step) < 3);
  }
});

test("crabs are foraged and shoals are fished, not hunted", () => {
  const crabState = createState(7);
  const crab = findAnimal(crabState, "crab");
  actOn(crabState, "forage", crab);
  assert.ok((crabState.actors[0]?.inv.crab ?? 0) >= 1);

  const fishState = createState(7);
  const shoal = findAnimal(fishState, "fish");
  const hero = fishState.actors[0];
  assert.ok(hero);
  // Stand on the bank beside the shoal, within fish reach.
  hero.x = shoal.x;
  hero.y = shoal.y;
  freezeAnimals(fishState);
  fishState.rng = luckyRng();
  step(fishState, [{ kind: "doAction", actor: hero.id, action: "fish", target: shoal.id }]);
  for (let i = 0; i < 600 && hero.action; i++) {
    freezeAnimals(fishState);
    step(fishState, []);
  }
  assert.ok((hero.inv.fish ?? 0) >= 1);

  // Hunting a crab is refused by validation.
  const state = createState(7);
  const crab2 = findAnimal(state, "crab");
  const hero2 = state.actors[0];
  assert.ok(hero2);
  hero2.x = crab2.x;
  hero2.y = crab2.y;
  const events = step(state, [{ kind: "doAction", actor: hero2.id, action: "hunt", target: crab2.id }]);
  assert.ok(events.some((e) => e.type === "commandRejected"));
});

test("depletion: spent prey is gone until regrowth brings a whole unit back", () => {
  const state = createState(7);
  const deer = findAnimal(state, "deer");
  const stock = deer.stocks.hunt;
  assert.ok(stock);
  stock.left = 1; // last whole unit
  stock.atStep = state.step;
  actOn(state, "hunt", deer);
  assert.equal(deer.animalMode, "gone");
  assert.ok(stockSpent(stock, "hunt", state.step));
  // Hunt stock regrows one unit per STOCKS.hunt.back old ticks
  // (48 since S3-T6, double the old 24).
  const backSteps = (STOCKS.hunt?.back ?? 0) * STEPS_PER_OLD_TICK;
  state.step += backSteps - STEPS_PER_OLD_TICK;
  step(state, []);
  assert.equal(deer.animalMode, "gone", "still gone a tick early");
  state.step += STEPS_PER_OLD_TICK;
  step(state, []);
  assert.notEqual(deer.animalMode, "gone", "back after a regrowth interval");
  assert.equal(deer.x, deer.homeX);
});

test("tap-to-hunt chases a fleeing animal instead of failing at its old spot", () => {
  const state = createState(7);
  const deer = findAnimal(state, "deer");
  const hero = state.actors[0];
  assert.ok(hero);
  hero.x = deer.x + 6;
  hero.y = deer.y;
  // Keep the hero fed/warm for the chase.
  hero.needs.energy = 100;
  step(state, [{ kind: "interact", actor: hero.id, target: deer.id }]);
  let started = false;
  for (let i = 0; i < 4000 && !started; i++) {
    const events = step(state, []);
    if (events.some((e) => e.type === "actionStarted" && e.action === "hunt")) started = true;
    if (events.some((e) => e.type === "interactFailed")) break;
  }
  assert.ok(started, "hunt action started after the chase");
});
