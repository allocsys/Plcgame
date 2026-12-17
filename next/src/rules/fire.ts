// Fire and wood costs, ported from engine/items/fire.js and the
// campfire level of engine/items/buildings.js FIRE_LEVELS. Burn times
// are old ticks (game hours) rescaled to steps (plan.md 12.2): a
// campfire lit with WOOD.fire wood burns FIRE_TICKS old ticks, which
// is 20 * 750 = 15000 steps, twelve and a half real minutes. Firepit
// upgrades (levels 1-3) arrive with buildings; the level table is
// ported whole so that slice is data already in place.

import { ticksToSteps } from "./time-scale.ts";

// Wood costs (old WOOD).
export const WOOD = { fire: 2, shelter: 4, signal: 10, spear: 1, stoke: 1, rack: 4 } as const;

// A campfire burns this many old ticks; a stone pit holds half again
// as much. DRINK is what one drink restores (also in rules/needs.ts
// as DRINK_GAIN; kept here as the old constant's home).
export const FIRE_TICKS = 20;
export const FIRE_TICKS_PIT = 30;
export const SIGNAL_TICKS = 30;

// Stoking: one wood adds STOKE_TICKS of burning, never past the cap.
// A fire with FIRE_LOW ticks or fewer left is the automatic top-up
// threshold in the old game; manual stoke refuses a fire that would
// mostly spill over the cap (fewer than cap - STOKE_SPILL_TICKS left
// is required, old stokeFire).
export const STOKE_TICKS = 10;
export const FIRE_LOW = 6;
export const STOKE_SPILL_TICKS = 5;

// A lit torch is carried fire for this many old ticks.
export const TORCH_TICKS = 10;

// Fireplace levels: 0 a bare campfire, 1 the stone firepit, 2 a clay
// hearth, 3 a stone fireplace. drainShare is weather's share of the
// burn (Slice 3); stoke is what one log adds at that level.
export const FIRE_LEVELS = [
  { name: "campfire", ticks: 20, drainShare: 1, stoke: 10 },
  { name: "stone firepit", ticks: 30, drainShare: 0.5, stoke: 12 },
  { name: "clay hearth", ticks: 45, drainShare: 0.25, stoke: 15 },
  { name: "stone fireplace", ticks: 65, drainShare: 0, stoke: 20 },
] as const;

export const FIRE_BURN_STEPS = ticksToSteps(FIRE_TICKS);
export const STOKE_STEPS = ticksToSteps(STOKE_TICKS);
export const TORCH_STEPS = ticksToSteps(TORCH_TICKS);

// Fuel after stoking one log: capped at a full fire (old stokeFire).
export function stokedFuelSteps(fuelSteps: number, level = 0): number {
  const def = FIRE_LEVELS[level] ?? FIRE_LEVELS[0];
  return Math.min(ticksToSteps(def.ticks), fuelSteps + ticksToSteps(def.stoke));
}

// Whether stoking is worth a log: the fire must have room for most of
// it (old stokeFire's cap - 5 rule).
export function canStokeFuel(fuelSteps: number, level = 0): boolean {
  const def = FIRE_LEVELS[level] ?? FIRE_LEVELS[0];
  return fuelSteps < ticksToSteps(def.ticks - STOKE_SPILL_TICKS);
}
