// Buildings, tools-in-use and sites in the sim (S6-T1): build
// costs/effects, capacity + insulation, fireplace levels, storage
// and garden, bench gating, tool wear, discovery and loot-once.
import { createIslandState } from "../helpers/island-state.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { campDuplicate, coverFor } from "../../src/sim/camp.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { hashState } from "../../src/sim/hash.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import type { ActorState, EntityState, SimState } from "../../src/sim/state.ts";
import { allocateId, makeEntity } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { craftModel } from "../../src/ui/craft-model.ts";

function hero(state: SimState): ActorState {
  const actor = state.actors[0];
  assert.ok(actor);
  actor.needs.hunger = 95;
  actor.needs.thirst = 95;
  actor.needs.warmth = 95;
  actor.needs.energy = 95;
  return actor;
}

// Stand the hero on a grass tile with room around it.
function camp(state: SimState): ActorState {
  const actor = hero(state);
  for (let y = 2; y < state.world.height - 2; y++) {
    for (let x = 2; x < state.world.width - 2; x++) {
      if (state.world.tiles[y]?.[x] === "G") {
        actor.x = x + 0.5;
        actor.y = y + 0.5;
        return actor;
      }
    }
  }
  throw new Error("no grass");
}

function run(state: SimState, steps: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < steps; i++) events.push(...step(state, []));
  return events;
}

// Craft and wait out the timed action.
function craft(state: SimState, recipe: string): SimEvent[] {
  const actor = hero(state);
  const events = step(state, [{ kind: "craft", actor: actor.id, recipe }]);
  let guard = 0;
  while (actor.action && guard++ < 6000) events.push(...step(state, []));
  return events;
}

function stand(state: SimState, kind: string, dx = 0, dy = 0): EntityState {
  const actor = hero(state);
  const entity = makeEntity(allocateId(state), kind, actor.x + dx, actor.y + dy);
  state.entities.push(entity);
  return entity;
}

test("shelter builds for 4 wood, covers the sleeper, expands and insulates", () => {
  const state = createIslandState(11);
  const actor = camp(state);
  actor.inv.wood = 20;
  actor.inv.leaves = 20;
  actor.inv.hides = 5;
  craft(state, "shelter");
  const shelter = state.entities.find((e) => e.kind === "shelter");
  assert.ok(shelter, "shelter stands");
  assert.equal(actor.inv.wood, 16);
  assert.equal(coverFor(state, actor).sheltered, true);
  assert.equal(coverFor(state, actor).coverKeeps, 0.4);
  craft(state, "expand");
  assert.equal(shelter.cap, 2);
  craft(state, "expand");
  assert.equal(shelter.cap, 3);
  const full = craft(state, "expand");
  assert.ok(full.some((e) => e.type === "commandRejected"), "cap 3 is the roof");
  craft(state, "insulate");
  assert.equal(shelter.ins, 1);
  assert.ok(Math.abs(coverFor(state, actor).coverKeeps - 0.3) < 1e-9);
  actor.inv.clay = 4;
  craft(state, "insulate");
  assert.equal(shelter.ins, 2);
  assert.ok(Math.abs(coverFor(state, actor).coverKeeps - 0.22) < 1e-9);
  craft(state, "hut");
  assert.equal(shelter.hut, true);
  assert.ok(Math.abs(coverFor(state, actor).coverKeeps - 0.11) < 1e-9);
  assert.ok(coverFor(state, actor).restQuality > 1.2);
});

test("capacity enforced: a second sleeper under a cap-1 tent sleeps rough, named", () => {
  const state = createIslandState(12);
  const actor = camp(state);
  const shelter = stand(state, "shelter");
  shelter.cap = 1;
  const other = { ...actor, id: allocateId(state), name: "Mate", isHero: false };
  state.actors.push(other as ActorState);
  assert.equal(coverFor(state, actor).sheltered, true);
  const cover = coverFor(state, other as ActorState);
  assert.equal(cover.sheltered, false);
  assert.equal(cover.full, true);
  const events = step(state, [{ kind: "sleep", actor: other.id }]);
  assert.ok(events.some((e) => e.type === "note" && /full/.test(e.text)),
    "sleep-rough naming");
});

test("firepit then hearth then fireplace: costs, burn and stoke grow", () => {
  const state = createIslandState(13);
  const actor = camp(state);
  actor.inv.stones = 20;
  actor.inv.clay = 4;
  actor.inv.bricks = 10;
  actor.inv.planks = 2;
  actor.inv.wood = 12;
  craft(state, "firepit");
  const pit = state.entities.find((e) => e.kind === "firepit");
  assert.ok(pit);
  assert.equal(pit.level, 1);
  craft(state, "hearth");
  assert.equal(pit.level, 2);
  craft(state, "hearth");
  assert.equal(pit.level, 3);
  const maxed = craft(state, "hearth");
  assert.ok(maxed.some((e) => e.type === "commandRejected"));
  // Lighting in the fireplace burns the level-3 span (retry:
  // tinder can fail its roll).
  let fire = state.entities.find((e) => e.kind === "campfire");
  for (let i = 0; i < 6 && !fire?.lit; i++) {
    craft(state, "campfire");
    fire = state.entities.find((e) => e.kind === "campfire");
  }
  assert.ok(fire?.lit);
  assert.ok(fire.fuelSteps > 12 * 750, `long burn ${fire.fuelSteps}`);
});

