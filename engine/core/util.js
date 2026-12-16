// Small shared helpers: clamping, integer checks, the seeded generator every
// reproducible roll comes from, and a list formatter for prose.

export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export const isInt = Number.isInteger;

// Small seeded generator so a world is reproducible from its seed.
export function seeded(seed) {
  let a = (isInt(seed) ? seed : 1) >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rollDie = (sides, rng = Math.random) => 1 + Math.floor(rng() * sides);

export const listOf = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];
