import assert from "node:assert/strict";
import { test } from "node:test";
import { worldDirection } from "../../src/app/controls.ts";
import type { Command } from "../../src/sim/commands.ts";
import type { SimState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { createIslandState } from "../helpers/island-state.ts";

const run = (state: SimState, steps: number, commands: Command[] = []): void => {
  step(state, commands);
  for (let n = 1; n < steps; n++) step(state, []);
};
const steer = (state: SimState, dx: number, dy: number, fast = false): Command =>
  ({ kind: "steer", actor: state.actors[0]!.id, dx, dy, run: fast });
const walked = (fast: boolean, energy = 80): number => {
  const state = createIslandState(7);
  const hero = state.actors[0]!;
  hero.needs.energy = energy;
  const from = { x: hero.x, y: hero.y };
  run(state, 5, [steer(state, 1, 0, fast)]);
  return Math.hypot(hero.x - from.x, hero.y - from.y);
};

test("steer walks until a zero direction stops it", () => {
  const state = createIslandState(7);
  const hero = state.actors[0]!;
  run(state, 5, [steer(state, 1, 0)]);
  assert.equal(hero.order?.kind, "steer");
  run(state, 1, [steer(state, 0, 0)]);
  const at = { x: hero.x, y: hero.y };
  run(state, 5);
  assert.equal(hero.order, null);
  assert.deepEqual({ x: hero.x, y: hero.y }, at);
});

test("running is faster, but not when worn out", () => {
  assert.ok(walked(true) > walked(false));
  assert.equal(walked(true, 5), walked(false, 5));
});

test("a zero steer leaves other orders alone", () => {
  const state = createIslandState(7);
  run(state, 1, [{ kind: "sleep", actor: state.actors[0]!.id }]);
  run(state, 1, [steer(state, 0, 0)]);
  assert.equal(state.actors[0]!.order?.kind, "sleep");
});

test("screen up is world up-left on the iso map", () => {
  const d = worldDirection(0, -1);
  assert.ok(d.dx < 0 && d.dy < 0);
});
