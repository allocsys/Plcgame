// Fire and wood costs, ported from engine/items/fire.js and the
// campfire level of engine/items/buildings.js FIRE_LEVELS. Burn times
// are old ticks (game hours) rescaled to steps (plan.md 12.2): a
// campfire lit with WOOD.fire wood burns FIRE_TICKS old ticks (8
// since S3-T6, five real minutes). Firepit
// upgrades (levels 1-3) arrive with buildings; the level table is
// ported whole so that slice is data already in place.

import { ticksToSteps } from "./time-scale.ts";

// Wood costs (old WOOD).
export const WOOD = { fire: 2, shelter: 4, signal: 10, spear: 1, stoke: 1, rack: 4 } as const;

// A campfire burns this many old ticks; a stone pit holds half again
// as much. The old burn was 20 ticks, retuned to 8 in S3-T6
// (plan.md 12.3) so firewood is a real daily cost.
export const FIRE_TICKS = 8;
export const FIRE_TICKS_PIT = 12;
export const SIGNAL_TICKS = 30;

// Stoking: one wood adds STOKE_TICKS of burning (old 10, retuned
// S3-T6), never past the cap.
// A fire with FIRE_LOW ticks or fewer left is the automatic top-up
// threshold in the old game; manual stoke refuses a fire that would
// mostly spill over the cap (fewer than cap - STOKE_SPILL_TICKS left
// is required, old stokeFire).
export const STOKE_TICKS = 4;
export const FIRE_LOW = 2;
export const STOKE_SPILL_TICKS = 2;

// A lit torch is carried fire for this many old ticks.
export const TORCH_TICKS = 10;

// Fireplace levels: 0 a bare campfire, 1 the stone firepit, 2 a clay
// hearth, 3 a stone fireplace. drainShare is weather's share of the
// burn (Slice 3); stoke is what one log adds at that level.
export const FIRE_LEVELS: readonly {
  name: string; ticks: number; drainShare: number; stoke: number;
  make?: Record<string, number>;
}[] = [
  { name: "campfire", ticks: 8, drainShare: 1, stoke: 4 },
  { name: "stone firepit", ticks: 12, drainShare: 0.5, stoke: 5 },
  { name: "clay hearth", ticks: 18, drainShare: 0.25, stoke: 6, make: { clay: 4, bricks: 2 } },
  { name: "stone fireplace", ticks: 26, drainShare: 0, stoke: 8, make: { bricks: 4, stones: 4, planks: 2 } },
];

export const FIRE_BURN_STEPS = ticksToSteps(FIRE_TICKS);
export const STOKE_STEPS = ticksToSteps(STOKE_TICKS);
export const TORCH_STEPS = ticksToSteps(TORCH_TICKS);

// Fuel after stoking one log: capped at a full fire (old stokeFire).
export function stokedFuelSteps(fuelSteps: number, level = 0): number {
  const def = FIRE_LEVELS[level] ?? (FIRE_LEVELS[0] as (typeof FIRE_LEVELS)[number]);
  return Math.min(ticksToSteps(def.ticks), fuelSteps + ticksToSteps(def.stoke));
}

// Whether stoking is worth a log: the fire must have room for most of
// it (old stokeFire's cap - 5 rule).
export function canStokeFuel(fuelSteps: number, level = 0): boolean {
  const def = FIRE_LEVELS[level] ?? (FIRE_LEVELS[0] as (typeof FIRE_LEVELS)[number]);
  return fuelSteps < ticksToSteps(def.ticks - STOKE_SPILL_TICKS);
}
