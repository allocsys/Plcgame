// Hunt reach (todos #3, #4): a kill needs the prey within arm's length
// when the roll resolves, prey being hunted holds still, a hunt is a
// short stalk rather than 36 s of standing, and a bow shoots from range.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BOW_RANGE, BOW_RANGE_MAX_BONUS, HUNT_STALK_RANGE, bowRangeFor } from "../../src/rules/entities.ts";
import { nextFloat } from "../../src/sim/rng.ts";
import type { EntityState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function deerOf(state: SimState): EntityState {
  const found = state.entities.find((e) => e.kind === "animal" && e.species === "deer");
  assert.ok(found, "seed 7 has a deer");
  return found;
}

// An rng state whose next draw is tiny, so a roll in reach lands.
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

function runOut(state: SimState): void {
  const hero = state.actors[0];
  assert.ok(hero);
  for (let i = 0; i < 2000 && hero.action; i++) {
    calm(state);
    step(state, []);
  }
  assert.equal(hero.action, null, "hunt completed");
}

test("a hunt lasts about twelve seconds, not thirty-six", () => {
  const state = createState(7);
  const deer = deerOf(state);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.x = deer.x;
  hero.y = deer.y;
  calm(state);
  const events = step(state, [{ kind: "doAction", actor: hero.id, action: "hunt", target: deer.id }]);
  const started = events.find((e) => e.type === "actionStarted" && e.action === "hunt");
  assert.ok(started && started.type === "actionStarted", "hunt started");
  assert.ok(started.totalSteps <= 12 * 20 * 2, `hunt steps ${started.totalSteps}`);
  assert.ok(started.totalSteps >= 1);
});

test("prey that has slipped away by the roll is a miss, not a remote kill", () => {
  const state = createState(7);
  const deer = deerOf(state);
  const hero = state.actors[0];
  assert.ok(hero);
  hero.x = deer.x;
  hero.y = deer.y;
  calm(state);
  state.rng = luckyRng();
  step(state, [{ kind: "doAction", actor: hero.id, action: "hunt", target: deer.id }]);
  deer.x += HUNT_STALK_RANGE + 2; // far past stalking range mid-hunt
  runOut(state);
  assert.equal(hero.inv.meat ?? 0, 0, "no meat from a far-off deer");
  assert.equal(deer.animalMode, "flee", "the deer bolts");
});

test("prey being hunted holds still instead of bolting", () => {
  const state = createState(7);
  const deer = deerOf(state);
  const hero = state.actors[0];
  assert.ok(hero);
  calm(state);
  hero.x = deer.x + 0.5;
  hero.y = deer.y;
  step(state, [{ kind: "doAction", actor: hero.id, action: "hunt", target: deer.id }]);
  const { x, y } = deer;
  for (let i = 0; i < 40; i++) step(state, []);
  assert.notEqual(deer.animalMode, "flee");
  assert.equal(deer.x, x);
  assert.equal(deer.y, y);
});

test("bow range grows with hunting level, capped (todo #20)", () => {
  assert.equal(bowRangeFor(0), BOW_RANGE);
  assert.ok(bowRangeFor(4) > bowRangeFor(0));
  assert.equal(bowRangeFor(99), BOW_RANGE + BOW_RANGE_MAX_BONUS);
});

test("a skilled archer starts the shot from further out than a novice", () => {
  const startsAt = (huntingXp: number): boolean => {
    const state = createState(7);
    const deer = deerOf(state);
    const hero = state.actors[0];
    assert.ok(hero);
    hero.x = deer.x + BOW_RANGE + 1.5;
    hero.y = deer.y;
    hero.tools.bow = 5;
    hero.inv.arrows = 2;
    hero.skillXp.hunting = huntingXp;
    calm(state);
    const events = step(state, [{ kind: "doAction", actor: hero.id, action: "hunt", target: deer.id }]);
    return !events.some((e) => e.type === "commandRejected");
  };
  assert.equal(startsAt(0), false, "a novice is out of range at 5.5 tiles");
  assert.equal(startsAt(640), true, "level 8 reaches 6 tiles");
});

test("a bow hunts from range; without one the same distance is out of reach", () => {
  const farAway = (bow: boolean): { state: SimState; deer: EntityState; rejected: boolean } => {
    const state = createState(7);
    const deer = deerOf(state);
    const hero = state.actors[0];
    assert.ok(hero);
    hero.x = deer.x + (bow ? BOW_RANGE - 0.5 : HUNT_STALK_RANGE + 0.5);
    hero.y = deer.y;
    if (bow) {
      hero.tools.bow = 5;
      hero.inv.arrows = 2;
    }
    calm(state);
    state.rng = luckyRng();
    const events = step(state, [{ kind: "doAction", actor: hero.id, action: "hunt", target: deer.id }]);
    return { state, deer, rejected: events.some((e) => e.type === "commandRejected") };
  };
  assert.equal(farAway(false).rejected, true, "no bow: beyond stalking range");
  const shot = farAway(true);
  assert.equal(shot.rejected, false, "bow: the hunt starts at range");
  runOut(shot.state);
  const hero = shot.state.actors[0];
  assert.ok(hero);
  assert.ok((hero.inv.meat ?? 0) >= 1, "the shot landed");
  assert.equal(hero.inv.arrows, 1, "one arrow spent");
});
