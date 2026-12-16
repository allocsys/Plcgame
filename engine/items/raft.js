// The raft (expansion H, completed for a party in M2): three bench-made
// parts assembled on the shore make a raft for two; two more parts and rope
// enlarge her for the whole party of three. Launching odds ride on the sea,
// hull, load and supplies aboard. Signal fires stay the safe road.
import { clamp } from "../core/util.js";
import { weatherOf } from "../core/weather.js";
import { FOOD } from "./food.js";
import Items from "./items.js";
import { carried } from "./water.js";

export const RAFT_PARTS = 3;
export const RAFT_ENLARGE = { raftpart: 2, rope: 1 };
export const RAFT_CAPACITY = [0, 2, 3]; // by size: base raft 2, enlarged raft 3
export const RAFT_SEA = { calm: 0.5, clear: 0.45, overcast: 0.4, heat: 0.4, cold: 0.35, fog: 0.3, drizzle: 0.3, rain: 0.18, storm: 0.05, thunder: 0.05 };
const RAFT_LOST = { storm: 0.35, thunder: 0.35, rain: 0.2, drizzle: 0.12, fog: 0.12 };

export const raftSize = s => s?.raft?.size === 2 ? 2 : 1;
export const raftCapacity = s => s?.raft ? RAFT_CAPACITY[raftSize(s)] : 0;
export const raftHere = s => !!s.raft && s.raft.x === s.x && s.raft.y === s.y;
export const cleanRaftSize = v => v === 2 ? 2 : 1; // an old save's raft is the base size

// Ready food and clean water in one pack, each capped at `cap` (the voyage
// takes at most 4 of each, as it always has for a lone hero).
export function packSupplies(inv, water, cap = 4) {
  const food = FOOD.filter(k => !Items[k].eat.cooksTo)
    .reduce((n, k) => n + Math.max(0, inv?.[k] || 0), 0);
  return { food: Math.min(cap, food), water: Math.min(cap, Math.max(0, water?.clean || 0)) };
}
// Food and clean water he would take aboard, capped: each portion or drink
// steadies the odds a little. (Hero's pack; voyage.js sums the boarded.)
export const raftSupplies = s => {
  const p = packSupplies(s.inv, carried(s));
  return p.food + p.water;
};

// Odds for a departure. opts: { supplies: 0..8 taken aboard, boarded: load }.
// A lone hero on a base raft is exactly the old formula; extra load costs a
// little, an enlarged raft earns a little back.
export function raftOdds(s, opts = {}) {
  if (!s.raft) return 0;
  const sea = RAFT_SEA[weatherOf(s)] ?? 0.4;
  const supplies = Number.isFinite(opts.supplies) ? clamp(opts.supplies, 0, 8) : raftSupplies(s);
  const load = Number.isFinite(opts.boarded) ? Math.max(1, opts.boarded) : 1;
  const loadFactor = 1 - 0.04 * Math.max(0, load - 1) + (raftSize(s) === 2 ? 0.03 : 0);
  return clamp((sea + 0.03 * supplies) * (0.5 + 0.5 * clamp(s.raft.hull, 0, 100) / 100) * loadFactor, 0.02, 0.85);
}

export const raftLostOdds = (s, opts = {}) => clamp(
  (RAFT_LOST[weatherOf(s)] ?? 0.08)
  - 0.01 * (Number.isFinite(opts.supplies) ? clamp(opts.supplies, 0, 8) : raftSupplies(s)),
  0.02, 0.5);
