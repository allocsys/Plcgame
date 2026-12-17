import assert from "node:assert/strict";
import { test } from "node:test";
import { STOCKS } from "../../src/rules/entities.ts";
import { FIRE_BURN_STEPS, STOKE_STEPS } from "../../src/rules/fire.ts";
import { ITEMS } from "../../src/rules/items.ts";
import { DRINK_GAIN } from "../../src/rules/needs.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";
import type { Command } from "../../src/sim/commands.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { countOf } from "../../src/sim/inventory.ts";
import type { ActorState, EntityState, SimState } from "../../src/sim/state.ts";
import { createState, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

function hero(state: SimState): ActorState {
  const actor = state.actors[0];
  assert.ok(actor);
  return actor;
}

function run(state: SimState, steps: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < steps; i++) events.push(...step(state, []));
  return events;
}

function command(state: SimState, cmd: Command): SimEvent[] {
  return step(state, [cmd]);
}

// Run an action to completion: step until idle (bound above the
// longest retuned duration, hunt 36s = 720 steps).
function act(state: SimState, action: string, target?: number): SimEvent[] {
  const cmd: Command = target === undefined
    ? { kind: "doAction", actor: hero(state).id, action }
    : { kind: "doAction", actor: hero(state).id, action, target };
  const events = command(state, cmd);
  for (let i = 0; i < 2000 && hero(state).action; i++) events.push(...run(state, 1));
  return events;
}

// Gathering rolls can fail; retry until the pack grows or tries run out.
function actUntilGain(state: SimState, action: string, item: string, target?: number): void {
  const before = countOf(hero(state), item);
  for (let tries = 0; tries < 12; tries++) {
    act(state, action, target);
    if (countOf(hero(state), item) > before) return;
  }
  assert.fail(`${action} never yielded ${item}`);
}

function nearest(state: SimState, kind: string): EntityState {
  const actor = hero(state);
  const found = state.entities
    .filter((e) => e.kind === kind)
    .sort((a, b) => Math.hypot(a.x - actor.x, a.y - actor.y) - Math.hypot(b.x - actor.x, b.y - actor.y))[0];
  assert.ok(found, `no ${kind} entity`);
  return found;
}

function standAt(state: SimState, entity: EntityState): void {
  const actor = hero(state);
  actor.x = entity.x;
  actor.y = entity.y;
}

test("chop yields wood and depletes the tree; regrowth refills it", () => {
  const state = createState(7);
  const tree = nearest(state, "tree");
  standAt(state, tree);
  actUntilGain(state, "chop", "wood", tree.id);
  const wood = countOf(hero(state), "wood");
  assert.ok(wood >= 1 && wood <= 4, `wood ${wood}`); // haul(2) plus luck
  const stock = tree.stocks.chop;
  assert.ok(stock);
  assert.ok(stock.left < 6, "stock depleted");
  // Spend the rest: a spent tree refuses with the old message.
  stock.left = 0;
  stock.atStep = state.step;
  const refused = command(state, { kind: "doAction", actor: hero(state).id, action: "chop", target: tree.id });
  assert.ok(refused.some((e) => e.type === "commandRejected" && e.reason.includes("no loose wood")));
  // A regrowth interval later (32 old ticks since S3-T6) a unit has
  // grown back and chopping works.
  run(state, (STOCKS.chop?.back ?? 0) * STEPS_PER_OLD_TICK);
  actUntilGain(state, "chop", "wood", tree.id);
});

test("forage yields berries and leaves; gather yields stones", () => {
  const state = createState(7);
  const bush = nearest(state, "bush");
  standAt(state, bush);
  actUntilGain(state, "forage", "berries", bush.id);
  assert.ok(countOf(hero(state), "leaves") >= 1);
  const rocks = nearest(state, "rocks");
  standAt(state, rocks);
  actUntilGain(state, "gather", "stones", rocks.id);
  assert.ok(countOf(hero(state), "stones") >= 1);
});

test("craft deducts costs, yields worked goods, and rejects what cannot be paid", () => {
  const state = createState(7);
  const actor = hero(state);
  actor.inv = { bamboo: 1, leaves: 5, clay: 2 };
  const made = command(state, { kind: "craft", actor: actor.id, recipe: "flask" });
  assert.ok(made.some((e) => e.type === "actionStarted" && e.action === "make"));
  run(state, 800); // make/cook durations retuned S3-T6
  assert.equal(countOf(actor, "flask"), 1);
  assert.equal(countOf(actor, "bamboo"), 0);
  assert.equal(countOf(actor, "leaves"), 4);
  // Bricks yield two.
  command(state, { kind: "craft", actor: actor.id, recipe: "bricks" });
  run(state, 800); // make/cook durations retuned S3-T6
  assert.equal(countOf(actor, "bricks"), 2);
  assert.equal(countOf(actor, "clay"), 0);
  // A second flask is refused (one container of a kind), as is an
  // unknown recipe and a bench recipe with no workbench.
  actor.inv.bamboo = 1;
  const again = command(state, { kind: "craft", actor: actor.id, recipe: "flask" });
  assert.ok(again.some((e) => e.type === "commandRejected"));
  const unknown = command(state, { kind: "craft", actor: actor.id, recipe: "spaceship" });
  assert.ok(unknown.some((e) => e.type === "commandRejected"));
  const bench = command(state, { kind: "craft", actor: actor.id, recipe: "arrows" });
  assert.ok(bench.some((e) => e.type === "commandRejected" && e.reason.includes("workbench")));
});

