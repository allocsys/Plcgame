// Character levels and perks in new play (plan.md 18, RW-2c): xp from
// new crafts, days survived, fights and finished builds, cap 10, and one
// of two small perks a level. Numbers are provisional.

export const LEVEL_CAP = 10;
export const XP_NEW_CRAFT = 10;
export const XP_BUILD = 15;
export const XP_FIGHT = 10;
export const XP_SURVIVED = 20;

export type Perk = "chop" | "slot" | "warm" | "quiet";

export interface Growth {
  xp: number;
  perks: Perk[];
  made: string[]; // recipes already counted as new
}

export const PERK_INFO: Readonly<Record<Perk, { name: string; info: string }>> = {
  chop: { name: "Strong arms", info: "Chop trees 10% faster." },
  slot: { name: "Deep pockets", info: "One more bag slot." },
  warm: { name: "Thick skin", info: "Keep a little more warmth." },
  quiet: { name: "Soft step", info: "Predators notice you less." },
};

const PAIRS: readonly (readonly [Perk, Perk])[] = [
  ["chop", "slot"], ["warm", "quiet"], ["chop", "warm"],
  ["slot", "quiet"], ["chop", "quiet"], ["slot", "warm"],
];

// Total xp needed to stand at a level.
export const xpForLevel = (level: number): number =>
  30 * (level - 1) + 5 * (level - 1) * (level - 2);

export function levelFor(xp: number): number {
  let level = 1;
  while (level < LEVEL_CAP && xp >= xpForLevel(level + 1)) level += 1;
  return level;
}

// The two perks on offer now, or null when no pick is owed.
export function perkOffer(growth: Growth | undefined): readonly [Perk, Perk] | null {
  if (!growth || growth.perks.length >= levelFor(growth.xp) - 1) return null;
  return PAIRS[growth.perks.length % PAIRS.length] as readonly [Perk, Perk];
}

export const perkCount = (growth: Growth | undefined, perk: Perk): number =>
  growth?.perks.filter((p) => p === perk).length ?? 0;

export const chopShare = (growth: Growth | undefined, actionId: string): number =>
  actionId === "chop" ? 0.9 ** perkCount(growth, "chop") : 1;
export const perkWarmth = (growth: Growth | undefined): number => 0.05 * perkCount(growth, "warm");
export const perkRiskShare = (growth: Growth | undefined): number => 0.85 ** perkCount(growth, "quiet");
