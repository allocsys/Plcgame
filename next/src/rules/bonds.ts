// Bonds and mood (plan.md Slice 4, S4-T3): relation toward the
// leader, derived leading/charisma, and morale bands/effects,
// ported from engine/actors/bond.js and engine/character/mood.js
// (bands, drift, party drivers; named buff effects are Slice 6
// parity). Pure data and pure functions; the sim owns mutation.

export interface CharStats {
  int: number;
  intuition: number;
  strength: number;
  endurance: number;
  dex: number;
  will: number;
}
export const STAT_KEYS: readonly (keyof CharStats)[] = [
  "int", "intuition", "strength", "endurance", "dex", "will",
];
export const defaultStats = (): CharStats => ({
  int: 3, intuition: 3, strength: 3, endurance: 3, dex: 3, will: 3,
});

// The slice of a person relation/persuasion reads.
export interface PersonLike {
  traits: readonly string[];
  background: string;
  stats: CharStats;
}
export const hasTrait = (person: PersonLike, trait: string): boolean =>
  person.traits.includes(trait);

export const clamp = (n: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, n));

// Relation toward the hero: bond (trust, liking) and respect (the
// lead is credible), both 0..100, grievance held against the
// leader, old ticks spent near the party, and shared meals.
export interface RelState {
  bond: number;
  respect: number;
  grievance: number;
  together: number;
  meals: number;
}

export const REL_BASE = { bond: 45, respect: 45 };
// What a companion's own traits do to how they start toward a leader.
const OWN: Readonly<Record<string, [number, number]>> = {
  loyal: [12, 4], wary: [-12, -4], proud: [-6, -8], stubborn: [-2, -6],
  fairMinded: [4, 0], pragmatic: [0, 4], cautious: [-4, 0], reckless: [2, -2],
};
// What the hero's traits do to how a newcomer first reads them.
const HERO: Readonly<Record<string, [number, number]>> = {
  loyal: [6, 2], fairMinded: [5, 3], pragmatic: [0, 3],
  proud: [-5, -2], wary: [-4, 0], stubborn: [-2, 2],
};
// A leader whose background fits the island starts credible; a
// companion with that background of their own needs less leading.
const LEAD_BG: Readonly<Record<string, number>> = {
  survivalist: 8, medic: 8, hunter: 5, fisher: 5, castaway: 0, office: -6,
  farmer: 0, shepherd: 2, potter: 0, smith: 4, woodcutter: 3,
};
const OWN_BG: Readonly<Record<string, number>> = {
  survivalist: -4, hunter: -2, fisher: -2, medic: -2, castaway: 0, office: 3,
  farmer: 0, shepherd: 0, potter: 1, smith: -1, woodcutter: -1,
};

// Starting relation of a companion toward a hero (either may be
// null: a lone actor's placeholder, or an unknown leader).
export function startRel(char: PersonLike | null, hero: PersonLike | null): RelState {
  let bond = REL_BASE.bond;
  let respect = REL_BASE.respect;
  for (const t of char?.traits ?? []) {
    const d = OWN[t];
    if (d) { bond += d[0]; respect += d[1]; }
  }
  for (const t of hero?.traits ?? []) {
    const d = HERO[t];
    if (d) { bond += d[0]; respect += d[1]; }
  }
  if (hero) {
    respect += LEAD_BG[hero.background] ?? 0;
    if (char && hero.background && char.background === hero.background) bond += 6;
  }
  if (char) respect += OWN_BG[char.background] ?? 0;
  return {
    bond: clamp(bond, 0, 100), respect: clamp(respect, 0, 100),
    grievance: 0, together: 0, meals: 0,
  };
}

// Saved rel, validated field by field (old cleanRel): junk starts
// from the trait/background defaults.
export function cleanRel(value: unknown, char: PersonLike | null, hero: PersonLike | null): RelState {
  const base = startRel(char, hero);
  const o = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const num = (x: unknown, d: number): number =>
    typeof x === "number" && Number.isFinite(x) ? clamp(Math.round(x * 10) / 10, 0, 100) : d;
  const count = (x: unknown, hi: number): number =>
    Number.isInteger(x) && (x as number) > 0 ? Math.min(x as number, hi) : 0;
  return {
    bond: num(o.bond, base.bond), respect: num(o.respect, base.respect),
    grievance: num(o.grievance, 0), together: count(o.together, 100000),
    meals: count(o.meals, 10000),
  };
}

