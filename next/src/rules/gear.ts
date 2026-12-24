// Clothing, traps and gear effects, ported from the old engine
// (engine/items/clothing.js garments/wear, traps.js, tools.js spear
// and bow numbers; S3-T3). Pure tables and pure outcome rolls: the
// sim owns state, this file owns the numbers. Full tools/workbench
// port is Slice 6; here gear is worn protection, traps, and the
// spear/bow a predator fight reads (plan.md 12.14).
import { seeded } from "./weather.ts";

export type GarmentSlot = "body" | "head";

export interface GarmentDef {
  name: string;
  slot: GarmentSlot;
  // Share of cold kept out / rain shed (old warm/rain).
  warm: number;
  rain: number;
  // Wear life in old ticks; at a quarter left protection halves,
  // never to nothing (old wearFactor).
  life: number;
  make?: Record<string, number>;
  // Figure colour for the renderer.
  color: string;
}

// Old GARMENTS verbatim (plus a draw colour per garment).
export const GARMENTS: Readonly<Record<string, GarmentDef>> = {
  shirt: { name: "shirt", slot: "body", warm: 0.08, rain: 0.05, life: 480, color: "#d9573f" },
  suit: { name: "office suit", slot: "body", warm: 0.12, rain: 0.05, life: 480, color: "#3c4250" },
  scrubs: { name: "scrubs", slot: "body", warm: 0.06, rain: 0.02, life: 384, color: "#4a8a8f" },
  jacket: { name: "jacket", slot: "body", warm: 0.25, rain: 0.4, life: 960, color: "#5a6e46" },
  oilskin: { name: "oilskin coat", slot: "body", warm: 0.18, rain: 0.7, life: 960, color: "#c8a83a" },
  leafcloak: { name: "leaf cloak", slot: "body", warm: 0.15, rain: 0.35, life: 336, make: { leaves: 6 }, color: "#4e7a3a" },
  feathercloak: { name: "feather cloak", slot: "body", warm: 0.22, rain: 0.45, life: 720, make: { feathers: 6, leaves: 2 }, color: "#7a9ab8" },
  hidecoat: { name: "hide coat", slot: "body", warm: 0.35, rain: 0.55, life: 960, make: { hides: 3 }, color: "#8a5f3a" },
  backpack: { name: "backpack", slot: "body", warm: 0, rain: 0, life: 960, make: { leaves: 4, wood: 2 }, color: "#6b5a3a" },
  hidecap: { name: "hide cap", slot: "head", warm: 0.1, rain: 0.2, life: 720, make: { hides: 1 }, color: "#7a5230" },
};

export const GARMENT_SLOTS: readonly GarmentSlot[] = ["body", "head"];
export const MAX_WARM = 0.6;
export const MAX_RAIN = 0.8;
export const HEAVY_CLOTHES_WARM = 0.3;

export function garmentDef(id: string | null | undefined): GarmentDef | undefined {
  return id !== null && id !== undefined && Object.hasOwn(GARMENTS, id) ? GARMENTS[id] : undefined;
}

export type WornState = Record<GarmentSlot, string | null>;

// Full protection until a quarter of wear is left, then half.
// Unrecorded wear counts as unworn (old wearFactor).
export function wearFactor(wear: Readonly<Record<string, number>>, id: string): number {
  const def = garmentDef(id);
  if (!def) return 1;
  const left = wear[id];
  return typeof left === "number" && left <= def.life / 4 ? 0.5 : 1;
}

// Total worn protection (old clothes()).
export function clothesShare(
  worn: WornState,
  wear: Readonly<Record<string, number>>,
): { warm: number; rain: number } {
  let warm = 0;
  let rain = 0;
  for (const slot of GARMENT_SLOTS) {
    const id = worn[slot];
    const def = garmentDef(id);
    if (def && id) {
      const f = wearFactor(wear, id);
      warm += def.warm * f;
      rain += def.rain * f;
    }
  }
  return { warm: Math.min(MAX_WARM, warm), rain: Math.min(MAX_RAIN, rain) };
}

// Wear lost per old tick while worn (old tick.js): 1 awake, +1 at
// work, +1/+2 out in rain/storm wetness. Sleeping wears nothing.
export function garmentWearPerTick(opts: {
  asleep: boolean;
  working: boolean;
  weatherWet: number;
  sheltered?: boolean;
}): number {
  if (opts.asleep) return 0;
  let rate = 1 + (opts.working ? 1 : 0);
  if (!opts.sheltered) rate += opts.weatherWet >= 14 ? 2 : opts.weatherWet >= 8 ? 1 : 0;
  return rate;
}

