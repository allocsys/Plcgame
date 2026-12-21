// Tools, buildings and sites tables (S6-T1): old values ported,
// substitution payment, cover shares, deterministic site spawns.
import { createIslandState } from "../helpers/island-state.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BUILDINGS, buildMissing, buildPayment, canPayBuild, coverKeeps,
  gardenRate, gardenYield, restQuality, wetChillShare,
  STORE_CAP, STORE_RATE,
} from "../../src/rules/buildings.ts";
import { FIRE_LEVELS, canStokeFuel, stokedFuelSteps } from "../../src/rules/fire.ts";
import { siteSpawns } from "../../src/rules/sites.ts";
import {
  TOOLS, cleanTools, repairCost, toolChanceBonus, toolDurationShare,
  toolNearly, toolPlentyBonus, useTool,
} from "../../src/rules/tools.ts";


test("tool table: old uses, make/repair costs, bench flags", () => {
  assert.deepEqual(Object.keys(TOOLS).sort(), [
    "axe", "bow", "clock", "hammer", "hoe", "ironaxe", "ironknife", "ironpick", "knife", "line", "mortar",
    "needle", "plough", "press", "rod", "saw", "shovel", "spear", "spyglass",
  ]);
  assert.equal(TOOLS.axe?.uses, 30);
  assert.deepEqual(TOOLS.axe?.make, { stones: 2, wood: 1 });
  assert.equal(TOOLS.bow?.bench, true);
  assert.equal(TOOLS.saw?.bench, true);
  assert.equal(TOOLS.spear?.bench, undefined);
  assert.deepEqual(repairCost({ axe: 5 }, "axe"), { stones: 1 });
  assert.equal(repairCost({ axe: 0 }, "axe"), null, "broken cannot mend");
  assert.equal(repairCost({ axe: 30 }, "axe"), null, "unworn needs none");
  assert.equal(repairCost({}, "axe"), null);
});

test("tool wear: useTool counts down, breaks at zero, nearly warns", () => {
  const tools: Record<string, number> = { axe: 9 };
  assert.match(useTool(tools, "axe") ?? "", /nearly worn/);
  assert.equal(tools.axe, 8);
  assert.equal(toolNearly(tools, "axe"), true);
  tools.axe = 1;
  assert.match(useTool(tools, "axe") ?? "", /breaks/);
  assert.equal(tools.axe, 0);
  assert.equal(useTool(tools, "axe"), null);
  assert.deepEqual(cleanTools({ axe: 999, bow: -3, junk: 5, knife: "x" }),
    { axe: 30, bow: 0 });
});

test("tool odds/yield/time effects match the old tables", () => {
  assert.equal(toolChanceBonus({ spear: 9 }, "fish"), 0.15);
  assert.equal(toolChanceBonus({ spear: 9, rod: 9 }, "fish"), 0.25);
  assert.equal(toolChanceBonus({ spear: 9 }, "hunt"), 0.1);
  assert.equal(toolPlentyBonus({ rod: 9 }, "fish"), 0.25);
  assert.equal(toolPlentyBonus({ line: 9 }, "fish"), 0.15);
  assert.equal(toolPlentyBonus({ bow: 9 }, "hunt", 3), 0.15);
  assert.equal(toolPlentyBonus({}, "dig"), -0.2);
  assert.equal(toolDurationShare({ hammer: 9 }, "shelter", 6), 4 / 6);
  assert.equal(toolDurationShare({ hammer: 9, shovel: 9 }, "storage", 6), 3 / 6);
  assert.ok(toolDurationShare({}, "dig", 3) > 1, "bare hands dig slower");
  assert.equal(toolDurationShare({ shovel: 9 }, "dig", 3), 1);
});

