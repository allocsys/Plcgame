// Animals and their spots, ported from engine/world/animals.js
// (S3-T2): species table verbatim, spawn spots derived from seed +
// tiles with the identical seeded stream, so the same island has
// its deer, boar, shoals and crabs exactly where the old game put
// them (equality-tested). What is new for real time: each spot is a
// living entity that wanders/grazes around home and flees the hero
// (sim/animals.ts); the speeds/radii below are the new-game numbers
// (plan.md 12.3, named constants, tunable). Depletion is the old
// stock model (rules/entities.ts STOCKS): a hunt/forage/fish success
// takes one unit, a unit grows back every `back` old ticks.

import type { TileGrid } from "./terrain.ts";
import { passable, tileAt } from "./terrain.ts";
import { seeded } from "./weather.ts";

export type AnimalKind =
  | "deer" | "boar" | "fish" | "goat" | "crab" | "snake" | "turtle" | "bird";

export interface AnimalDef {
  homes: readonly string[];
  // Spots on a full-size (24x24) island; fewer on small maps.
  spots: number;
  // Only beside water (fish: beside walkable bank).
  shore?: boolean;
  // Chance added when hunted; absent = not hunted (crabs are
  // foraged, fish are fished).
  hunt?: number;
  // Meat portions a kill gives before haul; hide/shell/feathers too.
  meat?: number;
  hide?: boolean;
  shell?: boolean;
  feathers?: number;
  bite?: { win: number; lose: number };
  sign: string;
  note: string;
}

// Deer, boar and fish come first, so their spots are exactly where
// they always were; no two animals share a tile (old ANIMALS).
export const ANIMALS: Readonly<Record<AnimalKind, AnimalDef>> = {
  deer: { homes: ["G", "H"], spots: 4, hunt: 0.2, meat: 2, hide: true, sign: "deer tracks", note: "deer on the grass and hills (hunt: meat and a hide)" },
  boar: { homes: ["F", "M"], spots: 3, hunt: 0, meat: 2, hide: true, sign: "boar tracks", note: "boar in the forest and swamp (hunt: meat and a hide, but they charge)" },
  fish: { homes: ["W"], spots: 4, shore: true, sign: "a fish shoal", note: "fish shoals in the water (fish beside one)" },
  goat: { homes: ["H", "R"], spots: 3, hunt: 0.1, meat: 2, hide: true, sign: "goat tracks", note: "goats on the hills and rocks (hunt: meat and a hide)" },
  crab: { homes: ["S"], spots: 4, shore: true, sign: "crabs scuttling", note: "crabs on the shore (forage: easy small food, turns fast)" },
  snake: { homes: ["M", "F"], spots: 3, hunt: 0.05, meat: 1, bite: { win: 0.15, lose: 0.4 }, sign: "a snake coiled", note: "snakes in the swamp and forest (hunt: meat, but it may bite)" },
  turtle: { homes: ["S"], spots: 2, shore: true, hunt: 0.4, meat: 2, shell: true, sign: "a turtle", note: "turtles on the shore (hunt: slow, meat and a shell that carries a drink)" },
  bird: { homes: ["F", "G"], spots: 4, hunt: -0.05, meat: 1, feathers: 2, sign: "a bird's nest", note: "birds nesting in the forest and grass (forage: eggs and feathers; hunt: meat and feathers)" },
};

export const ANIMAL_KINDS = Object.keys(ANIMALS) as AnimalKind[];

export function animalDef(kind: string | null | undefined): AnimalDef | undefined {
  return kind !== null && kind !== undefined && Object.hasOwn(ANIMALS, kind)
    ? ANIMALS[kind as AnimalKind]
    : undefined;
}

// The gathering act an animal answers to, and the stock it depletes.
export function animalAct(kind: string): "hunt" | "forage" | "fish" | null {
  const def = animalDef(kind);
  if (!def) return null;
  if (def.hunt !== undefined) return "hunt";
  return kind === "fish" ? "fish" : "forage";
}

// Real-time movement numbers (new; hero walks 2.0 tiles/s).
// Wander is a graze drift around home; flee is a bolt away from the
// hero, faster than walking for deer/goat/bird, slower for turtle.
export const ANIMAL_MOVE: Readonly<Record<AnimalKind, {
  wanderSpeed: number;
  fleeSpeed: number;
  // Hero closer than this (tiles) and the animal bolts; birds and
  // deer are skittish, snakes barely bother, and a turtle (0) never
  // bolts at a walker: it only plods off after a missed strike.
  fleeRadius: number;
  // Wander leash around the home spot, tiles.
  homeRadius: number;
}>> = {
  deer: { wanderSpeed: 0.35, fleeSpeed: 2.6, fleeRadius: 2.6, homeRadius: 2.5 },
  boar: { wanderSpeed: 0.3, fleeSpeed: 2.2, fleeRadius: 1.8, homeRadius: 2 },
  fish: { wanderSpeed: 0.25, fleeSpeed: 1.2, fleeRadius: 0, homeRadius: 1.2 },
  goat: { wanderSpeed: 0.35, fleeSpeed: 2.4, fleeRadius: 2.4, homeRadius: 2.5 },
  crab: { wanderSpeed: 0.3, fleeSpeed: 1.4, fleeRadius: 1.4, homeRadius: 1.5 },
  snake: { wanderSpeed: 0.12, fleeSpeed: 0.8, fleeRadius: 1.0, homeRadius: 1.2 },
  turtle: { wanderSpeed: 0.08, fleeSpeed: 0.35, fleeRadius: 0, homeRadius: 1.5 },
  bird: { wanderSpeed: 0.4, fleeSpeed: 3.0, fleeRadius: 2.2, homeRadius: 1.8 },
};

