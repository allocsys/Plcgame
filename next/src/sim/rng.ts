// Seeded PRNG (mulberry32). Its state is a uint32 kept inside the sim state,
// so a save or replay carries the exact stream position. Every random draw in
// sim/ and rules/ comes from here, in a fixed order.
export interface RngHolder {
  rng: number;
}

export function normalizeSeed(seed: number): number {
  return seed >>> 0;
}

// Advances holder.rng and returns a float in [0, 1).
export function nextFloat(holder: RngHolder): number {
  holder.rng = (holder.rng + 0x6d2b79f5) >>> 0;
  let t = holder.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// Integer in [0, bound). Bound must be a positive integer.
export function nextInt(holder: RngHolder, bound: number): number {
  return Math.floor(nextFloat(holder) * bound);
}
