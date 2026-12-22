// Eras (plan.md section 17, ERA-1). The game has no ending, only eras;
// an era lasts 3 or 4 host generations, one for each host the voice
// loses to death. Years are labels only: nothing computes them from
// play days. Leaf: numbers and pure functions; sim/era.ts writes.

export interface EraState {
  index: number; // 0 = early medieval, where the game opens
  generation: number; // hosts lost to death in this era
  length: number; // generations this era lasts, 0 until first rolled
  year: number; // label year, negative = BC
  since?: number; // game day the era opened on, omitted when 0
}

// Label year each era opens on (early medieval, high medieval,
// renaissance).
export const ERA_START_YEAR: readonly number[] = [500, 1000, 1400];
export const ERA_LENGTH_MIN = 3;
export const ERA_LENGTH_MAX = 4;

export function startEra(): EraState {
  return { index: 0, generation: 0, length: 0, year: ERA_START_YEAR[0] as number };
}

// A private mix of small numbers: it never moves the sim PRNG, so old
// replays stay as they were.
function mix(seed: number, salt: number): number {
  let h = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

const between = (h: number, min: number, max: number): number => min + (h % (max - min + 1));

// A seeded whole number in min..max for any salt; shared by the small rolls
// around eras (old age, rivals). Never touches the sim PRNG.
export function rollBetween(seed: number, salt: number, min: number, max: number): number {
  return between(mix(seed, salt), min, max);
}

// Seeded by world and era.
export function rollEraLength(seed: number, index: number): number {
  return between(mix(seed, index), ERA_LENGTH_MIN, ERA_LENGTH_MAX);
}

// Years that pass at a leap after a death (ERA-2).
export const LEAP_YEARS_MIN = 2;
export const LEAP_YEARS_MAX = 6;
export function rollLeapYears(seed: number, index: number, generation: number): number {
  return between(mix(seed, 100 * (index + 1) + generation), LEAP_YEARS_MIN, LEAP_YEARS_MAX);
}

// Extra years a dormant voice sleeps through (ERA-3). `hosts` tells
// one sleep from the next.
export const DORMANT_YEARS_MIN = 1;
export const DORMANT_YEARS_MAX = 3;
export function rollDormantYears(seed: number, hosts: number): number {
  return between(mix(seed, 5000 + hosts), DORMANT_YEARS_MIN, DORMANT_YEARS_MAX);
}

// What the era card and the Log say (ERA-4). Era wording lives here.
export const ERA_NAMES: readonly string[] = ["Early medieval", "High medieval", "Renaissance"];
// The last era the game moves into; later ones are not designed yet, and
// generations only keep counting there.
export const LAST_OPEN_ERA = 2;
export const ERA_LINES: Readonly<Record<number, readonly string[]>> = {
  1: [
    "The voice slept in the ground while lords raised their halls.",
    "The roads are busier now, and the steward knows the village by name.",
    "More travellers stop here, and the smiths speak of a plough with an iron share.",
  ],
  2: [
    "The voice slept while the old halls fell and towns grew rich.",
    "Peddlers carry printed sheets now, and some in the village can read them.",
    "Men speak of glass that brings far things near, and of iron that counts the hours.",
  ],
};

// Busier roads bring more people to the village (ERA-5): the share of the
// neighbour arrival chance by era index; the first era is the base.
export const ERA_ARRIVAL_SHARE: readonly number[] = [1, 1.5, 1.5];
export const eraArrivalShare = (index: number): number =>
  ERA_ARRIVAL_SHARE[Math.min(ERA_ARRIVAL_SHARE.length - 1, Math.max(0, Math.floor(index)))] as number;

// A new generation does not remember the last daimon: at an era change the
// taint the voice carries is halved (ERA-5).
export const ERA_TAINT_KEEP = 0.5;
export function fadedTaint(value: number): number {
  return Math.floor(value * ERA_TAINT_KEEP);
}

export function eraOver(era: EraState): boolean {
  return era.index < LAST_OPEN_ERA && era.length > 0 && era.generation >= era.length;
}

// The long jump: the next era opens, its own count not yet begun.
export function nextEra(era: EraState): EraState {
  const index = era.index + 1;
  return { index, generation: 0, length: 0, year: Math.max(era.year, ERA_START_YEAR[index] as number) };
}

export const yearLabel = (year: number): string =>
  year < 0 ? `${-year} BC` : `AD ${Math.max(1, year)}`;

const whole = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : fallback;

// Old saves have no era: they start in era 0. Zero values are kept so
// the save-hash round trip holds.
export function cleanEra(value: unknown): EraState {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return startEra();
  const raw = value as Record<string, unknown>;
  const index = Math.min(ERA_START_YEAR.length - 1, Math.max(0, whole(raw.index, 0)));
  const length = whole(raw.length, 0);
  const since = Math.max(0, whole(raw.since, 0));
  return {
    ...(since > 0 ? { since } : {}),
    index,
    generation: Math.max(0, whole(raw.generation, 0)),
    length: length >= ERA_LENGTH_MIN && length <= ERA_LENGTH_MAX ? length : 0,
    // Saves from the Roman start carry older years: lift them to the era's own.
    year: Math.max(ERA_START_YEAR[index] as number, whole(raw.year, ERA_START_YEAR[index] as number)),
  };
}
