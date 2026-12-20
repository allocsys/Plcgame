import assert from "node:assert/strict";
import { test } from "node:test";
import { OLD } from "../old-parity.ts";
import {
  TERRAIN,
  TERRAIN_CODES,
  moveCost,
  passable,
  speedMultiplier,
  tileAt,
} from "../../src/rules/terrain.ts";
import { genWorld } from "../helpers/island-gen.ts";
import { HERO_SPEED } from "../../src/sim/constants.ts";
import type { ActorState } from "../../src/sim/state.ts";
import { createIslandState as createState } from "../helpers/island-state.ts";

// 20 fixed seeds, including edge values the old seeded() has to survive.
const SEEDS = [
  0, 1, 2, 3, 7, 13, 42, 99, 123, 777, 2024, 31337, 65535, 100000, 123456789,
  987654321, 2147483647, 4294967295, 555555555, 20261217,
];

test("S1-T3: same seed gives the same island and start as the old engine (20 seeds)", () => {
  assert.equal(SEEDS.length, 20);
  for (const seed of SEEDS) {
    const expected = OLD.worlds.find((w) => w.seed === seed);
    assert.ok(expected, `fixture world for seed ${seed}`);
    const actual = genWorld(seed);
    assert.deepEqual(actual.rows, expected.rows, `rows differ for seed ${seed}`);
    assert.deepEqual(actual.start, expected.start, `start differs for seed ${seed}`);
    assert.equal(actual.rows.length, 24);
    assert.equal(actual.rows[0]?.length, 24);
  }
});

test("S1-T3: non-default sizes also match the old engine", () => {
  for (const expected of OLD.sizedWorlds) {
    const { seed, w, h } = expected;
    const actual = genWorld(seed, w, h);
    assert.deepEqual(actual.rows, expected.rows, `rows differ for ${seed} ${w}x${h}`);
    assert.deepEqual(actual.start, expected.start);
  }
});

test("terrain table is ported exactly: names, passability, costs", () => {
  assert.deepEqual(Object.keys(TERRAIN).sort(), Object.keys(OLD.terrain).sort());
  for (const code of TERRAIN_CODES) {
    assert.deepEqual(TERRAIN[code], OLD.terrain[code], `terrain ${code} differs`);
  }
  // Old cost 2 ground halves walking speed; cost 1 ground does not slow.
  const grid = { width: 7, height: 1, tiles: ["GFSRWMH"] };
  assert.equal(speedMultiplier(grid, 0, 0), 1);
  assert.equal(speedMultiplier(grid, 2, 0), 1); // sand: cost 1 in the old table
  assert.equal(speedMultiplier(grid, 3, 0), 0.5); // rocks
  assert.equal(speedMultiplier(grid, 5, 0), 0.5); // swamp
  assert.equal(speedMultiplier(grid, 6, 0), 0.5); // hills
  assert.equal(moveCost(grid, 5, 0), 2);
  assert.equal(moveCost(grid, 4, 0), Number.POSITIVE_INFINITY); // water
});

test("passability matches old walkable() on every tile", () => {
  for (const seed of SEEDS.slice(0, 5)) {
    const old = OLD.worlds.find((w) => w.seed === seed);
    assert.ok(old);
    const grid = { width: 24, height: 24, tiles: old.rows };
    // Old walkable(): in bounds and terrain walk flag set.
    const oldWalkable = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < 24 && y < 24 &&
      (OLD.terrain[old.rows[y]?.[x] ?? ""]?.walk ?? false);
    for (let y = -1; y <= 24; y++) {
      for (let x = -1; x <= 24; x++) {
        assert.equal(passable(grid, x, y), oldWalkable(x, y), `seed ${seed} tile ${x},${y}`);
      }
    }
    assert.equal(tileAt(grid, -1, 0), null);
    assert.equal(tileAt(grid, 24, 0), null);
  }
});

test("createState builds the generated island and spawns the hero on the start tile", () => {
  for (const seed of [1, 42, 123456789]) {
    const state = createState(seed);
    const expected = OLD.worlds.find((w) => w.seed === seed);
    assert.ok(expected);
    assert.deepEqual(state.world.tiles, expected.rows);
    assert.deepEqual(state.world.start, expected.start);
    assert.equal(state.world.width, 24);
    assert.equal(state.world.height, 24);
    // Entities spawn from the terrain (S2-T5): trees on forest tiles.
    const forestTiles = expected.rows.join("").split("F").length - 1;
    assert.equal(state.entities.filter((e) => e.kind === "tree").length, forestTiles);
    const hero = state.actors[0] as ActorState;
    assert.equal(hero.x, expected.start[0] + 0.5);
    assert.equal(hero.y, expected.start[1] + 0.5);
    assert.equal(hero.speed, HERO_SPEED);
    assert.equal(hero.speed, 2.0);
    assert.equal(hero.order, null);
    assert.deepEqual(hero.path, []);
    assert.equal(hero.search, null);
    // The spawn tile is walkable ground in the old engine too.
    assert.ok(passable(state.world, expected.start[0], expected.start[1]));
  }
});
