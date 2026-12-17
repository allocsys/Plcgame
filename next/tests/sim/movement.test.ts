import assert from "node:assert/strict";
import { test } from "node:test";
import { passable } from "../../src/rules/terrain.ts";
import {
  ARRIVAL_TOLERANCE,
  INTERACT_REACH,
  PATH_EXPANSION_BUDGET,
} from "../../src/sim/constants.ts";
import type { SimEvent } from "../../src/sim/events.ts";
import { hasLineOfSight } from "../../src/sim/pathfinding.ts";
import type { ActorState, SimState } from "../../src/sim/state.ts";
import { createState } from "../../src/sim/state.ts";
import { step } from "../../src/sim/step.ts";

// A state on a hand-drawn map with the hero at a tile centre, so movement
// behaviour is tested against known ground instead of a generated island.
function stateWith(rows: string[], heroTileX: number, heroTileY: number): SimState {
  const state = createState(1);
  const width = rows[0]?.length ?? 0;
  state.world = {
    width,
    height: rows.length,
    tiles: rows,
    start: [heroTileX, heroTileY],
    stocks: new Array<number>(width * rows.length).fill(0),
  };
  const hero = heroOf(state);
  hero.x = heroTileX + 0.5;
  hero.y = heroTileY + 0.5;
  return state;
}

function heroOf(state: SimState): ActorState {
  const hero = state.actors[0];
  if (!hero) throw new Error("state has no hero");
  return hero;
}

function moveTo(state: SimState, x: number, y: number): SimEvent[] {
  return step(state, [{ kind: "moveTo", actor: heroOf(state).id, x, y }]);
}

// Step with no commands until the hero is idle or the cap hits; returns
// every event seen and asserts the hero never stands on impassable ground.
function runUntilIdle(state: SimState, maxSteps: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < maxSteps && heroOf(state).order !== null; i++) {
    events.push(...step(state, []));
    const hero = heroOf(state);
    assert.ok(
      passable(state.world, Math.floor(hero.x), Math.floor(hero.y)),
      `hero on impassable tile at ${hero.x},${hero.y}`,
    );
  }
  assert.equal(heroOf(state).order, null, "hero never went idle");
  return events;
}

const OPEN = Array.from({ length: 12 }, () => "G".repeat(12));

test("movement constants match plan.md 12.4", () => {
  assert.equal(ARRIVAL_TOLERANCE, 0.1);
  assert.equal(INTERACT_REACH, 0.9);
  assert.equal(PATH_EXPANSION_BUDGET, 2000);
});

test("A* walks around a water wall through the gap and arrives", () => {
  const rows = [
    "GGGGWGGGG",
    "GGGGWGGGG",
    "GGGGWGGGG",
    "GGGGGGGGG",
    "GGGGWGGGG",
  ];
  const state = stateWith(rows, 0, 2);
  const first = moveTo(state, 8.5, 2.5);
  assert.equal(first[0]?.type, "orderSet");
  const events = runUntilIdle(state, 400);
  assert.ok(events.some((e) => e.type === "arrived"));
  assert.ok(!events.some((e) => e.type === "pathFailed"));
  const hero = heroOf(state);
  assert.ok(Math.hypot(hero.x - 8.5, hero.y - 2.5) <= ARRIVAL_TOLERANCE);
  assert.deepEqual(hero.path, []);
  assert.equal(hero.search, null);
});

test("A* routes around slow swamp when the detour is cheaper", () => {
  const rows = ["GGGGGGGGG", "GMMMMMMMG", "GGGGGGGGG"];
  const state = stateWith(rows, 0, 1);
  moveTo(state, 8.5, 1.5);
  const hero = heroOf(state);
  assert.ok(hero.path.length > 0);
  // No smoothed waypoint sits in the swamp, and the walk itself stays dry.
  for (const waypoint of hero.path) {
    assert.notEqual(
      state.world.tiles[Math.floor(waypoint.y)]?.[Math.floor(waypoint.x)],
      "M",
    );
  }
  const events = runUntilIdle(state, 400);
  assert.ok(events.some((e) => e.type === "arrived"));
});

test("smoothing collapses an open-field walk to one straight waypoint", () => {
  const state = stateWith(OPEN, 0, 0);
  moveTo(state, 11.5, 11.5);
  const hero = heroOf(state);
  assert.deepEqual(hero.path, [{ x: 11.5, y: 11.5 }]);
  const events = runUntilIdle(state, 400);
  assert.ok(events.some((e) => e.type === "arrived"));
  assert.ok(Math.abs(hero.facing - Math.PI / 4) < 1e-9);
});

