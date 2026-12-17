import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createCommandQueue,
  drainCommands,
  enqueueCommand,
} from "../../src/sim/commands.ts";
import {
  DAY_SECONDS,
  MAX_CATCH_UP_STEPS,
  STEP_HZ,
  STEP_MS,
  STEPS_PER_DAY,
} from "../../src/sim/constants.ts";
import { hashState, stableStringify } from "../../src/sim/hash.ts";
import { advanceLoop } from "../../src/sim/loop.ts";
import { nextFloat, nextInt } from "../../src/sim/rng.ts";
import type { SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

test("time constants match plan.md 12.1", () => {
  assert.equal(STEP_HZ, 20);
  assert.equal(STEP_MS, 50);
  assert.equal(DAY_SECONDS, 900);
  assert.equal(STEPS_PER_DAY, 18000);
  assert.equal(STEPS_PER_DAY, DAY_SECONDS * STEP_HZ);
});

test("state skeleton is versioned plain data and JSON round-trips", () => {
  const state = createState(42);
  assert.equal(state.version, 1);
  assert.equal(state.seed, 42);
  assert.equal(state.rng, 42);
  assert.equal(state.step, 0);
  assert.equal(state.players.length, 1);
  assert.equal(state.actors.length, 1);
  assert.equal(state.actors[0]?.id, state.players[0]?.actorId);
  const roundTripped = JSON.parse(JSON.stringify(state)) as SimState;
  assert.deepEqual(roundTripped, state);
  assert.equal(hashState(roundTripped), hashState(state));
});

test("stableStringify sorts keys recursively", () => {
  assert.equal(stableStringify({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}');
  assert.equal(stableStringify([2, { b: 1, a: 0 }]), '[2,{"a":0,"b":1}]');
});

test("PRNG is reproducible from the seed in state", () => {
  const a = createState(987654321);
  const b = createState(987654321);
  const seqA = Array.from({ length: 100 }, () => nextFloat(a));
  const seqB = Array.from({ length: 100 }, () => nextFloat(b));
  assert.deepEqual(seqA, seqB);
  assert.equal(a.rng, b.rng);
  for (const value of seqA) assert.ok(value >= 0 && value < 1);
  const other = createState(987654322);
  assert.notEqual(nextFloat(other), seqA[0]);
});

test("PRNG state survives a JSON round-trip mid-stream", () => {
  const state = createState(7);
  for (let i = 0; i < 10; i++) nextFloat(state);
  const restored = JSON.parse(JSON.stringify(state)) as SimState;
  assert.equal(nextFloat(restored), nextFloat(state));
  assert.equal(nextInt(state, 6) >= 0, true);
});

test("accumulator runs whole steps and reports alpha", () => {
  assert.deepEqual(advanceLoop(0, 0), { steps: 0, alpha: 0, accumulatorMs: 0, droppedMs: 0 });
  const partial = advanceLoop(0, 49);
  assert.equal(partial.steps, 0);
  assert.equal(partial.accumulatorMs, 49);
  assert.ok(Math.abs(partial.alpha - 0.98) < 1e-9);
  const exact = advanceLoop(49, 51);
  assert.equal(exact.steps, 2);
  assert.equal(exact.accumulatorMs, 0);
  assert.equal(exact.alpha, 0);
});

test("accumulator caps catch-up steps and drops excess time", () => {
  const capped = advanceLoop(0, 10000);
  assert.equal(capped.steps, MAX_CATCH_UP_STEPS);
  assert.equal(capped.droppedMs, 10000 - MAX_CATCH_UP_STEPS * STEP_MS);
  assert.equal(capped.accumulatorMs, 0);
  assert.equal(capped.alpha, 0);
  const junk = advanceLoop(Number.NaN, -5);
  assert.equal(junk.steps, 0);
  assert.equal(junk.accumulatorMs, 0);
});

test("command queue is FIFO and drains empty", () => {
  const queue = createCommandQueue();
  enqueueCommand(queue, { kind: "stop", actor: 2 });
  enqueueCommand(queue, { kind: "say", actor: 2, text: "hi" });
  const drained = drainCommands(queue);
  assert.equal(drained.length, 2);
  assert.equal(drained[0]?.kind, "stop");
  assert.equal(drainCommands(queue).length, 0);
});

test("moveTo records a deterministic order and emits an event", () => {
  const state = createState(1);
  const hero = state.players[0]?.actorId ?? 0;
  const spawn = state.actors[0] as { x: number; y: number };
  const target = { x: spawn.x - 1, y: spawn.y };
  const events = step(state, [{ kind: "moveTo", actor: hero, x: target.x, y: target.y }]);
  assert.equal(state.step, 1);
  assert.deepEqual(state.actors[0]?.order, { kind: "moveTo", x: target.x, y: target.y });
  assert.deepEqual(events, [{ type: "orderSet", actor: hero, orderKind: "moveTo" }]);
  const stopEvents = step(state, [{ kind: "stop", actor: hero }]);
  assert.equal(state.actors[0]?.order, null);
  assert.deepEqual(stopEvents, [{ type: "orderCleared", actor: hero }]);
});

test("invalid commands are dropped with an explanatory event, never a crash", () => {
  const state = createState(1);
  const hero = state.players[0]?.actorId ?? 0;
  const spawn = state.actors[0] as { x: number; y: number };
  const target = { x: spawn.x - 1, y: spawn.y };
  step(state, [{ kind: "moveTo", actor: hero, x: target.x, y: target.y }]);
  const events = step(state, [
    { kind: "moveTo", actor: 9999, x: 0, y: 0 },
    { kind: "moveTo", actor: hero, x: Number.NaN, y: 0 },
    { kind: "interact", actor: hero, target: 4242 },
    { kind: "say", actor: hero, text: "" },
  ]);
  assert.equal(events.length, 4);
  for (const event of events) {
    assert.equal(event.type, "commandRejected");
    if (event.type === "commandRejected") assert.ok(event.reason.length > 0);
  }
  // The earlier valid order survives the rejected commands.
  assert.deepEqual(state.actors[0]?.order, { kind: "moveTo", x: target.x, y: target.y });
});
