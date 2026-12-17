import assert from "node:assert/strict";
import { test } from "node:test";
import {
  STOCKS,
  actionsFor,
  defaultActionFor,
  fullStock,
  reachFor,
  spawnEntities,
  stockAvailable,
  stockSpent,
  takeStock,
  thinnedShare,
  tileJitter,
} from "../../src/rules/entities.ts";
import { genWorld } from "../../src/rules/world-gen.ts";
import { STEPS_PER_OLD_TICK } from "../../src/rules/time-scale.ts";

test("entities spawn deterministically from terrain, same seed same things", () => {
  const world = genWorld(42);
  const grid = { width: 24, height: 24, tiles: world.rows };
  const a = spawnEntities(grid);
  const b = spawnEntities(grid);
  assert.deepEqual(a, b);
  const count = (kind: string): number => a.filter((e) => e.kind === kind).length;
  const tiles = world.rows.join("");
  assert.equal(count("tree"), tiles.split("F").length - 1);
  assert.equal(count("rocks"), tiles.split("R").length - 1 + (tiles.split("H").length - 1));
  assert.equal(count("swamp"), tiles.split("M").length - 1);
  assert.ok(count("water") > 0, "shore water exists");
  assert.ok(count("bush") > 0, "berry bushes exist");
  // Every water entity touches land; every bush sits where the static
  // painter draws one (grass with jitter over the bush threshold).
  for (const e of a) {
    const i = Math.floor(e.x);
    const j = Math.floor(e.y);
    assert.equal(e.x, i + 0.5);
    assert.equal(e.y, j + 0.5);
    if (e.kind === "water") {
      const near = [[0, -1], [1, 0], [0, 1], [-1, 0]].some(
        ([dx, dy]) => {
          const code = world.rows[j + (dy ?? 0)]?.[i + (dx ?? 0)];
          return code !== undefined && code !== "W";
        },
      );
      assert.ok(near, `water at ${i},${j} touches land`);
    }
    if (e.kind === "bush") {
      assert.equal(world.rows[j]?.[i], "G");
      assert.ok(tileJitter(i, j) > 0.9);
    }
    if (e.kind === "tree") assert.equal(world.rows[j]?.[i], "F");
  }
});

test("depletion stocks: old caps, regrowth retuned slower in S3-T6", () => {
  assert.deepEqual({ ...STOCKS.forage }, { cap: 4, back: 24 });
  assert.deepEqual({ ...STOCKS.chop }, { cap: 6, back: 32 });
  assert.deepEqual({ ...STOCKS.fish }, { cap: 6, back: 16 });
  assert.deepEqual({ ...STOCKS.gather }, { cap: 6, back: 48 });

  const stock = fullStock("chop");
  assert.equal(stockAvailable(stock, "chop", 0), 6);
  for (let n = 0; n < 6; n++) takeStock(stock, "chop", 0);
  assert.equal(stockAvailable(stock, "chop", 0), 0);
  assert.equal(stockSpent(stock, "chop", 0), true);
  // One unit back every `back` old ticks (32 for chop since S3-T6).
  const back = (STOCKS.chop?.back ?? 0) * STEPS_PER_OLD_TICK;
  assert.equal(stockSpent(stock, "chop", back - 1), true);
  assert.equal(stockAvailable(stock, "chop", back), 1);
  assert.equal(stockSpent(stock, "chop", back), false);
  assert.equal(stockAvailable(stock, "chop", back * 100), 6); // capped
  // Thinning: nothing until half gone, then up to 0.5.
  const half = fullStock("forage");
  takeStock(half, "forage", 0);
  takeStock(half, "forage", 0);
  assert.equal(thinnedShare(half, "forage", 0), 0);
  takeStock(half, "forage", 0);
  assert.equal(thinnedShare(half, "forage", 0), 0.25);
});

test("actionsFor: tap does the obvious, long press lists the others", () => {
  assert.deepEqual(actionsFor("tree").map((a) => a.action), ["chop", "forage", "hunt"]);
  assert.deepEqual(actionsFor("bush").map((a) => a.action), ["forage"]);
  assert.deepEqual(actionsFor("rocks").map((a) => a.action), ["gather"]);
  assert.deepEqual(actionsFor("water").map((a) => a.action), ["drink", "fill", "fish", "dig"]);
  assert.deepEqual(actionsFor("swamp").map((a) => a.action), ["forage", "dig", "drink", "fill"]);
  assert.equal(defaultActionFor("tree"), "chop");
  assert.equal(defaultActionFor("water"), "drink");
  // A dead campfire relights; a lit one cooks when there is raw food,
  // else stokes, and boils when dirty water is carried.
  assert.deepEqual(actionsFor("campfire", { lit: false }).map((a) => a.action), ["fire"]);
  assert.deepEqual(actionsFor("campfire", { lit: true }).map((a) => a.action), ["stoke", "cook"]);
  assert.deepEqual(
    actionsFor("campfire", { lit: true, hasRaw: true }).map((a) => a.action),
    ["cook", "stoke"],
  );
  assert.deepEqual(
    actionsFor("campfire", { lit: true, hasDirtyWater: true }).map((a) => a.action),
    ["stoke", "cook", "boil"],
  );
  assert.deepEqual(actionsFor("item", { item: "wood" }), [
    { action: "pickup", label: "Pick up wood" },
  ]);
  assert.deepEqual(actionsFor("dragon"), []);
  assert.equal(reachFor("water"), 1.6);
  assert.equal(reachFor("tree"), 0.9);
});
