// The hero's household and the basic village start (plan.md 16, VILLAGE-3).
// A villager wakes in his own house with one of his kin beside him, a roof,
// a hearth and a few hand tools, nothing more: the voice is what pushes the
// village forward. Pure data and pure functions; the sim places it all.

import type { Candidate } from "./companions.ts";
import { BACKGROUNDS, generateCandidate } from "./companions.ts";
import { seeded } from "./weather.ts";

export type Kin = "spouse" | "sibling" | "parent" | "child";

export interface HouseholdMember {
  kin: Kin;
  candidate: Candidate;
}

// Kin are close from day one: well above a stranger's start (45).
export const KIN_BOND = 72;
export const KIN_RESPECT = 60;
export const KIN_MOOD = 60;

// One kin joins; the other party slot stays open for a neighbour (PARTY_CAP 3).
export const HOUSEHOLD_SIZE = 1;

// The house: a roof with room for three, lightly insulated, and a cold hearth.
export const HOUSE = { cap: 3, ins: 1 } as const;

// The basic start: what any household would have on a shelf, no surplus.
export const START_PACK: Readonly<Record<string, number>> = { wood: 3, dried: 2, pot: 1, grain: 2 };
export const START_TOOLS: Readonly<Record<string, number>> = { axe: 30, knife: 40 };
export const KIN_PACK: Readonly<Record<string, number>> = { wood: 2, dried: 1 };
export const KIN_TOOLS: Readonly<Record<string, number>> = { knife: 40 };

const TRADES: readonly string[] = Object.keys(BACKGROUNDS).filter((k) => (BACKGROUNDS[k]?.weight ?? 0) > 0);

// The trade a hero gets when he skips the creation sheet, from the seed alone.
export function tradeOfSeed(seed: number): string {
  const rng = seeded(((Number.isInteger(seed) ? seed : 1) ^ 0x7f4a7c15) >>> 0);
  return TRADES[Math.floor(rng() * TRADES.length) % TRADES.length] ?? "farmer";
}

// Which kin fit a hero of this age: a young hero lives with a sibling or a
// parent, a grown one with a spouse, a sibling or a grown child.
export function kinOptions(heroAge: number): Kin[] {
  if (heroAge < 24) return ["sibling", "parent"];
  if (heroAge < 38) return ["spouse", "sibling", "parent"];
  return ["spouse", "sibling", "child"];
}

const clampAge = (n: number): number => Math.max(16, Math.min(70, Math.round(n)));

export function kinAge(kin: Kin, heroAge: number, roll: number): number {
  switch (kin) {
    case "spouse": return clampAge(heroAge + roll * 7 - 3);
    case "sibling": return clampAge(heroAge + roll * 11 - 5);
    case "parent": return clampAge(heroAge + 24 + roll * 6);
    case "child": return clampAge(heroAge - 22 - roll * 4);
  }
}

// The household from the seed and the finished hero sheet. Names are distinct
// from the hero's; a grown child learned the hero's trade.
export function householdOf(
  seed: number,
  hero: { name: string; age: number; background: string },
): HouseholdMember[] {
  const rng = seeded(((Number.isInteger(seed) ? seed : 1) ^ 0x2545f491) >>> 0);
  const options = kinOptions(hero.age);
  const members: HouseholdMember[] = [];
  const taken = [hero.name];
  for (let i = 0; i < HOUSEHOLD_SIZE; i++) {
    const kin = options[Math.floor(rng() * options.length) % options.length] ?? "sibling";
    const candidate = generateCandidate(rng, taken);
    candidate.age = kinAge(kin, hero.age, rng());
    if (kin === "child") candidate.background = hero.background;
    taken.push(candidate.name);
    members.push({ kin, candidate });
  }
  return members;
}
