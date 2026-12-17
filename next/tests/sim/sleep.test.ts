// Sleep and the all-asleep speed-up (S2-T8, plan.md 12.16): sleep by
// order until rested, woken by critical need, danger or a new order;
// time scale 8 only while every living character is asleep; the
// scaled accumulator runs more fixed steps, never longer ones, so a
// slept-through run hashes identically to the same steps at 1x.
import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceLoop } from "../../src/sim/loop.ts";
import { hashState } from "../../src/sim/hash.ts";
import { allAsleep, timeScaleFor, wakeForDanger } from "../../src/sim/sleep.ts";
import type { SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function hero(state: SimState) {
  const actor = state.actors[0];
  assert.ok(actor);
  return actor;
}

function run(state: SimState, steps: number) {
  const events = [];
  for (let n = 0; n < steps; n++) events.push(...step(state, []));
  return events;
}

test("sleep order: falls asleep, energy recovers, wakes rested at full", () => {
  const state = createState(42);
  const actor = hero(state);
  actor.needs.energy = 40;
  const events = step(state, [{ kind: "sleep", actor: actor.id }]);
  assert.ok(events.some((e) => e.type === "fellAsleep"));
  assert.equal(actor.asleep, true);
  assert.equal(timeScaleFor(state), 8);
  // Rough ground restores RATE.sleepEnergy * sleepRough per old tick
  // (2 since S3-T6): 60 to go is 30 ticks, 22500 steps, longer when
  // weather bends rest; run past it and expect a rested wake.
  // Hunger/thirst start full enough that
  // no critical need wakes him first.
  actor.needs.hunger = 100;
  actor.needs.thirst = 100;
  actor.needs.warmth = 100;
  const slept = [];
  for (let n = 0; n < 30000 && actor.asleep; n++) slept.push(...step(state, []));
  const woke = slept.find((e) => e.type === "woke");
  assert.ok(woke && woke.type === "woke" && woke.reason === "rested");
  assert.equal(actor.asleep, false);
  assert.equal(actor.order, null);
  assert.ok(actor.needs.energy >= 99);
  assert.equal(timeScaleFor(state), 1);
});

test("a critical need wakes a sleeper", () => {
  const state = createState(42);
  const actor = hero(state);
  actor.needs.energy = 10;
  actor.needs.thirst = 0.5; // half-rate drain empties this within a tick
  step(state, [{ kind: "sleep", actor: actor.id }]);
  const events = run(state, 750);
  const woke = events.find((e) => e.type === "woke");
  assert.ok(woke && woke.type === "woke" && woke.reason === "critical");
  assert.equal(actor.asleep, false);
});

test("danger wakes a sleeper; a new order wakes too", () => {
  const state = createState(42);
  const actor = hero(state);
  step(state, [{ kind: "sleep", actor: actor.id }]);
  const events: Parameters<typeof wakeForDanger>[2] = [];
  assert.equal(wakeForDanger(state, actor.id, events), true);
  assert.ok(events.some((e) => e.type === "woke" && e.reason === "danger"));
  assert.equal(actor.asleep, false);

  step(state, [{ kind: "sleep", actor: actor.id }]);
  const ordered = step(state, [{ kind: "stop", actor: actor.id }]);
  assert.ok(ordered.some((e) => e.type === "woke" && e.reason === "order"));
  assert.equal(actor.asleep, false);
});

test("all-asleep needs every living character; the dead do not block it", () => {
  const state = createState(42);
  const actor = hero(state);
  assert.equal(allAsleep(state), false);
  step(state, [{ kind: "sleep", actor: actor.id }]);
  assert.equal(allAsleep(state), true);
  // A second, awake character (companion-shaped) holds time at 1x.
  const other = { ...actor, id: 999, asleep: false, order: null, dead: false };
  state.actors.push(other);
  assert.equal(allAsleep(state), false);
  assert.equal(timeScaleFor(state), 1);
  other.dead = true;
  assert.equal(allAsleep(state), true);
  actor.dead = true;
  assert.equal(allAsleep(state), false, "nobody living, no speed-up");
});

test("scaled accumulator: 8x steps per frame, cap scales, alpha stays a step fraction", () => {
  // One 16.7ms frame at 8x is 133.6ms of game time: 2 steps, alpha .67.
  const frame = advanceLoop(0, 16.7, 8);
  assert.equal(frame.steps, 2);
  assert.ok(frame.alpha > 0.6 && frame.alpha < 0.75);
  // A whole real second at 8x caps at 5*8 steps, excess dropped.
  const capped = advanceLoop(0, 1000, 8);
  assert.equal(capped.steps, 40);
  assert.ok(capped.droppedMs > 0);
  // Junk scale falls back to 1x.
  assert.equal(advanceLoop(0, 50, Number.NaN).steps, 1);
  assert.equal(advanceLoop(0, 50, 0).steps, 1);
});

test("sleeping through frames hashes the same as the same steps at 1x", () => {
  const slept = createState(7);
  const plain = createState(7);
  for (const state of [slept, plain]) {
    hero(state).needs.energy = 20;
    step(state, [{ kind: "sleep", actor: hero(state).id }]);
  }
  // Drive one through 60fps frames at the live time scale until it
  // wakes rested; count its steps, then run the other plainly.
  let accumulator = 0;
  let steps = 0;
  while (hero(slept).asleep && steps < 40000) {
    const advance = advanceLoop(accumulator, 16.7, timeScaleFor(slept));
    accumulator = advance.accumulatorMs;
    for (let n = 0; n < advance.steps; n++) step(slept, []);
    steps += advance.steps;
  }
  assert.equal(hero(slept).asleep, false, "woke rested");
  run(plain, steps);
  assert.equal(slept.step, plain.step);
  assert.equal(hashState(slept), hashState(plain));
});
