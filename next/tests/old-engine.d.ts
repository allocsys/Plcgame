// Typings for the old engine module the parity tests import directly, so
// the new island generation is compared against the real old code rather
// than a copied expectation. Only the surface the tests use.
declare module "*engine/world/gen.js" {
  export const TERRAIN: Record<string, { name: string; walk: boolean; cost: number }>;
  export function genWorld(
    seed: number,
    w?: number,
    h?: number,
  ): { rows: string[]; start: [number, number]; seed: number };
  export function walkable(w: { rows: string[] }, x: number, y: number): boolean;
}

declare module "*engine/core/clock.js" {
  export const DAY_LEN: number;
  export const SEASON_LEN: number;
  export const SEASONS: Record<string, {
    name: string; temp: number; nightFrom: number;
    dusk: [number, number]; dawn: [number, number];
    garden: number; yield: number; forage: number; fish: number;
    hunt: number; eggs: number; odds: [string, number][];
  }>;
  export function dayNum(t: number): number;
  export function seasonOfDay(day: number): string;
  export function seasonDay(day: number): number;
  export function seasonAt(t: number): string;
  export function isNight(t: number): boolean;
  export function daylight(t: number): number;
}

declare module "*engine/core/weather.js" {
  export const WEATHER: Record<string, Record<string, number | string>>;
  export const WEATHER_DAILY: string[];
  export function weatherOfDay(seed: number, day: number): string;
  export function weatherAt(seed: number, t: number): { code: string; chill: number };
  export function wx(s: { wseed: number; time: number }): Record<string, number | string>;
  export function turnNote(from: string, to: string): string | null;
}

declare module "*engine/world/animals.js" {
  export const ANIMALS: Record<string, {
    homes: string[]; spots: number; shore?: boolean; hunt?: number;
    meat?: number; hide?: boolean; shell?: boolean; feathers?: number;
    sign: string; note: string;
  }>;
  export function animals(world: { seed: number; rows: string[] }): { x: number; y: number; kind: string }[];
}

declare module "*engine/world/depletion.js" {
  export const STOCKS: Record<string, { cap: number; back: number }>;
  export const SPENT_MSG: Record<string, string>;
}

declare module "*engine/items/clothing.js" {
  export const GARMENTS: Record<string, { name: string; slot: string; warm: number; rain: number; life: number; make?: Record<string, number> }>;
  export const MAX_WARM: number;
  export const MAX_RAIN: number;
}
declare module "*engine/items/traps.js" {
  export const TRAPS: Record<string, { name: string; make: Record<string, number>; uses: number; rate: number; food: string; stock: string }>;
  export const MAX_TRAPS: number;
  export const TRAP_CAP: number;
}
declare module "*engine/actors/predators.js" {
  export const PREDATORS: { fromDay: number; rough: number; calm: number; shelter: number; raw: number; wake: number };
}
declare module "*engine/actors/dog.js" {
  export const DOG: Record<string, number>;
  export const DOG_FOOD: Record<string, { gain: number; trust: number }>;
}
