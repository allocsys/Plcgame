// Drying racks and salt curing numbers, ported from
// engine/items/food.js + spoilage.js (racks) and acts-escape.js
// (salt/cure). Pure: the sim owns racks and rolls; weather facts
// arrive as plain inputs. Durations in old ticks.

export const DRY_TICKS = 24; // a day on the rack at rate 1
export const SMOKE_TICKS = 8; // beside a fire, three times as fast
export const RACK_BATCH_MAX = 4; // batches hanging on one rack
export const SALT_YIELD = 2; // salt from one seawater boil
export const CURE_PER_SALT = 3; // portions one salt cures
export const cureSaltNeeded = (raw: number): number =>
  raw > 0 ? Math.ceil(raw / CURE_PER_SALT) : 0;

// How fast a hanging batch dries this tick (old tick.js): a fire
// beside the rack smokes it (a firepit half again as fast),
// otherwise the weather's dry rate, doubled by sun on sand,
// capped. Rain and drizzle pause it (dry rate 0).
export function dryRate(opts: {
  weatherDry: number; sunny: boolean; onSand: boolean;
  smokeFire: boolean; firepit: boolean;
}): number {
  if (opts.smokeFire) return (DRY_TICKS / SMOKE_TICKS) * (opts.firepit ? 1.5 : 1);
  return Math.min(2.5, opts.weatherDry * (opts.sunny && opts.onSand ? 2 : 1));
}
