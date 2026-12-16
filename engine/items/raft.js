// The raft (expansion H): three bench-made parts assembled on the shore; launching
// odds ride on the sea and the supplies aboard. Signal fires stay the safe road.
import { clamp } from "../core/util.js";
import { weatherOf } from "../core/weather.js";
import { FOOD } from "./food.js";
import Items from "./items.js";
import { carried } from "./water.js";

// The raft (expansion H): three bench-made parts assembled on the shore, hull 0..100. Launching is the
// alternate ending: the odds ride on the sea (weather) and the supplies aboard, a sound hull helps, and
// failure is usually a washing-back; only foul weather makes being lost at sea likely. Signal fires stay
// the safe road: slower, dearer in wood, but nobody drowns lighting one.
export const RAFT_PARTS = 3, RAFT_SEA = { calm: 0.5, clear: 0.45, overcast: 0.4, heat: 0.4, cold: 0.35, fog: 0.3, drizzle: 0.3, rain: 0.18, storm: 0.05, thunder: 0.05 };

const RAFT_LOST = { storm: 0.35, thunder: 0.35, rain: 0.2, drizzle: 0.12, fog: 0.12 };

export const raftHere = s => !!s.raft && s.raft.x === s.x && s.raft.y === s.y;

// Food and clean water he would take aboard, capped: each portion or drink steadies the odds a little.
export const raftSupplies = s => Math.min(4, FOOD.filter(k => !Items[k].eat.cooksTo).reduce((n, k) => n + (s.inv?.[k] || 0), 0)) + Math.min(4, carried(s).clean);

export function raftOdds(s) {
  if (!s.raft) return 0;
  const sea = RAFT_SEA[weatherOf(s)] ?? 0.4;
  return clamp((sea + 0.03 * raftSupplies(s)) * (0.5 + 0.5 * clamp(s.raft.hull, 0, 100) / 100), 0.02, 0.85);
}

export const raftLostOdds = s => clamp((RAFT_LOST[weatherOf(s)] ?? 0.08) - 0.01 * raftSupplies(s), 0.02, 0.5);