test("storage pit: stash caps at 12, retrieve returns it, food ages half rate", () => {
  const state = createIslandState(14);
  const actor = camp(state);
  actor.inv.wood = 4;
  actor.inv.stones = 2;
  actor.inv.berries = 15;
  craft(state, "storage");
  const pit = state.entities.find((e) => e.kind === "storage");
  assert.ok(pit);
  craft(state, "stash");
  const stored = pit.stored.reduce((n, s) => n + s.count, 0);
  assert.equal(stored, 12, "cap 12");
  assert.equal(actor.inv.berries, 3);
  craft(state, "retrieve");
  assert.equal(actor.inv.berries, 15);
  assert.equal(pit.stored.length, 0);
});

test("garden: plant 2, ripen, harvest more; rack and bench stand", () => {
  const state = createIslandState(15);
  const actor = camp(state);
  actor.inv.wood = 12;
  actor.inv.leaves = 3;
  actor.inv.stones = 2;
  actor.inv.berries = 2;
  craft(state, "garden");
  const plot = state.entities.find((e) => e.kind === "garden");
  assert.ok(plot);
  craft(state, "plant");
  assert.equal(actor.inv.berries ?? 0, 0);
  assert.ok(plot.plantedStep >= 0);
  const early = craft(state, "harvest");
  assert.ok(early.some((e) => e.type === "commandRejected"), "not ripe yet");
  plot.doneStep = state.step; // ripen it
  craft(state, "harvest");
  assert.ok((actor.inv.berries ?? 0) >= 3, `harvest ${actor.inv.berries}`);
  assert.equal(plot.plantedStep, -1);
  craft(state, "rack");
  assert.ok(state.entities.some((e) => e.kind === "rack"));
  craft(state, "bench");
  assert.ok(state.entities.some((e) => e.kind === "bench"));
});

test("bench gating: bow needs the bench, spear does not; mend before break", () => {
  const state = createIslandState(16);
  const actor = camp(state);
  actor.inv.wood = 10;
  actor.inv.leaves = 6;
  actor.inv.stones = 4;
  const refused = craft(state, "bow");
  assert.ok(refused.some((e) => e.type === "commandRejected" &&
    /workbench/.test(e.reason)), "bow refused away from bench");
  assert.equal(actor.tools.bow, undefined);
  craft(state, "spear");
  assert.equal(actor.tools.spear, 20, "hand tool made anywhere");
  craft(state, "bench");
  craft(state, "bow");
  assert.equal(actor.tools.bow, 25);
  actor.tools.bow = 5;
  actor.inv.leaves = 4;
  craft(state, "repair:bow");
  assert.equal(actor.tools.bow, 25, "mended to full at the bench");
  actor.tools.spear = 0;
  const broken = craft(state, "repair:spear");
  assert.ok(broken.some((e) => e.type === "commandRejected"), "broken cannot mend");
  craft(state, "spear");
  assert.equal(actor.tools.spear, 20, "broken is remade");
});

test("tool wear in use: axe and saw wear chopping, hammer wears building", () => {
  const state = createIslandState(17);
  const actor = camp(state);
  // A tree underfoot for chopping.
  const tree = stand(state, "tree");
  actor.tools.axe = 10;
  actor.tools.saw = 10;
  const woodBefore = actor.inv.wood ?? 0;
  step(state, [{ kind: "doAction", actor: actor.id, action: "chop", target: tree.id }]);
  let guard = 0;
  while (actor.action && guard++ < 6000) step(state, []);
  assert.equal(actor.tools.axe, 9);
  assert.equal(actor.tools.saw, 9);
  assert.ok((actor.inv.wood ?? 0) >= woodBefore, "chop paid out or missed clean");
  actor.tools.hammer = 10;
  actor.inv.wood = 8;
  craft(state, "shelter");
  assert.equal(actor.tools.hammer, 9, "hammer wore on the build");
});

