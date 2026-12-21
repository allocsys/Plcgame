// Eras (plan.md section 17, ERA-1). The game has no ending, only eras;
// an era lasts 3 or 4 host generations, one for each host the voice
// loses to death. Years are labels only: nothing computes them from
// play days. Leaf: numbers and pure functions; sim/era.ts writes.

export interface EraState {
  index: number; // 0 = early Roman, the only era built
  generation: number; // hosts lost to death in this era
  length: number; // generations this era lasts, 0 until first rolled
  year: number; // label year, negative = BC
}

// Label year each era opens on (early Roman, late Roman, early
// medieval, high medieval, renaissance).
export const ERA_START_YEAR: readonly number[] = [-100, 100, 500, 1000, 1400];
export const ERA_LENGTH_MIN = 3;
export const ERA_LENGTH_MAX = 4;

export function startEra(): EraState {
  return { index: 0, generation: 0, length: 0, year: ERA_START_YEAR[0] as number };
}

// Seeded by world and era, from a private mix: it never moves the sim
// PRNG, so old replays stay as they were.
export function rollEraLength(seed: number, index: number): number {
  let h = (seed ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return ERA_LENGTH_MIN + (h % (ERA_LENGTH_MAX - ERA_LENGTH_MIN + 1));
}

const whole = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : fallback;

// Old saves have no era: they start in era 0. Zero values are kept so
// the save-hash round trip holds.
export function cleanEra(value: unknown): EraState {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return startEra();
  const raw = value as Record<string, unknown>;
  const index = Math.min(ERA_START_YEAR.length - 1, Math.max(0, whole(raw.index, 0)));
  const length = whole(raw.length, 0);
  return {
    index,
    generation: Math.max(0, whole(raw.generation, 0)),
    length: length >= ERA_LENGTH_MIN && length <= ERA_LENGTH_MAX ? length : 0,
    year: whole(raw.year, ERA_START_YEAR[index] as number),
  };
}