test("smoothed segments never cross impassable tiles", () => {
  const rows = [
    "GGGGGGGG",
    "GGWWWWGG",
    "GGWGGGGG",
    "GGWGGWGG",
    "GGGGGWGG",
    "GGGGGGGG",
  ];
  const state = stateWith(rows, 0, 5);
  const start = { x: heroOf(state).x, y: heroOf(state).y };
  moveTo(state, 7.5, 0.5);
  const hero = heroOf(state);
  assert.ok(hero.path.length >= 2, "path should bend around the water");
  // Densely sample every smoothed segment; no sample may sit in water.
  let from = start;
  for (const waypoint of hero.path) {
    const length = Math.hypot(waypoint.x - from.x, waypoint.y - from.y);
    const samples = Math.max(2, Math.ceil(length / 0.01));
    for (let i = 0; i <= samples; i++) {
      const x = from.x + ((waypoint.x - from.x) * i) / samples;
      const y = from.y + ((waypoint.y - from.y) * i) / samples;
      assert.ok(
        passable(state.world, Math.floor(x), Math.floor(y)),
        `segment crosses impassable tile at ${x},${y}`,
      );
    }
    from = waypoint;
  }
  const events = runUntilIdle(state, 600);
  assert.ok(events.some((e) => e.type === "arrived"));
});

test("line of sight does not clip impassable corners", () => {
  const grid = { width: 2, height: 2, tiles: ["GW", "WG"] };
  assert.equal(hasLineOfSight(grid, 0.5, 0.5, 1.5, 1.5), false);
  const open = { width: 2, height: 2, tiles: ["GG", "WG"] };
  assert.equal(hasLineOfSight(open, 0.5, 0.5, 1.5, 1.5), false);
  const clear = { width: 2, height: 2, tiles: ["GG", "GG"] };
  assert.equal(hasLineOfSight(clear, 0.5, 0.5, 1.5, 1.5), true);
});

test("slow terrain halves walking speed (swamp vs grass)", () => {
  const grass = stateWith(["G".repeat(12), "G".repeat(12), "G".repeat(12)], 0, 1);
  const swamp = stateWith(["M".repeat(12), "M".repeat(12), "M".repeat(12)], 0, 1);
  moveTo(grass, 11.5, 1.5);
  moveTo(swamp, 11.5, 1.5);
  for (let i = 0; i < 19; i++) {
    step(grass, []);
    step(swamp, []);
  }
  // 20 steps at 20 Hz is one second: 2.0 tiles on grass, 1.0 in swamp.
  assert.ok(Math.abs(heroOf(grass).x - 2.5) < 1e-6, `grass x=${heroOf(grass).x}`);
  assert.ok(Math.abs(heroOf(swamp).x - 1.5) < 1e-6, `swamp x=${heroOf(swamp).x}`);
});

test("arrival: walks the distance at hero speed and reports arrived", () => {
  const state = stateWith(OPEN, 0, 0);
  let events = moveTo(state, 3.5, 0.5);
  let steps = 1;
  while (heroOf(state).order !== null && steps < 200) {
    events = step(state, []);
    steps += 1;
  }
  // 3 tiles at 2 tiles/second is 1.5 s, i.e. 30 steps; arrival tolerance
  // may shave the last partial step.
  assert.ok(steps >= 28 && steps <= 31, `arrived after ${steps} steps`);
  assert.ok(events.some((e) => e.type === "arrived"));
  const hero = heroOf(state);
  assert.ok(Math.hypot(hero.x - 3.5, hero.y - 0.5) <= ARRIVAL_TOLERANCE);
  assert.equal(hero.facing, 0);
});

test("arrival tolerance: a target already within reach arrives at once", () => {
  const state = stateWith(OPEN, 4, 4);
  const hero = heroOf(state);
  const events = moveTo(state, hero.x + 0.05, hero.y);
  assert.ok(events.some((e) => e.type === "arrived"));
  assert.equal(hero.order, null);
  assert.equal(hero.x, 4.5);
});

test("a new moveTo mid-walk redirects at once", () => {
  const state = stateWith(OPEN, 0, 6);
  moveTo(state, 11.5, 6.5);
  for (let i = 0; i < 20; i++) step(state, []);
  const hero = heroOf(state);
  assert.ok(hero.x > 2, "hero should be well into the first walk");
  const beforeY = hero.y;
  moveTo(state, hero.x, 0.5); // turn north immediately
  assert.ok(hero.y < beforeY, "hero should head north on the very next step");
  const events = runUntilIdle(state, 400);
  assert.ok(events.some((e) => e.type === "arrived" && e.y === 0.5));
  assert.ok(Math.abs(hero.y - 0.5) <= ARRIVAL_TOLERANCE);
});

