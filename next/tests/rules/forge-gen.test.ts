import assert from "node:assert/strict";
import { test } from "node:test";
import { FORGE_HOMES, genForgeVillage } from "../../src/rules/forge-gen.ts";
import { passable } from "../../src/rules/terrain.ts";
import { genVillage, VILLAGE_MIN } from "../../src/rules/village-gen.ts";

const SEEDS = [0, 1, 2, 3, 7, 13, 42, 99, 123, 777, 2024, 31337, 65535, 4294967295];

test("forge village: small, three homes and a forge, repeatable", () => {
  for (const seed of SEEDS) {
    const v = genForgeVillage(seed);
    assert.equal(v.rows.length, VILLAGE_MIN);
    assert.equal(v.layout.houses.length, FORGE_HOMES);
    assert.deepEqual(v, genForgeVillage(seed));
    assert.notDeepEqual(v.rows, genVillage(seed, VILLAGE_MIN, VILLAGE_MIN).rows);
  }
});

test("forge village: forge, homes, well, mine and dock are reachable on foot", () => {
  for (const seed of SEEDS) {
    const v = genForgeVillage(seed);
    const grid = { width: v.rows[0]?.length ?? 0, height: v.rows.length, tiles: v.rows };
    const [sx, sy] = v.start;
    const seen = new Set([`${sx},${sy}`]);
    const todo: [number, number][] = [[sx, sy]];
    while (todo.length) {
      const [cx, cy] = todo.pop() as [number, number];
      for (const [x, y] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]] as [number, number][]) {
        if (!seen.has(`${x},${y}`) && passable(grid, x, y)) {
          seen.add(`${x},${y}`);
          todo.push([x, y]);
        }
      }
    }
    const l = v.layout;
    const places = [l.well, l.mine, l.dock, ...[...l.houses, l.forge].map((o) => ({ x: o.x, y: o.y + 2 }))];
    for (const s of places) assert.ok(seen.has(`${s.x},${s.y}`), `seed ${seed}: ${s.x},${s.y}`);
  }
});