// Derived leader scores from the stats (no charisma stat in the
// old game; pull terms map onto will/intuition/int + traits/bg).
// Each is roughly 1..5, 3 average.
export function leading(char: PersonLike | null): number {
  if (!char) return 3;
  return clamp(
    char.stats.will + (LEAD_BG[char.background] ?? 0) / 8 +
      (hasTrait(char, "stubborn") ? 0.5 : 0) + (hasTrait(char, "loyal") ? 0.3 : 0),
    1, 5.5,
  );
}
export function charisma(char: PersonLike | null): number {
  if (!char) return 3;
  return clamp(
    (char.stats.intuition + char.stats.will) / 2 +
      (hasTrait(char, "fairMinded") ? 0.4 : 0) + (hasTrait(char, "loyal") ? 0.3 : 0) +
      (hasTrait(char, "proud") ? 0.3 : 0) - (hasTrait(char, "wary") ? 0.4 : 0),
    1, 5.5,
  );
}

// Relation events: [bond, respect] deltas. Negative kinds also
// raise grievance; positive kinds amend it faster than slights
// raise it (old applyRelEvent).
export const REL_EVENTS: Readonly<Record<string, [number, number]>> = {
  sharedMeal: [3, 1], rescue: [12, 8], helped: [5, 3], promiseKept: [5, 6],
  planWorked: [4, 5], sharedLoot: [4, 2], timeTogether: [1, 0],
  injuryCaused: [-10, -6], brokenPromise: [-9, -7], fight: [-14, -8],
  refusal: [-2, 0], planFailed: [-2, -4], leftBehind: [-20, -15],
  exposure: [-12, -8],
};
export type RelEventKind = keyof typeof REL_EVENTS;
// Time together alone warms bond only up to "close" and only while
// the party does not read the hero as selfish: past that, bond has
// to be earned (meals, help, fair treatment), not waited out.
export const TOGETHER_BOND_CAP = 60;
export const TOGETHER_MIN_CONDUCT = 40;

// The relation after one event (scale multiplies the deltas).
export function relAfterEvent(rel: RelState, kind: string, scale = 1): RelState {
  const d = REL_EVENTS[kind];
  if (!d) return rel;
  const k = Number.isFinite(scale) ? clamp(scale, 0, 3) : 1;
  return {
    bond: clamp(rel.bond + d[0] * k, 0, 100),
    respect: clamp(rel.respect + d[1] * k, 0, 100),
    grievance: d[0] < 0
      ? clamp(rel.grievance - d[0] * k * 0.6, 0, 100)
      : clamp(rel.grievance - d[0] * k * 0.8, 0, 100),
    together: rel.together,
    meals: rel.meals + (kind === "sharedMeal" ? 1 : 0),
  };
}

// ---- Effects helpers (old bond.js thresholds, untuned) ----
// General willingness to go along, 0..1.
export const willingness = (rel: RelState, traits: readonly string[]): number =>
  clamp(0.2 + rel.bond * 0.005 + rel.respect * 0.003 - rel.grievance * 0.003 +
    (traits.includes("loyal") ? 0.08 : 0), 0, 1);
// Hand over their last food/water: high bond, or loyal, not estranged.
export const willShareLast = (rel: RelState, traits: readonly string[]): boolean =>
  rel.bond >= 60 || (traits.includes("loyal") && rel.bond >= 40);
export const willHelp = (rel: RelState, traits: readonly string[]): boolean =>
  willingness(rel, traits) >= 0.45;
export const refusesToLeave = (rel: RelState, traits: readonly string[]): boolean =>
  rel.bond >= 75 || (traits.includes("loyal") && rel.bond >= 55);
// Chance a bad moment turns into a fight: very low bond and mood.
export function fightChance(rel: RelState, traits: readonly string[], mood = 55): number {
  if (rel.bond >= 25 || mood >= 40) return 0;
  let p = (25 - rel.bond) / 100 + (40 - mood) / 200 + rel.grievance / 400;
  if (traits.includes("proud") || traits.includes("stubborn")) p += 0.05;
  if (traits.includes("loyal")) p -= 0.05;
  return clamp(p, 0, 0.6);
}
export const bondLabel = (bond: number): string =>
  bond >= 75 ? "devoted" : bond >= 60 ? "close" : bond >= 45 ? "steady"
    : bond >= 30 ? "strained" : bond >= 15 ? "hostile" : "done with you";
