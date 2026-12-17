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