test("building table: costs, caps, ground, storage/garden numbers", () => {
  assert.deepEqual(BUILDINGS.shelter?.make, { wood: 4 });
  assert.equal(BUILDINGS.shelter?.max, 6);
  assert.equal(BUILDINGS.rack?.max, 3);
  assert.deepEqual(BUILDINGS.bench?.ground, ["G", "F", "S", "H"]);
  assert.deepEqual(BUILDINGS.hut?.make, { wood: 6, leaves: 4, hides: 1 });
  assert.equal(STORE_CAP, 12);
  assert.equal(STORE_RATE, 0.5);
  assert.ok(gardenRate("rain", "spring") > gardenRate("storm", "winter"));
  assert.equal(gardenYield("autumn"), 5);
  assert.equal(gardenYield("winter"), 3);
  assert.equal(gardenYield("summer"), 6);
});

test("build payment: worked substitutes pay first for raw costs", () => {
  const inv = { planks: 3, wood: 1, bricks: 2, stones: 0, rope: 2, leaves: 0 };
  assert.equal(canPayBuild(inv, { wood: 4 }), true);
  assert.deepEqual(buildPayment(inv, { wood: 4 }), { planks: 3, wood: 1 });
  assert.equal(canPayBuild(inv, { stones: 2, leaves: 2 }), true);
  assert.deepEqual(buildMissing({ wood: 1 }, { wood: 4 }),
    [{ item: "wood", n: 3 }]);
});

test("cover shares: hut/insulation tighten cold, wet and rest", () => {
  assert.equal(coverKeeps({ hut: false, cave: false, ins: 0 }), 0.4);
  assert.equal(coverKeeps({ hut: true, cave: false, ins: 0 }), 0.2);
  assert.equal(coverKeeps({ hut: false, cave: true, ins: 2 }), 0.4);
  assert.ok(Math.abs(coverKeeps({ hut: true, cave: false, ins: 2 }) - 0.11) < 1e-9);
  assert.equal(wetChillShare({ sheltered: false, hut: false, cave: false, ins: 0 }), 1);
  assert.equal(wetChillShare({ sheltered: true, hut: true, cave: false, ins: 2 }), 0.15);
  assert.equal(restQuality({ sheltered: true, hut: true, cave: false, ins: 0 }), 1.15);
  assert.equal(restQuality({ sheltered: true, hut: false, cave: false, ins: 2 }), 1.1);
  assert.equal(restQuality({ sheltered: false, hut: false, cave: false, ins: 0 }), 0.5);
});

test("fireplace levels: burn/drain/stoke and upgrade costs", () => {
  assert.deepEqual(FIRE_LEVELS.map((l) => [l.ticks, l.drainShare, l.stoke]),
    [[8, 1, 4], [12, 0.5, 5], [18, 0.25, 6], [26, 0, 8]]);
  assert.deepEqual(FIRE_LEVELS[2]?.make, { clay: 4, bricks: 2 });
  assert.deepEqual(FIRE_LEVELS[3]?.make, { bricks: 4, stones: 4, planks: 2 });
  assert.ok(stokedFuelSteps(0, 3) > stokedFuelSteps(0, 0));
  assert.equal(canStokeFuel(10_000_000, 3), false);
});

test("site spawns are deterministic and placed on land away from spawn", () => {
  const state = createIslandState(4242);
  const a = siteSpawns(state.world, 4242, state.world.start);
  const b = siteSpawns(state.world, 4242, state.world.start);
  assert.deepEqual(a, b);
  assert.deepEqual(a.map((s) => s.kind).sort(), ["cave", "spring", "wreck"]);
  const [sx, sy] = state.world.start;
  for (const site of a) {
    assert.notEqual(state.world.tiles[site.y]?.[site.x], "W", site.kind);
    assert.ok(Math.abs(site.x - sx) + Math.abs(site.y - sy) >= 3,
      `${site.kind} not on spawn`);
  }
  // State creation stands exactly those sites, unseen.
  const stood = state.entities.filter((e) => e.kind === "site");
  assert.equal(stood.length, 3);
  assert.ok(stood.every((e) => !e.seen && !e.looted));
});