test("eat restores hunger from the actual food, oldest batch first", () => {
  const state = createState(7);
  const actor = hero(state);
  actor.needs.hunger = 20;
  actor.inv = { berries: 2, cooked: 1 };
  actor.stacks = [
    { item: "berries", count: 1, stockedStep: 0 },
    { item: "cooked", count: 1, stockedStep: 0 },
    { item: "berries", count: 1, stockedStep: 10 },
  ];
  // Best food first: cooked before berries (gains retuned S3-T6).
  const cookedGain = ITEMS.cooked?.eat?.gain ?? 0;
  command(state, { kind: "doAction", actor: actor.id, action: "eat" });
  run(state, 200);
  assert.ok(actor.needs.hunger > 20 + cookedGain - 1 && actor.needs.hunger <= 20 + cookedGain,
    String(actor.needs.hunger));
  assert.equal(countOf(actor, "cooked"), 0);
  // A named food eats that food: berries, oldest batch goes.
  const berryGain = ITEMS.berries?.eat?.gain ?? 0;
  const hungerBefore = actor.needs.hunger;
  command(state, { kind: "use", actor: actor.id, item: "berries" });
  run(state, 200);
  assert.ok(actor.needs.hunger > hungerBefore + berryGain - 1 &&
    actor.needs.hunger <= hungerBefore + berryGain, String(actor.needs.hunger));
  assert.equal(countOf(actor, "berries"), 1);
  assert.equal(actor.stacks[0]?.stockedStep, 10);
  // Nothing to eat is refused, not a free meal.
  actor.inv = {};
  actor.stacks = [];
  const refused = command(state, { kind: "doAction", actor: actor.id, action: "eat" });
  assert.ok(refused.some((e) => e.type === "commandRejected"));
});

test("spoilage: berries rot after three days with an event; fresh stock stays", () => {
  const state = createState(7);
  const actor = hero(state);
  actor.inv = { berries: 3 };
  actor.stacks = [
    { item: "berries", count: 2, stockedStep: 0 },
    { item: "berries", count: 1, stockedStep: 72 * STEPS_PER_OLD_TICK - 10 },
  ];
  // Keep the hero alive across three days (mood drain, S6-T1
  // part B, kills an idle hero of thirst before day 3).
  const events: SimEvent[] = [];
  for (let i = 0; i < 72 * STEPS_PER_OLD_TICK + 1; i++) {
    if (i % 1000 === 0) {
      actor.needs.hunger = 95; actor.needs.thirst = 95;
      actor.needs.warmth = 95; actor.needs.energy = 95;
    }
    events.push(...run(state, 1));
  }
  const rotted = events.filter((e) => e.type === "foodRotted");
  assert.equal(rotted.length, 1);
  assert.ok(rotted[0]?.type === "foodRotted" && rotted[0].count === 2);
  assert.equal(countOf(actor, "berries"), 1);
});

test("water: drink from the lake, fill dirty, boil carried water safe", () => {
  const state = createState(7);
  const actor = hero(state);
  const water = nearest(state, "water");
  // Stand on the bank beside it.
  actor.x = water.x;
  actor.y = water.y + 1;
  if (state.world.tiles[Math.floor(actor.y)]?.[Math.floor(actor.x)] === "W") actor.y = water.y - 1;
  actor.needs.thirst = 10;
  act(state, "drink", water.id);
  assert.ok(actor.needs.thirst > 10 + DRINK_GAIN - 2, String(actor.needs.thirst));
  // Fill a flask: lake water is dirty at lake pollution.
  actor.inv = { flask: 1 };
  act(state, "fill", water.id);
  assert.equal(actor.water.dirty, 2);
  assert.equal(actor.water.risk, 0.25);
  // Boiling needs a fire; light one and boil the lot, drinking one.
  actor.inv.wood = 4;
  for (let tries = 0; tries < 8 && !state.entities.some((e) => e.kind === "campfire" && e.lit); tries++) {
    act(state, "fire");
  }
  assert.ok(state.entities.some((e) => e.kind === "campfire" && e.lit), "fire lit");
  actor.needs.thirst = 10;
  act(state, "boil");
  assert.equal(actor.water.dirty, 0);
  assert.equal(actor.water.clean, 1); // boiled two, drank one
  assert.ok(actor.needs.thirst > 10 + DRINK_GAIN - 2);
});