// ---- Traps (old traps.js) ----
export interface TrapDef {
  name: string;
  make: Record<string, number>;
  uses: number;
  // Catch chance per old tick left set, before place/thinning.
  rate: number;
  food: string;
  stock: string;
  info: string;
}

export const TRAPS: Readonly<Record<string, TrapDef>> = {
  snare: { name: "snare", make: { wood: 2, leaves: 2 }, uses: 6, rate: 0.03, food: "meat", stock: "hunt", info: "set in forest or grass; catches meat while you are away" },
  fishtrap: { name: "fish trap", make: { wood: 3, leaves: 3 }, uses: 6, rate: 0.035, food: "fish", stock: "fish", info: "set beside water; catches fish while you are away" },
};

export const MAX_TRAPS = 4;
export const TRAP_CAP_TICKS = 24; // catch chance stops growing after a day
export const ROBBED_FROM_TICKS = 24;
export const ROBBED_BY_TICKS = 72;

export function trapDef(id: string | null | undefined): TrapDef | undefined {
  return id !== null && id !== undefined && Object.hasOwn(TRAPS, id) ? TRAPS[id] : undefined;
}

export interface TrapOutcome {
  kind: "caught" | "robbed" | "empty";
  elapsedTicks: number;
  food: string;
  stock: string;
  extra: Record<string, number> | null;
}

// What a trap holds, seeded from world seed + tile + set tick alone
// (old trapOutcome, identical stream): the same trap checked at the
// same moment always gives the same result, no sim rng drawn.
// prey is the animal species on the tile (bird nest / crabs),
// placeBonus folds forest/game/shoal, thinnedShare is 0..0.5.
export function trapOutcome(opts: {
  seed: number;
  kind: string;
  tileX: number;
  tileY: number;
  setTick: number;
  atTick: number;
  prey: string | null;
  placeBonus: number;
  thinnedShare: number;
}): TrapOutcome {
  const def = TRAPS[opts.kind] as TrapDef;
  const elapsed = Math.max(0, Math.floor(opts.atTick) - Math.floor(opts.setTick));
  const food = opts.kind === "fishtrap" && opts.prey === "crab" ? "crab" : def.food;
  const stock = food === "crab" ? "forage" : def.stock;
  const extra = opts.kind === "snare" && opts.prey === "bird" ? { feathers: 2 } : null;
  const p = def.rate * opts.placeBonus * (1 - 0.6 * opts.thinnedShare);
  const base = ((Number.isInteger(opts.seed) ? opts.seed : 1) * 1000003 ^
    opts.tileX * 73856093 ^ opts.tileY * 19349663 ^
    Math.floor(opts.setTick) * 83492791 ^ (opts.kind === "snare" ? 97 : 193)) >>> 0;
  let catchAt: number | null = null;
  for (let i = 1; i <= Math.min(elapsed, TRAP_CAP_TICKS); i++) {
    if (seeded((base + i * 40503) >>> 0)() < p) {
      catchAt = Math.floor(opts.setTick) + i;
      break;
    }
  }
  if (catchAt === null) return { kind: "empty", elapsedTicks: elapsed, food, stock, extra: null };
  const age = Math.floor(opts.atTick) - catchAt;
  if (
    age > ROBBED_FROM_TICKS &&
    seeded((base ^ 0x9e3779b9) >>> 0)() <
      Math.min(1, (age - ROBBED_FROM_TICKS) / (ROBBED_BY_TICKS - ROBBED_FROM_TICKS))
  ) {
    return { kind: "robbed", elapsedTicks: elapsed, food, stock, extra: null };
  }
  return { kind: "caught", elapsedTicks: elapsed, food, stock, extra };
}

// Place multiplier (old trapOutcome): forest snares and game/shoal
// ground catch better.
export function trapPlaceBonus(opts: {
  kind: string;
  tile: string | null;
  hasGame: boolean;
  shoalNear: boolean;
  prey: string | null;
}): number {
  if (opts.kind === "snare") return (opts.tile === "F" ? 1.25 : 1) * (opts.hasGame ? 1.4 : 1);
  return opts.shoalNear || opts.prey === "crab" ? 1.4 : 1;
}

// ---- Gear that matters before Slice 6 tools ----
// Uses left per tool; a predator fight spends one (old useTool).
export const GEAR_TOOLS: Readonly<Record<string, { name: string; uses: number; make?: Record<string, number> }>> = {
  spear: { name: "spear", uses: 20, make: { wood: 1 } },
  bow: { name: "bow", uses: 25 }, // bench-made in the old game; Slice 6
};
