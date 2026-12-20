// Character creation (S6-T1 part B, deferred from Slice 4):
// name, age, background, six stats and social traits bought
// with points, ported from engine/character/character.js and
// the candidate budget in rules/companions.ts. Stats run 1..5,
// 3 average; a step up costs 2 points, a step down buys points
// back; traits cost as listed. Pure validation; the sim
// applies a sheet to the hero at new game.

import type { CharStats } from "./bonds.ts";
import { STAT_KEYS, clamp, defaultStats } from "./bonds.ts";
import { BACKGROUNDS, CHAR_POINTS, STAT_COST, TRAIT_COSTS, candidateSpent } from "./companions.ts";

export const AGE_MIN = 16;
export const AGE_MAX = 70;
export const AGE_DEFAULT = 30;
export const STAT_MIN = 1;
export const STAT_MAX = 5;

export const STAT_INFO: Readonly<Record<keyof CharStats, { name: string; info: string }>> = {
  int: { name: "Intelligence", info: "learns faster, works more out unaided, thinks further ahead" },
  intuition: { name: "Intuition", info: "finds food, senses danger, reads weather and dreams" },
  strength: { name: "Strength", info: "brings back more wood and meat and fights better, but eats more" },
  endurance: { name: "Endurance", info: "more health, tires and chills slower" },
  dex: { name: "Dexterity", info: "better and quicker work, quieter feet" },
  will: { name: "Willpower", info: "hunger, pain and illness hamper him less; bad news lands softer" },
};
export const BACKGROUND_INFO: Readonly<Record<string, { name: string; info: string }>> = {
  farmer: { name: "Farmer", info: "Knows the fields, the seasons and what grows wild." },
  shepherd: { name: "Shepherd", info: "Quiet on the hills, knows herbs and weather." },
  potter: { name: "Potter", info: "Clay, kilns and patient hands." },
  smith: { name: "Smith's help", info: "Has blown the bellows and held the tongs." },
  woodcutter: { name: "Woodcutter", info: "Fells and splits timber for the village." },
  castaway: { name: "Castaway", info: "Nobody in particular. No special training." },
  survivalist: { name: "Survivalist", info: "Knows to boil water, cook meat and keep off the bare ground." },
  hunter: { name: "Hunter", info: "Quiet feet and a steady hand." },
  fisher: { name: "Fisher", info: "Grew up on boats." },
  medic: { name: "Medic", info: "Knows what dirty water does to a body." },
  office: { name: "Office worker", info: "Has never lit a fire without a lighter." },
};
export const TRAIT_INFO: Readonly<Record<string, { name: string; up: string; down: string }>> = {
  loyal: { name: "Loyal", up: "sticks with the party, forgives a rough leader longer", down: "slow to walk away from a bad situation" },
  fairMinded: { name: "Fair-minded", up: "trusted to share things out evenly", down: "hates favoritism, including their own" },
  pragmatic: { name: "Pragmatic", up: "judges a plan by whether it works", down: "little patience for comfort or ceremony" },
  stubborn: { name: "Stubborn", up: "hard to shift once set on a course", down: "resists being talked round" },
  proud: { name: "Proud", up: "carries themselves like a leader", down: "resents taking orders" },
  wary: { name: "Wary", up: "slow to trust strangers and schemes", down: "starts every alliance at arm's length" },
  cautious: { name: "Cautious", up: "sees to hunger, thirst and rest early", down: "stops often, so gets less done" },
  reckless: { name: "Reckless", up: "pushes on and gets more done", down: "leaves food, water and rest late" },
};

export interface CharacterSheet {
  name: string;
  age: number;
  background: string;
  traits: string[];
  stats: CharStats;
}
export const defaultSheet = (): CharacterSheet => ({
  name: "", age: AGE_DEFAULT, background: "farmer",
  traits: [], stats: defaultStats(),
});
export const sheetSpent = (sheet: CharacterSheet): number =>
  candidateSpent(sheet.traits, sheet.stats);
export const sheetPointsLeft = (sheet: CharacterSheet): number =>
  CHAR_POINTS - sheetSpent(sheet);

// A sheet from untrusted input (old character clean()): junk
// falls back, stats/age clamp, unknown traits drop, cautious
// and reckless cancel, and an overspent sheet is cut back to
// what the budget allows (negative traits kept, stats capped
// at average) rather than refused outright.
export function cleanSheet(value: unknown, forgive = true): CharacterSheet {
  const o = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const clampInt = (v: unknown, lo: number, hi: number, d: number): number =>
    typeof v === "number" && Number.isFinite(v)
      ? clamp(Math.round(v), lo, hi) : d;
  const statsIn = (o.stats && typeof o.stats === "object" ? o.stats : o) as Record<string, unknown>;
  const stats = defaultStats();
  for (const k of STAT_KEYS) stats[k] = clampInt(statsIn[k], STAT_MIN, STAT_MAX, 3);
  let traits = [...new Set(Array.isArray(o.traits) ? o.traits : [])]
    .filter((t): t is string => typeof t === "string" && Object.hasOwn(TRAIT_COSTS, t))
    .sort();
  if (traits.includes("cautious") && traits.includes("reckless")) {
    traits = traits.filter((t) => t !== "cautious" && t !== "reckless");
  }
  const sheet: CharacterSheet = {
    name: typeof o.name === "string" ? o.name.trim().slice(0, 30) : "",
    age: clampInt(o.age, AGE_MIN, AGE_MAX, AGE_DEFAULT),
    background: typeof o.background === "string" && BACKGROUNDS[o.background]
      ? o.background : "farmer",
    traits,
    stats,
  };
  if (forgive && sheetSpent(sheet) > CHAR_POINTS) {
    sheet.traits = sheet.traits.filter((t) => (TRAIT_COSTS[t] ?? 0) < 0);
    for (const k of STAT_KEYS) sheet.stats[k] = Math.min(sheet.stats[k], 3);
  }
  return sheet;
}

// Why a sheet cannot start a game, or null. The creation sheet
// shows this live; cleanSheet is the forgiving save-side read.
export function sheetProblem(sheet: CharacterSheet): string | null {
  if (sheetSpent(sheet) > CHAR_POINTS) {
    return `That sheet spends ${sheetSpent(sheet)} of ${CHAR_POINTS} points. ` +
      "Drop a trait or lower a stat (a step down buys points back).";
  }
  return null;
}

// Derived body numbers the sim wires now (old character mods,
// the shares this game reads): endurance and age move max HP,
// willpower damps mood's bad drivers (grit), intelligence
// speeds learning (xp multiplier).
export const sheetMaxHp = (sheet: CharacterSheet): number =>
  Math.max(10, 20 + 2 * (sheet.stats.endurance - 3) - (sheet.age > 50 ? 3 : 0));
export const gritOf = (stats: CharStats): number =>
  clamp(1 - 0.1 * (stats.will - 3), 0.5, 1.5);
export const learnMulOf = (stats: CharStats): number =>
  [0.5, 0.75, 1, 1.25, 1.5][clamp(stats.int, 1, 5) - 1] as number;
export { CHAR_POINTS, STAT_COST };
