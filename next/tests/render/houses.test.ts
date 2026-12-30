// Home village houses (plan.md 19, HM-1): scenery read from the layout.
import assert from "node:assert/strict";
import { test } from "node:test";
import { groundAt, groundKey, markGround } from "../../src/render/ground-marks.ts";
import { homeHouses, homeScenery, paintBrickHouse, paintChapel, paintHouse, paintPressShed, paintTowerChapel, paintTimberHouse } from "../../src/render/houses.ts";
import { genVillage } from "../../src/rules/village-gen.ts";
import { createState } from "../../src/sim/state.ts";
import type { Ctx } from "../../src/render/paint.ts";
import { createIslandState } from "../helpers/island-state.ts";

test("the home village shows every house of its layout", () => {
  const state = createState(7);
  const made = genVillage(state.seed, state.world.width, state.world.height);
  assert.deepEqual(homeHouses(state), made.layout.houses);
  assert.ok(homeHouses(state).length >= 5);
});

test("another map shows none", () => {
  assert.equal(homeHouses(createIslandState(7)).length, 0);
});

test("both era looks paint", () => {
  const noop = new Proxy({} as Record<string, unknown>, {
    get: (target, prop) => (prop in target ? target[prop as string] : () => undefined),
    set: () => true,
  }) as unknown as Ctx;
  paintHouse(noop, { x: 0, y: 0 }, 1);
  paintTimberHouse(noop, { x: 0, y: 0 }, 1);
  paintChapel(noop, { x: 0, y: 0 }, 1);
  paintBrickHouse(noop, { x: 0, y: 0 }, 1);
  paintTowerChapel(noop, { x: 0, y: 0 }, 1, true);
  paintPressShed(noop, { x: 0, y: 0 }, 1);
});

test("the high medieval village gains a chapel, strips and cobbles", () => {
  for (let seed = 1; seed <= 24; seed++) {
    const state = createState(seed);
    const rows = state.world.tiles;
    markGround(state);
    assert.equal(groundKey(rows), "tilled0"); // worn path, no paving yet
    assert.ok(homeScenery(state).every((plot) => !plot.chapel));
    state.parasite.era.index = 1;
    markGround(state);
    assert.equal(groundKey(rows), "tilled1");
    assert.equal(homeScenery(state).filter((plot) => plot.chapel).length, 1, `seed ${seed}`);
    const { fields, well } = genVillage(seed, state.world.width, state.world.height).layout;
    assert.equal(groundAt(rows, fields[1]!.x + 2, fields[1]!.y + 1), "strip");
    assert.equal(groundAt(rows, well.x + 1, well.y), "cobble");
  }
});

test("the Renaissance paves a road to the dock and shows the clock", () => {
  for (let seed = 1; seed <= 24; seed++) {
    const state = createState(seed);
    const rows = state.world.tiles;
    state.parasite.era.index = 2;
    markGround(state);
    assert.equal(groundKey(rows), "tilled2");
    const { dock } = genVillage(seed, state.world.width, state.world.height).layout;
    assert.equal(groundAt(rows, dock.x, dock.y), "cobble", `seed ${seed}`);
    state.actors[0]!.tools.clock = 1;
    state.actors[0]!.tools.press = 1;
    assert.equal(homeScenery(state).filter((plot) => plot.press).length, 1, `seed ${seed}`);
    assert.equal(homeScenery(state).find((plot) => plot.chapel)?.clock, true);
  }
});