// Sneaking (todos #2, #6): from SNEAK_LEVEL on, a hunter creeping up
// on huntable prey goes at SNEAK_SPEED_SHARE of the usual pace and
// spooks it from a shrunken radius that keeps shrinking with each
// level (deer 2.6 tiles -> 1.04 at level 3 -> 0.78 at level 4, close
// enough to start the hunt). Below the level nothing changes: the old
// run-up. Each sneaking level also adds SNEAK_CHANCE to a hunt's odds,
// and creeping itself trains the skill.
export const SNEAK_LEVEL = 2;
export const SNEAK_SPEED_SHARE = 0.5;
export const SNEAK_FLEE_STEP = 0.2;
export const SNEAK_FLEE_MIN = 0.3;
export const SNEAK_CHANCE = 0.02;
export const SNEAK_XP_PER_STEP = 0.01; // 0.2 xp per second of creeping

// Share of the flee radius left to a sneaking hunter of this level.
export function sneakFleeShare(level: number): number {
  if (!(level >= SNEAK_LEVEL)) return 1;
  return Math.max(SNEAK_FLEE_MIN, 1 - SNEAK_FLEE_STEP * level);
}

// A failed boar hunt at arm's length: the boar turns and charges. The
// goring is one injury level (never direct HP, like a night mauling);
// a spear keeps it off, fighting skill steadies the hero, and a bow
// shot from range is never reached.
export const BOAR_CHARGE = { wound: 0.45, spear: 0.2, perFighting: 0.03, floor: 0.1, cap: 0.9 } as const;

export function boarChargeOdds(opts: { spear: boolean; fightingLevel: number }): number {
  const p = BOAR_CHARGE.wound - (opts.spear ? BOAR_CHARGE.spear : 0) -
    BOAR_CHARGE.perFighting * opts.fightingLevel;
  return Math.min(BOAR_CHARGE.cap, Math.max(BOAR_CHARGE.floor, p));
}

// Hard cap however big the island: the old spot counts sum to 27 on
// a full island; this only bites on oversized grids (perf).
export const MAX_ANIMALS = 32;

// How long a bolt lasts and how long an animal grazes between
// wander legs, in sim steps (20/s).
export const FLEE_STEPS = 60; // 3 s
export const GRAZE_STEPS_MIN = 80; // 4 s
export const GRAZE_STEPS_SPAN = 160; // + up to 8 s

// Second wind (HUNT-STAND): when a bolt runs out with a hunter still right
// behind, the animal does not stand and wait for the strike: it bolts again
// with this chance. "Right behind" is this many flee radii, as it feels the
// distance (a sneaking hunter counts as further away).
export const SECOND_WIND_RADIUS = 1.6;
export const SECOND_WIND_CHANCE = 0.6;

export interface AnimalSpawn {
  kind: AnimalKind;
  // Home tile and centre position.
  tileX: number;
  tileY: number;
  x: number;
  y: number;
  tile: string;
}

// Spawn spots, identical to old animals(world): one seeded stream,
// species in table order, free home tiles in row-major order, drawn
// without replacement; shore species need the right neighbour.
export function spawnAnimals(grid: TileGrid, seed: number): AnimalSpawn[] {
  const rng = seeded((Number.isInteger(seed) ? seed : 1) * 31 + 977);
  const out: AnimalSpawn[] = [];
  for (const kind of ANIMAL_KINDS) {
    const def = ANIMALS[kind];
    const taken = new Set(out.map((a) => a.tileX + "," + a.tileY));
    const free: [number, number][] = [];
    for (let y = 0; y < grid.height; y++) {
      for (let x = 0; x < grid.width; x++) {
        const code = tileAt(grid, x, y);
        if (!code || !def.homes.includes(code) || taken.has(x + "," + y)) continue;
        if (def.shore) {
          const beside = ([[0, -1], [1, 0], [0, 1], [-1, 0]] as [number, number][]).some(
            ([a, b]) => (kind === "fish" ? passable(grid, x + a, y + b) : tileAt(grid, x + a, y + b) === "W"),
          );
          if (!beside) continue;
        }
        free.push([x, y]);
      }
    }
    const n = Math.round(def.spots * Math.min(1, (grid.width * grid.height) / 576));
    for (let i = 0; i < n && free.length; i++) {
      const [x, y] = free.splice(Math.floor(rng() * free.length), 1)[0] as [number, number];
      out.push({ kind, tileX: x, tileY: y, x: x + 0.5, y: y + 0.5, tile: tileAt(grid, x, y) as string });
      if (out.length >= MAX_ANIMALS) return out;
    }
  }
  return out;
}
