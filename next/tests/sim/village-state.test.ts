// VILLAGE-2a: a village game builds from genVillage, with the well, the
// mine and the cave known from the start, and the sites work like the
// island's spring and cave.
import assert from "node:assert/strict";
import { test } from "node:test";
import { waterSourceAt } from "../../src/sim/context.ts";
import { hashState } from "../../src/sim/hash.ts";
import { parseSave, serializeSave } from "../../src/sim/save.ts";
import { startHeroAutonomy } from "../../src/sim/party-decide.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createVillageState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";
import { STEPS_PER_DAY } from "../../src/rules/time-scale.ts";

const site = (state: SimState, species: string) =>
  state.entities.find((e) => e.kind === "site" && e.species === species);

test("village state: 40x40 world, hero at his door, well, mine and cave known", () => {
  const state = createVillageState(5);
  assert.equal(state.world.width, 40);
  assert.equal(state.world.height, 40);
  const hero = state.actors[0] as ActorState;
  assert.equal(Math.floor(hero.x), state.world.start[0]);
  assert.equal(Math.floor(hero.y), state.world.start[1]);
  for (const species of ["well", "mine", "cave"]) {
    const e = site(state, species);
    assert.ok(e, `${species} exists`);
    assert.equal(e.seen, true, `${species} known from the start`);
    assert.equal(state.world.tiles[Math.floor(e.y)]?.[Math.floor(e.x)], { well: "S", mine: "R", cave: "H" }[species]);
  }
  assert.equal(state.entities.filter((e) => e.kind === "site").length, 3);
  assert.ok(site(state, "mine")?.stocks.gather, "the mine has stones to gather");
  assert.ok(site(state, "cave")?.stocks.gather);
  assert.equal(site(state, "well")?.stocks.gather, undefined);
});

test("village state: same seed, same state hash; save round-trips", () => {
  assert.equal(hashState(createVillageState(9)), hashState(createVillageState(9)));
  assert.notEqual(hashState(createVillageState(9)), hashState(createVillageState(10)));
  const state = createVillageState(9);
  const loaded = parseSave(serializeSave(state));
  assert.ok(loaded.ok);
  assert.equal(hashState(loaded.state), hashState(state));
});

test("village state: the well is clean water that never runs dry", () => {
  const state = createVillageState(5);
  const hero = state.actors[0] as ActorState;
  const well = site(state, "well");
  assert.ok(well);
  const src = waterSourceAt(state, hero, well.id);
  assert.equal(src?.kind, "spring");
  hero.x = well.x;
  hero.y = well.y;
  assert.equal(waterSourceAt(state, hero, null)?.kind, "spring");
  hero.needs.thirst = 30;
  step(state, [{ kind: "doAction", actor: hero.id, action: "drink" }]);
  for (let i = 0; i < 3000 && hero.action; i++) step(state, []);
  assert.ok(hero.needs.thirst > 30, "drank at the well");
});

test("village state: searching the mine gathers stones", () => {
  const state = createVillageState(5);
  const hero = state.actors[0] as ActorState;
  hero.needs.hunger = hero.needs.thirst = hero.needs.warmth = hero.needs.energy = 95;
  const mine = site(state, "mine");
  assert.ok(mine);
  hero.x = mine.x;
  hero.y = mine.y;
  hero.torchUntilStep = state.step + 100000; // safe light: no fall in the dark
  const before = hero.inv.stones ?? 0;
  step(state, [{ kind: "craft", actor: hero.id, recipe: "search:mine" }]);
  for (let i = 0; i < 6000 && hero.action; i++) step(state, []);
  assert.ok((hero.inv.stones ?? 0) >= before + 2, "stones from the mine");
});

test("village state: nudge-free, the household hero lives through three days on three seeds", () => {
  for (const seed of [3, 17, 42]) {
    const state = createVillageState(seed);
    startHeroAutonomy(state);
    for (let n = 0; n < 3 * STEPS_PER_DAY; n++) step(state, []);
    const hero = state.actors[0] as ActorState;
    assert.equal(hero.dead, false, `seed ${seed}: the hero lives (${hero.deathCause})`);
  }
});