test("stop halts the hero where he stands", () => {
  const state = stateWith(OPEN, 0, 0);
  moveTo(state, 11.5, 0.5);
  for (let i = 0; i < 10; i++) step(state, []);
  const hero = heroOf(state);
  const events = step(state, [{ kind: "stop", actor: hero.id }]);
  assert.ok(events.some((e) => e.type === "orderCleared"));
  const { x, y } = hero;
  for (let i = 0; i < 10; i++) step(state, []);
  assert.equal(hero.x, x);
  assert.equal(hero.y, y);
  assert.equal(hero.order, null);
  assert.deepEqual(hero.path, []);
  assert.equal(hero.search, null);
});

test("unreachable targets emit pathFailed, stop the hero, never crash", () => {
  const rows = ["GGGGG", "GWWWG", "GWGWG", "GWWWG", "GGGGG"];
  const state = stateWith(rows, 0, 0);
  const hero = heroOf(state);

  // Water target.
  let events = moveTo(state, 1.5, 1.5);
  assert.ok(events.some((e) => e.type === "pathFailed"));
  assert.equal(hero.order, null);
  assert.equal(hero.x, 0.5);

  // Outside the island.
  events = moveTo(state, -3, 8);
  assert.ok(events.some((e) => e.type === "pathFailed"));
  assert.equal(hero.order, null);

  // Passable but enclosed by water: the search discovers it.
  events = moveTo(state, 2.5, 2.5);
  assert.equal(events[0]?.type, "orderSet");
  const later = runUntilIdle(state, 100);
  assert.ok([...events, ...later].some((e) => e.type === "pathFailed"));
  assert.equal(hero.x, 0.5);
  assert.equal(hero.y, 0.5);

  // An unreachable order also halts a walk already in progress.
  moveTo(state, 4.5, 0.5);
  for (let i = 0; i < 5; i++) step(state, []);
  assert.ok(hero.x > 0.5);
  events = moveTo(state, 1.5, 1.5);
  assert.ok(events.some((e) => e.type === "pathFailed"));
  const { x, y } = hero;
  for (let i = 0; i < 5; i++) step(state, []);
  assert.equal(hero.x, x);
  assert.equal(hero.y, y);
});

test("expansion budget: a hard search is chunked across steps", () => {
  // 48x48 open ground with the goal ringed by water: proving it unreachable
  // expands nearly every tile, more than one step's budget.
  const rows: string[] = [];
  for (let y = 0; y < 48; y++) {
    let row = "";
    for (let x = 0; x < 48; x++) {
      const ring = Math.abs(x - 24) <= 1 && Math.abs(y - 24) <= 1 && !(x === 24 && y === 24);
      row += ring ? "W" : "G";
    }
    rows.push(row);
  }
  const state = stateWith(rows, 0, 0);
  const hero = heroOf(state);
  const events = moveTo(state, 24.5, 24.5);
  assert.ok(!events.some((e) => e.type === "pathFailed"), "search should still be running");
  const search = hero.search;
  if (!search) throw new Error("search state should be held for the next step");
  assert.ok(
    search.expansions <= PATH_EXPANSION_BUDGET,
    `expanded ${search.expansions} in one step`,
  );
  assert.equal(search.expansions, PATH_EXPANSION_BUDGET);
  assert.equal(hero.x, 0.5, "hero stands still while the search runs");
  // The held search is plain data: it survives a JSON round-trip (save).
  const restored = JSON.parse(JSON.stringify(state)) as SimState;
  assert.deepEqual(heroOf(restored).search, search);
  // Next step finishes the search and reports the failure.
  const later = step(state, []);
  assert.ok(later.some((e) => e.type === "pathFailed"));
  assert.equal(hero.order, null);
  assert.equal(hero.search, null);
});

test("walking a generated island: spawn to a far shore tile", () => {
  const state = createState(42);
  const hero = heroOf(state);
  // Farthest passable tile from spawn, as a tap across the island would pick.
  let target = { x: hero.x, y: hero.y };
  let best = -1;
  for (let y = 0; y < state.world.height; y++) {
    for (let x = 0; x < state.world.width; x++) {
      if (!passable(state.world, x, y)) continue;
      const d = Math.hypot(x + 0.5 - hero.x, y + 0.5 - hero.y);
      if (d > best) {
        best = d;
        target = { x: x + 0.5, y: y + 0.5 };
      }
    }
  }
  moveTo(state, target.x, target.y);
  const events = runUntilIdle(state, 2000);
  assert.ok(events.some((e) => e.type === "arrived"));
  assert.ok(Math.hypot(hero.x - target.x, hero.y - target.y) <= ARRIVAL_TOLERANCE);
});