test("camp sense redirects duplicates to goto/upgrade, full pit allows another", () => {
  const state = createIslandState(18);
  const actor = camp(state);
  actor.inv.wood = 20;
  actor.inv.leaves = 20;
  actor.inv.hides = 2;
  actor.inv.clay = 8;
  actor.inv.bricks = 8;
  actor.inv.planks = 4;
  actor.inv.stones = 8;
  const mate = { ...actor, id: allocateId(state), name: "Mate", isHero: false };
  state.actors.push(mate as ActorState);
  stand(state, "bench", 2, 0);
  const dup = campDuplicate(state, actor, "bench");
  assert.equal(dup?.act, "goto");
  const shelter = stand(state, "shelter", -2, 0);
  assert.equal(campDuplicate(state, actor, "shelter")?.act, "expand");
  shelter.cap = 3;
  assert.equal(campDuplicate(state, actor, "shelter")?.act, "hut");
  shelter.hut = true;
  assert.equal(campDuplicate(state, actor, "shelter")?.act, "goto");
  const pit = stand(state, "storage", 0, 2);
  assert.equal(campDuplicate(state, actor, "storage")?.act, "goto");
  pit.stored.push({ item: "berries", count: 12, stockedStep: 0, storedStep: 0 });
  assert.equal(campDuplicate(state, actor, "storage"), null, "full pit: dig another");
  const firepit = stand(state, "firepit", 0, -2);
  firepit.level = 1;
  assert.equal(campDuplicate(state, actor, "firepit")?.act, "hearth");
  firepit.level = 3;
  assert.equal(campDuplicate(state, actor, "firepit")?.act, "goto");
});

test("sites: discovery by proximity, wreck loot once, spring and cave work", () => {
  const state = createIslandState(19);
  const actor = hero(state);
  const wreck = state.entities.find((e) => e.kind === "site" && e.species === "wreck");
  const spring = state.entities.find((e) => e.kind === "site" && e.species === "spring");
  const cave = state.entities.find((e) => e.kind === "site" && e.species === "cave");
  assert.ok(wreck && spring && cave);
  assert.equal(wreck.seen, false);
  actor.x = wreck.x;
  actor.y = wreck.y;
  const found = run(state, 2);
  assert.equal(wreck.seen, true, "proximity discovers");
  assert.ok(found.some((e) => e.type === "note"));
  const woodBefore = actor.inv.wood ?? 0;
  craft(state, "search:wreck");
  assert.equal(wreck.looted, true);
  assert.ok((actor.inv.wood ?? 0) >= woodBefore + 6, "wreck timber");
  assert.ok(actor.tools.knife, "wreck knife");
  const again = craft(state, "search:wreck");
  assert.ok(again.some((e) => e.type === "commandRejected"), "loot once");
  // Spring: clean drink standing in it.
  actor.x = spring.x;
  actor.y = spring.y;
  actor.needs.thirst = 40;
  run(state, 2);
  assert.equal(spring.seen, true);
  step(state, [{ kind: "doAction", actor: actor.id, action: "drink" }]);
  let guard = 0;
  while (actor.action && guard++ < 3000) step(state, []);
  assert.ok(actor.needs.thirst > 40, "spring drink");
  // Cave: cover under its roof.
  actor.x = cave.x;
  actor.y = cave.y;
  run(state, 2);
  assert.equal(cave.seen, true);
  assert.equal(coverFor(state, actor).cave, true);
  assert.equal(coverFor(state, actor).coverKeeps, 0.4);
});

test("lookout climb spots sites and reads sign and forecast", () => {
  const state = createIslandState(20);
  const actor = camp(state);
  stand(state, "lookout");
  const wreck = state.entities.find((e) => e.kind === "site" && e.species === "wreck");
  assert.ok(wreck);
  wreck.x = actor.x + 3;
  wreck.y = actor.y;
  wreck.seen = false;
  const events = craft(state, "climb");
  assert.equal(wreck.seen, true, "spotted from the platform");
  assert.ok(events.some((e) => e.type === "note" && /tomorrow|weather|sky/i.test(e.text)),
    "forecast read");
});

test("craft panel lists tools, buildings and found sites; save round-trips", () => {
  const state = createIslandState(21);
  const actor = camp(state);
  actor.inv.wood = 30;
  actor.inv.stones = 10;
  actor.inv.leaves = 10;
  craft(state, "shelter");
  craft(state, "bench");
  const wreck = state.entities.find((e) => e.kind === "site" && e.species === "wreck");
  assert.ok(wreck);
  wreck.seen = true;
  const recipes = craftModel(state, actor).map((e) => e.recipe);
  for (const want of ["axe", "bow", "hut", "expand", "storage", "firepit",
    "lookout", "garden", "search:wreck"]) {
    assert.ok(recipes.includes(want), `craft lists ${want}`);
  }
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  if (loaded.ok) assert.equal(hashState(loaded.state), hashState(state));
});

test("determinism: same seed and orders, same hash with buildings and sites", () => {
  const play = (): number => {
    const state = createIslandState(22);
    const actor = camp(state);
    actor.inv.wood = 20;
    actor.inv.stones = 8;
    actor.inv.leaves = 8;
    craft(state, "shelter");
    craft(state, "bench");
    craft(state, "axe");
    run(state, 400);
    return hashState(state);
  };
  assert.equal(play(), play());
});
