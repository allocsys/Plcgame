import assert from "node:assert/strict";
import { test } from "node:test";
import { isTerrainCode, passable, tileAt } from "../../src/rules/terrain.ts";
import type { TileGrid } from "../../src/rules/terrain.ts";
import { genVillage, VILLAGE_DEFAULT } from "../../src/rules/village-gen.ts";
import type { GeneratedVillage, Spot } from "../../src/rules/village-gen.ts";

const SEEDS = [0, 1, 2, 3, 7, 13, 42, 99, 123, 777, 2024, 31337, 65535, 100000, 123456789, 987654321, 4294967295, 20261220];
const SIZES: Array<[number, number]> = [
  [40, 40],
  [32, 32],
  [48, 48],
  [48, 32],
];

function gridOf(v: GeneratedVillage): TileGrid {
  return { width: v.rows[0]?.length ?? 0, height: v.rows.length, tiles: v.rows };
}

// Tiles reachable on foot from a tile, four ways, like the sim's pathing.
function reach(v: GeneratedVillage, from: Spot): Set<string> {
  const grid = gridOf(v);
  const seen = new Set<string>([`${from.x},${from.y}`]);
  const todo: Spot[] = [from];
  while (todo.length > 0) {
    const cur = todo.pop() as Spot;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const x = cur.x + dx;
      const y = cur.y + dy;
      const key = `${x},${y}`;
      if (!seen.has(key) && passable(grid, x, y)) {
        seen.add(key);
        todo.push({ x, y });
      }
    }
  }
  return seen;
}

function each(run: (v: GeneratedVillage, label: string) => void): void {
  for (const [w, h] of SIZES) {
    for (const seed of SEEDS) run(genVillage(seed, w, h), `seed ${seed} ${w}x${h}`);
  }
}

test("village: right size, only known terrain codes, clamped sizes", () => {
  each((v, label) => {
    assert.ok(v.rows.length >= 32 && v.rows.length <= 48, label);
    for (const row of v.rows) {
      assert.equal(row.length, v.rows[0]?.length, label);
      for (const ch of row) assert.ok(isTerrainCode(ch), `${label}: bad code ${ch}`);
    }
  });
  assert.equal(genVillage(1).rows.length, VILLAGE_DEFAULT);
  assert.equal(genVillage(1, 10, 99).rows.length, 48);
  assert.equal(genVillage(1, 10, 99).rows[0]?.length, 32);
});

test("village: same seed gives the same village, other seeds differ", () => {
  assert.deepEqual(genVillage(42), genVillage(42));
  assert.notDeepEqual(genVillage(42).rows, genVillage(43).rows);
});

test("village: the start, house doors, well, mine, cave, dock and ford are reachable on foot", () => {
  each((v, label) => {
    const grid = gridOf(v);
    const [sx, sy] = v.start;
    assert.ok(passable(grid, sx, sy), `${label}: start passable`);
    const seen = reach(v, { x: sx, y: sy });
    const l = v.layout;
    const sites: Array<[string, Spot]> = [
      ["well", l.well],
      ["mine", l.mine],
      ["cave", l.cave],
      ["dock", l.dock],
      ["ford", l.ford],
    ];
    l.houses.forEach((o, i) => sites.push([`house ${i}`, { x: o.x, y: o.y + 2 }]));
    for (const [name, s] of sites) {
      assert.ok(passable(grid, s.x, s.y), `${label}: ${name} passable`);
      assert.ok(seen.has(`${s.x},${s.y}`), `${label}: ${name} reachable`);
    }
    // The west bank is only reachable through the ford.
    const bank = { x: l.ford.x - 2, y: l.ford.y };
    assert.ok(seen.has(`${bank.x},${bank.y}`), `${label}: west bank reachable`);
  });
});

test("village: the place tiles have the terrain the design gives them", () => {
  each((v, label) => {
    const grid = gridOf(v);
    const l = v.layout;
    assert.equal(tileAt(grid, l.well.x, l.well.y), "S", `${label}: well on the yard`);
    assert.equal(tileAt(grid, l.mine.x, l.mine.y), "R", `${label}: mine on rocks`);
    assert.equal(tileAt(grid, l.cave.x, l.cave.y), "H", `${label}: cave in the hills`);
    assert.equal(tileAt(grid, l.dock.x, l.dock.y), "S", `${label}: dock on sand`);
    assert.equal(tileAt(grid, l.dock.x - 1, l.dock.y), "W", `${label}: dock touches the river`);
    assert.equal(tileAt(grid, l.ford.x, l.ford.y), "S", `${label}: ford is sand`);
    assert.ok(v.rows.some((r) => r.includes("F")), `${label}: has woods`);
    assert.ok(v.rows.some((r) => r.includes("W")), `${label}: has the river`);
    for (const o of l.houses) {
      for (let dy = 0; dy < o.h; dy++) {
        for (let dx = 0; dx < o.w; dx++) assert.equal(tileAt(grid, o.x + dx, o.y + dy), "S", `${label}: house on yard`);
      }
    }
  });
});

test("village: five to seven houses that do not overlap, apart from the well", () => {
  each((v, label) => {
    const l = v.layout;
    assert.ok(l.houses.length >= 5 && l.houses.length <= 7, `${label}: ${l.houses.length} houses`);
    l.houses.forEach((a, i) => {
      assert.ok(Math.hypot(a.x + 0.5 - l.well.x, a.y + 0.5 - l.well.y) >= 4.5, `${label}: house ${i} off the well`);
      l.houses.forEach((b, j) => {
        if (j > i) assert.ok(Math.abs(a.x - b.x) >= 3 || Math.abs(a.y - b.y) >= 3, `${label}: houses ${i} and ${j} overlap`);
      });
    });
    // The hero's house is the north-most, so the start is its door.
    const hero = l.houses[0];
    assert.ok(hero, label);
    for (const o of l.houses) assert.ok(hero.y <= o.y, `${label}: hero house north-most`);
    assert.deepEqual(v.start, [hero.x, hero.y + 2], label);
  });
});

test("village: sites are apart and the cave is the furthest place from the well", () => {
  each((v, label) => {
    const l = v.layout;
    const far = (s: Spot): number => Math.hypot(s.x - l.well.x, s.y - l.well.y);
    assert.ok(far(l.mine) >= 6, `${label}: mine far enough from the well`);
    assert.ok(Math.hypot(l.mine.x - l.cave.x, l.mine.y - l.cave.y) >= 8, `${label}: mine and cave apart`);
    assert.ok(far(l.cave) > far(l.mine), `${label}: cave further than the mine`);
    for (const o of l.houses) assert.ok(far(l.cave) > far({ x: o.x, y: o.y }), `${label}: cave further than every house`);
  });
});

test("village: fields are grass inside the grid", () => {
  each((v, label) => {
    const grid = gridOf(v);
    assert.equal(v.layout.fields.length, 3, label);
    for (const f of v.layout.fields) {
      for (let y = f.y; y < f.y + f.h; y++) {
        for (let x = f.x; x < f.x + f.w; x++) {
          const code = tileAt(grid, x, y);
          assert.ok(code !== null && code !== "W", `${label}: field tile inside and dry`);
        }
      }
    }
  });
});