test("cook turns raw food cooked at a fire; a stew recipe combines ingredients", () => {
  const state = createState(7);
  const actor = hero(state);
  actor.inv = { wood: 6, fish: 2, meat: 1, berries: 1 };
  actor.stacks = [
    { item: "fish", count: 2, stockedStep: 0 },
    { item: "meat", count: 1, stockedStep: 0 },
    { item: "berries", count: 1, stockedStep: 0 },
  ];
  // No fire yet: cooking is refused.
  const refused = command(state, { kind: "doAction", actor: actor.id, action: "cook" });
  assert.ok(refused.some((e) => e.type === "commandRejected"));
  for (let tries = 0; tries < 8 && !state.entities.some((e) => e.kind === "campfire" && e.lit); tries++) {
    act(state, "fire");
  }
  command(state, { kind: "craft", actor: actor.id, recipe: "stew" });
  run(state, 800); // make/cook durations retuned S3-T6
  assert.equal(countOf(actor, "stew"), 1);
  assert.equal(countOf(actor, "meat"), 0);
  assert.equal(countOf(actor, "berries"), 0);
  act(state, "cook");
  assert.equal(countOf(actor, "fish"), 0);
  assert.equal(countOf(actor, "cooked"), 2);
});

test("fire burns in real time, stoke extends it, warmth reaches needs, out is an event", () => {
  const state = createState(7);
  const actor = hero(state);
  actor.inv = { wood: 10 };
  for (let tries = 0; tries < 8 && !state.entities.some((e) => e.kind === "campfire" && e.lit); tries++) {
    act(state, "fire");
  }
  const campfire = state.entities.find((e) => e.kind === "campfire");
  assert.ok(campfire?.lit);
  assert.ok(campfire.fuelSteps <= FIRE_BURN_STEPS);
  // A full fire refuses a log; a burnt-down one takes it and gains
  // STOKE_TICKS of fuel, capped.
  const refused = command(state, { kind: "doAction", actor: actor.id, action: "stoke", target: campfire.id });
  assert.ok(refused.some((e) => e.type === "commandRejected" && e.reason.includes("burning well")));
  campfire.fuelSteps = 1000; // burnt down, but outlasts the stoke itself
  const woodBefore = countOf(actor, "wood");
  act(state, "stoke", campfire.id);
  assert.equal(countOf(actor, "wood"), woodBefore - 1);
  assert.ok(campfire.fuelSteps > 1000 + STOKE_STEPS - STEPS_PER_OLD_TICK);
  // Warmth: beside the fire at night, warmth rises instead of falling.
  actor.needs.warmth = 50;
  state.step = 12 * STEPS_PER_OLD_TICK; // deep night by the spring clock
  const before = actor.needs.warmth;
  run(state, STEPS_PER_OLD_TICK);
  assert.ok(actor.needs.warmth > before, `${before} -> ${actor.needs.warmth}`);
  // Burning out: event, entity stays to relight.
  campfire.fuelSteps = 3;
  const events = run(state, 10);
  assert.ok(events.some((e) => e.type === "fireOut" && e.entity === campfire.id));
  assert.equal(campfire.lit, false);
  // Relighting reuses the same campfire entity.
  const count = state.entities.filter((e) => e.kind === "campfire").length;
  for (let tries = 0; tries < 8 && !campfire.lit; tries++) act(state, "fire", campfire.id);
  assert.equal(campfire.lit, true);
  assert.equal(state.entities.filter((e) => e.kind === "campfire").length, count);
});

test("use a torch lights carried fire; herbs ease illness", () => {
  const state = createState(7);
  const actor = hero(state);
  actor.inv = { torch: 8, herbs: 1 }; // lighting can fail and waste one
  for (let tries = 0; tries < 8 && actor.torchUntilStep <= state.step; tries++) {
    command(state, { kind: "use", actor: actor.id, item: "torch" });
    run(state, 200); // light is a 7s quick action since S3-T6
  }
  assert.ok(actor.torchUntilStep > state.step);
  actor.illness = 2;
  command(state, { kind: "use", actor: actor.id, item: "herbs" });
  run(state, 500); // treat is a 20s short action since S3-T6
  assert.equal(actor.illness, 1);
  assert.equal(countOf(actor, "herbs"), 0);
  // Wood has no direct use.
  const refused = command(state, { kind: "use", actor: actor.id, item: "wood" });
  assert.ok(refused.some((e) => e.type === "commandRejected"));
});

test("ground items can be picked up", () => {
  const state = createState(7);
  const actor = hero(state);
  const bundle = makeEntity(900, "item", actor.x + 0.4, actor.y);
  bundle.item = "wood";
  bundle.count = 3;
  state.entities.push(bundle);
  act(state, "pickup", 900);
  assert.equal(countOf(actor, "wood"), 3);
  assert.ok(!state.entities.some((e) => e.id === 900));
});
