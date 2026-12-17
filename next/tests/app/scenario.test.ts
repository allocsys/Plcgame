// The ?scenario=walk script (S1-T7): deterministic passable targets and a
// new leg whenever the hero is idle.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createPartyScenario, createWalkScenario, nearestPassable, walkTargets } from "../../src/app/scenario.ts";
import { passable } from "../../src/rules/terrain.ts";
import type { Command } from "../../src/sim/commands.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

type MoveTo = Extract<Command, { kind: "moveTo" }>;

function mustMove(command: Command | null): MoveTo {
  if (!command || command.kind !== "moveTo") throw new Error("expected a moveTo command");
  return command;
}

test("walk targets are passable, spread out and deterministic for a seed", () => {
  const state = createState(7);
  const targets = walkTargets(state);
  assert.ok(targets.length >= 2, `expected several targets, got ${targets.length}`);
  for (const target of targets) {
    assert.ok(passable(state.world, Math.floor(target.x), Math.floor(target.y)), "target is walkable");
  }
  assert.deepEqual(walkTargets(createState(7)), targets);
});

test("nearestPassable finds walkable ground even from the sea", () => {
  const state = createState(3);
  const target = nearestPassable(state, 0, 0);
  if (!target) throw new Error("expected a passable target");
  assert.ok(passable(state.world, Math.floor(target.x), Math.floor(target.y)));
});

test("the scenario issues a leg when idle, waits while walking, then issues the next", () => {
  const state = createState(7);
  const scenario = createWalkScenario(state);
  const first = mustMove(scenario.nextCommand(state));
  step(state, [first]);
  assert.equal(scenario.nextCommand(state), null, "no new leg mid-walk");
  // Walk until the hero arrives and goes idle (bounded), then a new leg.
  for (let n = 0; n < 4000 && state.actors[0]?.order !== null; n++) step(state, []);
  assert.equal(state.actors[0]?.order, null, "hero arrived");
  const second = mustMove(scenario.nextCommand(state));
  assert.ok(second.x !== first.x || second.y !== first.y, "legs alternate targets");
});

test("party scenario: full party, one working, one following, campfire lit", () => {
  const state = createState(7);
  const scenario = createPartyScenario(state);
  assert.equal(state.actors.length, 3);
  assert.deepEqual(state.actors.slice(1).map((a) => a.stance), ["work", "follow"]);
  assert.ok(state.entities.some((e) => e.kind === "campfire" && e.lit));
  const command = scenario.nextCommand(state);
  assert.ok(command && command.kind === "moveTo");
  for (let n = 0; n < 600; n++) step(state, n === 0 && command ? [command] : []);
  // Everyone is alive and the companions have been about something.
  assert.ok(state.actors.every((a) => !a.dead));
});
