// Exploration sites, ported from engine/world/sites.js (S6-T1):
// one wreck, one cave and one spring on every island, placed from
// the world seed so nothing about where they are is ever saved
// (only seen/looted, on their entities). The wreck washes up on
// the shore, the cave opens in high or rocky ground, the spring
// rises inland where the water runs clean. All three sit away
// from where he wakes, and apart from each other.

import type { TileGrid } from "./terrain.ts";
import { tileAt } from "./terrain.ts";
import type { VillageLayout } from "./village-gen.ts";

// The island trio, and the village places that stand beside them until the island goes.
export type IslandSite = "wreck" | "cave" | "spring";
export type SiteKind = IslandSite | "well" | "mine";

export interface SiteDef {
  name: string;
  title: string;
  // Chance searching it injures him (the cave in the dark, the
  // wreck in a storm); the sim applies weather/fire around these.
  hurt: number;
  hurtStorm?: number;
  found: string;
  lead: string;
}

export const SITES: Readonly<Record<SiteKind, SiteDef>> = {
  wreck: {
    name: "wreck", title: "the wreck", hurt: 0.15, hurtStorm: 0.35,
    found: "Half-buried in the sand, the ribs of a wrecked boat stick out of the shore. Whatever the sea left in her is still there to search.",
    lead: "Found a wrecked boat on the shore; it can be searched for what the sea left in it.",
  },
  cave: {
    name: "cave", title: "the cave", hurt: 0.2,
    found: "A cave mouth opens in the rock, dry and dark inside. It would shelter you from the weather, and loose stones litter the floor.",
    lead: "Found a cave: natural shelter, with loose stones to gather; searching it in the dark is risky without a fire.",
  },
  spring: {
    name: "spring", title: "the spring", hurt: 0,
    found: "Water bubbles up clear and cold between the stones: a spring. It runs clean, and it never runs dry.",
    lead: "Found a spring of clean water that never runs dry; drinking and filling there is safe.",
  },
  well: {
    name: "well", title: "the well", hurt: 0,
    found: "The village well: a ring of old stones over cold, clean water that never runs dry.",
    lead: "The village well gives clean water that never runs dry; drinking and filling there is safe.",
  },
  mine: {
    name: "mine", title: "the mine", hurt: 0.3,
    found: "The mine mouth gapes in the foot of the ridge, dark and cold. Loose stones lie about the entrance; deeper in it is dangerous.",
    lead: "The mine has loose stones to gather; searching it in the dark is dangerous without a fire.",
  },
};

// Water that never runs dry, and ground with loose stones to gather.
export const isWaterSite = (species: string | null | undefined): boolean =>
  species === "spring" || species === "well";
export const isStoneSite = (species: string | null | undefined): boolean =>
  species === "cave" || species === "mine";

// Gathering at the mine turns up iron ore this often (plan.md 16, rung 3).
export const MINE_ORE_CHANCE = 0.4;

export const SITE_KINDS: readonly IslandSite[] = ["wreck", "cave", "spring"];

export function siteDef(kind: string | null | undefined): SiteDef | undefined {
  return kind !== null && kind !== undefined && Object.hasOwn(SITES, kind)
    ? SITES[kind as SiteKind] : undefined;
}

// The same small seeded generator as the old sites.js, so the same
// seed hides the sites in the same places as the old game.
function seeded(seed: number): () => number {
  let a = (Number.isInteger(seed) ? seed : 1) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WALK = "GFSRMH";
function nearWater(grid: TileGrid, x: number, y: number): boolean {
  return ([[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][])
    .some(([dx, dy]) => tileAt(grid, x + dx, y + dy) === "W");
}
// Ground each site prefers, best first.
const PREF: Record<IslandSite, (grid: TileGrid, x: number, y: number) => number> = {
  wreck: (g, x, y) => tileAt(g, x, y) === "S" && nearWater(g, x, y) ? 0
    : tileAt(g, x, y) === "S" ? 1 : nearWater(g, x, y) ? 2 : 3,
  cave: (g, x, y) => tileAt(g, x, y) === "R" ? 0
    : tileAt(g, x, y) === "H" ? 1 : "FG".includes(tileAt(g, x, y) ?? "") ? 2 : 3,
  spring: (g, x, y) => "FGH".includes(tileAt(g, x, y) ?? "") && !nearWater(g, x, y) ? 0
    : "FGHS".includes(tileAt(g, x, y) ?? "") ? 1 : 2,
};

export interface SiteSpawn { kind: SiteKind; x: number; y: number }

// The three sites of a world, tile coords. Deterministic from the
// seed and the tiles. Each is picked from its best ground far
// enough from the start and the sites already placed; on a cramped
// world the distances relax before the ground does, and a world
// with almost no land simply gets fewer sites.
export function siteSpawns(
  grid: TileGrid, seed: number, start: readonly [number, number],
): SiteSpawn[] {
  const [sx, sy] = start;
  const rng = seeded((Number.isInteger(seed) ? seed : 1) * 131 + 4241);
  const land: [number, number][] = [];
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const code = tileAt(grid, x, y);
      if (code && WALK.includes(code)) land.push([x, y]);
    }
  }
  const out: SiteSpawn[] = [];
  for (const kind of SITE_KINDS) {
    const free = land.filter(([x, y]) => !out.some((p) => p.x === x && p.y === y));
    if (!free.length) break;
    const far = Math.max(5, Math.round(grid.width / 3));
    let pool: [number, number][] = [];
    for (let d = far; d >= 0 && !pool.length; d--) {
      pool = free.filter(([x, y]) =>
        Math.abs(x - sx) + Math.abs(y - sy) >= d &&
        out.every((p) => Math.abs(p.x - x) + Math.abs(p.y - y) >= Math.min(4, d)));
    }
    const best = Math.min(...pool.map(([x, y]) => PREF[kind](grid, x, y)));
    const top = pool.filter(([x, y]) => PREF[kind](grid, x, y) === best);
    const [x, y] = top[Math.floor(rng() * top.length)] as [number, number];
    out.push({ kind, x, y });
  }
  return out;
}

// The village's three places, from its layout: the well in the yard, the
// mine at the foot of the ridge, the cave far in the hills.
export function villageSiteSpawns(layout: VillageLayout): SiteSpawn[] {
  return [
    { kind: "well", x: layout.well.x, y: layout.well.y },
    { kind: "mine", x: layout.mine.x, y: layout.mine.y },
    { kind: "cave", x: layout.cave.x, y: layout.cave.y },
  ];
}
