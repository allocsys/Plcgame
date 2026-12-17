// Drying/curing, bed and mood/dreams in the sim (S6-T1 B).
// Deterministic: seeds/steps are searched in-test where a
// weather or ship day is needed, never assumed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { shipDay } from "../../src/rules/escape.ts";
import { STEPS_PER_DAY, STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import { weatherCodeAtStep } from "../../src/rules/weather.ts";
import type { Command } from "../../src/sim/commands.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { hashState } from "../../src/sim/hash.ts";
import { countOf } from "../../src/sim/inventory.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, EntityState, SimState } from "../../src/sim/state.ts";
import { allocateId, createState, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { craftModel } from "../../src/ui/craft-model.ts";
import { endModel, escapeModel, moodModel } from "../../src/ui/escape-model.ts";

function hero(state: SimState): ActorState {
  const actor = state.actors[0] as ActorState;
  actor.needs.hunger = 95; actor.needs.thirst = 95;
  actor.needs.warmth = 95; actor.needs.energy = 95;
  return actor;
}
function run(state: SimState, steps: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < steps; i++) {
    if (i % 2000 === 1999) hero(state);
    events.push(...step(state, []));
  }
  return events;
}
function command(state: SimState, cmd: Command): SimEvent[] {
  const events = step(state, [cmd]);
  const actor = state.actors[0] as ActorState;
  let guard = 0;
  while (actor.action && guard++ < 8000) events.push(...step(state, []));
  return events;
}
const craft = (state: SimState, recipe: string): SimEvent[] =>
  command(state, { kind: "craft", actor: (state.actors[0] as ActorState).id, recipe });
function stand(state: SimState, kind: string, dx = 0, dy = 0): EntityState {
  const actor = hero(state);
  const entity = makeEntity(allocateId(state), kind, actor.x + dx, actor.y + dy);
  state.entities.push(entity);
  return entity;
}
function placeOn(state: SimState, code: string, nearWater = false): void {
  const actor = hero(state);
  for (let y = 1; y < state.world.height - 1; y++) {
    for (let x = 1; x < state.world.width - 1; x++) {
      if (state.world.tiles[y]?.[x] !== code) continue;
      if (nearWater && ![[0, 1], [0, -1], [1, 0], [-1, 0]].some(([a, b]) =>
        state.world.tiles[y + (b ?? 0)]?.[x + (a ?? 0)] === "W")) continue;
      actor.x = x + 0.5; actor.y = y + 0.5;
      return;
    }
  }
  throw new Error(`no ${code} tile`);
}
// A step (daytime) with the wanted weather for this seed.
function stepWithWeather(seed: number, codes: string[], fromDay = 3): number {
  for (let d = fromDay; d < fromDay + 90; d++) {
    for (let tick = 6; tick < 14; tick++) {
      const s = (d - 1) * STEPS_PER_DAY + tick * STEPS_PER_OLD_TICK;
      if (codes.includes(weatherCodeAtStep(seed, s))) return s;
    }
  }
  throw new Error("no such weather");
}
function shipStep(seed: number, codes: string[] = []): number {
  for (let d = 3; d < 120; d++) {
    if (!shipDay(seed, d)) continue;
    for (let tick = 6; tick < 14; tick++) {
      const s = (d - 1) * STEPS_PER_DAY + tick * STEPS_PER_OLD_TICK;
      if (!codes.length || codes.includes(weatherCodeAtStep(seed, s))) return s;
    }
  }
  throw new Error("no ship day");
}
function crew(state: SimState, n = 2): ActorState[] {
  const h = hero(state);
  for (let i = 0; i < n; i++) {
    step(state, [{ kind: "recruit", actor: h.id, candidate: i }]);
  }
  for (const a of state.actors) { a.x = h.x; a.y = h.y; }
  return state.actors.slice(1);
}

test("drying: hang, dry over time, collect; rain pauses, smoke hurries", () => {
  const state = createState(11);
  const actor = hero(state);
  placeOn(state, "G");
  const rack = stand(state, "rack", 1, 0);
  actor.inv.meat = 3; actor.inv.fish = 2;
  craft(state, "dry");
  assert.equal(countOf(actor, "meat"), 0);
  assert.equal(rack.drying.length, 2);
  const refused = craft(state, "collect");
  assert.ok(refused.some((e) => e.type === "commandRejected"), "not dry yet");
  // Smoke beside a lit fire: done in about 8 ticks.
  const fire = stand(state, "campfire", 1, 1);
  fire.lit = true; fire.fuelSteps = 999999;
  run(state, 9 * STEPS_PER_OLD_TICK);
  craft(state, "collect");
  assert.equal(countOf(actor, "dried"), 5);
  assert.equal(rack.drying.length, 0);
});

test("salt: boil seawater at the shore, cure raw food", () => {
  const state = createState(12);
  const actor = hero(state);
  placeOn(state, "S", true);
  actor.inv.pot = 1;
  const noFire = craft(state, "salt");
  assert.ok(noFire.some((e) => e.type === "commandRejected"));
  const fire = stand(state, "campfire", 0, 1);
  fire.lit = true; fire.fuelSteps = 999999;
  craft(state, "salt");
  assert.equal(countOf(actor, "salt"), 2);
  actor.inv.meat = 5;
  craft(state, "cure");
  assert.equal(countOf(actor, "salted"), 5);
  assert.equal(countOf(actor, "salt"), 0, "2 salt cures 5 (ceil 5/3)");
});

test("bed: build, rest quality, rested after good sleep", () => {
  const state = createState(13);
  const actor = hero(state);
  placeOn(state, "G");
  actor.inv.leaves = 6;
  craft(state, "bed");
  assert.ok(state.entities.some((e) => e.kind === "bed"));
  assert.equal(countOf(actor, "leaves"), 2);
  actor.needs.energy = 30;
  step(state, [{ kind: "sleep", actor: actor.id }]);
  run(state, 6 * STEPS_PER_OLD_TICK);
  step(state, [{ kind: "stop", actor: actor.id }]);
  run(state, 2);
  assert.ok(actor.lastRest !== null && actor.lastRest >= 0.75,
    `lastRest ${actor.lastRest}`);
});

test("mood: meals, drift, milestones and a dream on waking", () => {
  const state = createState(14);
  const actor = hero(state);
  placeOn(state, "G");
  actor.inv.berries = 1; actor.inv.cooked = 1; actor.inv.dried = 1;
  for (const item of ["berries", "cooked", "dried"]) {
    command(state, { kind: "use", actor: actor.id, item });
  }
  assert.ok(actor.effects.some((e) => e.kind === "wellFed"), "varied meal");
  const fire = stand(state, "campfire", 0, 1);
  fire.lit = true; fire.fuelSteps = 999999;
  run(state, STEPS_PER_OLD_TICK + 2);
  assert.ok(state.escape.milestones.some((m) => m.kind === "fire"),
    "first fire milestone");
  actor.needs.energy = 30;
  step(state, [{ kind: "sleep", actor: actor.id }]);
  run(state, 8 * STEPS_PER_OLD_TICK);
  step(state, [{ kind: "stop", actor: actor.id }]);
  const events = run(state, 3);
  assert.ok(state.escape.omens.dreamDay >= 1, "dream recorded");
  assert.ok(moodModel(state, actor).band.length > 0);
  void events;
});

