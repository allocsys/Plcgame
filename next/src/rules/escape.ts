// Raft and rescue numbers, ported from
// engine/items/raft.js, engine/world/ship.js and
// engine/actors/rescue.js (S6-T1 part B). Pure: the sim owns
// entities, rolls and endings; weather/seed facts arrive as
// plain inputs. Durations in old ticks unless named Steps.

import { clamp } from "./bonds.ts";
import { FOOD, itemDef } from "./items.ts";

// ---- The raft ----
export const RAFT_PARTS = 3; // bench-made parts for a raft of two
export const RAFT_ENLARGE = { raftpart: 2, rope: 1 } as const;
export const RAFT_MEND = { raftpart: 1, rope: 1 } as const;
export const RAFT_CAPACITY: readonly number[] = [0, 2, 3]; // by size
export const raftCapacity = (size: number): number =>
  RAFT_CAPACITY[size === 2 ? 2 : 1] as number;
export const RAFT_SEA: Readonly<Record<string, number>> = {
  calm: 0.5, clear: 0.45, overcast: 0.4, heat: 0.4, cold: 0.35,
  fog: 0.3, drizzle: 0.3, rain: 0.18, storm: 0.05, thunder: 0.05,
};
const RAFT_LOST: Readonly<Record<string, number>> = {
  storm: 0.35, thunder: 0.35, rain: 0.2, drizzle: 0.12, fog: 0.12,
};

// Ready food and clean water in one pack, each capped (the
// voyage takes at most 4 of each, as it always has).
export function packSupplies(
  inv: Readonly<Record<string, number>>, cleanWater: number, cap = 4,
): { food: number; water: number } {
  const food = FOOD.filter((k) => !itemDef(k)?.eat?.cooksTo)
    .reduce((n, k) => n + Math.max(0, inv[k] ?? 0), 0);
  return { food: Math.min(cap, food), water: Math.min(cap, Math.max(0, cleanWater)) };
}

// Odds for a departure (old raftOdds): sea, supplies aboard,
// hull, load; an enlarged raft earns a little back.
export function raftOdds(opts: {
  weather: string; hull: number; size: number;
  supplies: number; boarded: number;
}): number {
  const sea = RAFT_SEA[opts.weather] ?? 0.4;
  const supplies = clamp(opts.supplies, 0, 8);
  const load = Math.max(1, opts.boarded);
  const loadFactor = 1 - 0.04 * Math.max(0, load - 1) + (opts.size === 2 ? 0.03 : 0);
  return clamp((sea + 0.03 * supplies) *
    (0.5 + 0.5 * clamp(opts.hull, 0, 100) / 100) * loadFactor, 0.02, 0.85);
}
export const raftLostOdds = (weather: string, supplies: number): number =>
  clamp((RAFT_LOST[weather] ?? 0.08) - 0.01 * clamp(supplies, 0, 8), 0.02, 0.5);