export const respectLabel = (respect: number): string =>
  respect >= 75 ? "admired" : respect >= 60 ? "trusted" : respect >= 45 ? "credible"
    : respect >= 30 ? "doubted" : "dismissed";

// ---- Mood (old mood.js bands and party drivers) ----
export const MOOD_START = 55;
export const MOOD_DRIFT = 0.4; // per old tick toward the target

export interface MoodBand { kind: string; under: number; pace: number; odds: number }
export const MOOD_BANDS: readonly MoodBand[] = [
  { kind: "despairing", under: 20, pace: 1.1, odds: -0.04 },
  { kind: "low", under: 40, pace: 1.05, odds: -0.02 },
  { kind: "steady", under: 60, pace: 1, odds: 0 },
  { kind: "hopeful", under: 80, pace: 0.97, odds: 0.02 },
  { kind: "elated", under: 101, pace: 0.94, odds: 0.035 },
];
export const moodBand = (mood: number): MoodBand =>
  MOOD_BANDS.find((b) => mood < b.under) ?? (MOOD_BANDS[MOOD_BANDS.length - 1] as MoodBand);
// Work-time multiplier from mood alone (>1 slower), fed into
// rules/actions.ts pace as moodPaceMul.
export const moodPace = (mood: number): number => moodBand(mood).pace;
export const moodOdds = (mood: number): number => moodBand(mood).odds;
// Morale beyond pace (old mood.js): refusal chance and follow pull.
export const moodRefusalChance = (mood: number): number =>
  clamp((45 - mood) / 150, 0, 0.35);
export const moodFollowWillingness = (mood: number): number =>
  clamp(0.35 + mood / 150, 0, 1);

export interface MoodContext {
  weather: string;
  fire: boolean;
  party: number;
  bond?: number;
  grievance?: number;
  sharedMeal?: boolean;
  conduct?: number; // perceived conduct
  traits: readonly string[];
  dog?: boolean;
  injury: number;
  illness: number;
  needs: { hunger: number; thirst: number; warmth: number; energy: number };
}

const SKY: Readonly<Record<string, number>> = {
  calm: 8, clear: 4, overcast: 0, fog: -6, drizzle: -3, rain: -5,
  heat: -6, cold: -5, storm: -10, thunder: -11,
};

// Where mood is heading (old mood.js target, the drivers this
// slice can supply: sky, fire, body, needs, and the party read).
// Cover/meals/discoveries join with their systems in Slice 6.
export function moodTarget(ctx: MoodContext): number {
  let total = 50 + (SKY[ctx.weather] ?? 0);
  if (ctx.fire) total += 4;
  total -= 6 * ctx.injury + 7 * ctx.illness;
  for (const value of [ctx.needs.hunger, ctx.needs.thirst, ctx.needs.warmth, ctx.needs.energy]) {
    total += value < 20 ? -6 : value < 35 ? -3 : 0;
  }
  if (ctx.dog) total += 8;
  if (ctx.party > 1) {
    total += 6; // company
    if (ctx.bond !== undefined) total += clamp((ctx.bond - 50) / 5, -10, 10);
    if (ctx.grievance) total -= Math.min(10, ctx.grievance / 4);
    if (ctx.sharedMeal) total += 4;
    if (ctx.conduct !== undefined) total += clamp((ctx.conduct - 50) / 10, -5, 5);
    if (ctx.traits.includes("loyal")) total += 2;
    if (ctx.traits.includes("wary")) total -= 2;
    if (ctx.traits.includes("proud") && (ctx.grievance ?? 0) > 15) total -= 3;
  }
  return clamp(total, 0, 100);
}

// One old tick of mood: drift toward the target, never jittering.
export const moodAfterTick = (mood: number, target: number): number =>
  clamp(mood + clamp(target - mood, -MOOD_DRIFT, MOOD_DRIFT), 0, 100);
