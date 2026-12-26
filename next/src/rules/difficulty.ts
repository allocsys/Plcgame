// The suspicion-rate difficulty (plan.md roadmap P8-2). The player
// picks how fast the host grows wary: gentle, normal or harsh. It
// scales only the suspicion the voice gains, so strain, fit and every
// other rule stay the same. Normal is the default and what the
// balance was tuned on. A leaf: numbers and pure formulas, no RNG.

export const DIFFICULTIES = ["gentle", "normal", "harsh"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const DEFAULT_DIFFICULTY: Difficulty = "normal";

// x the suspicion a thought would gain.
export const SUSPICION_RATE: Readonly<Record<Difficulty, number>> = {
  gentle: 0.6,
  normal: 1,
  harsh: 1.4,
};

// New play (plan.md section 6): x the hero's need drain, the damage he
// takes and the hold the daimon gains.
export const HARDNESS: Readonly<Record<Difficulty, number>> = {
  gentle: 0.7,
  normal: 1,
  harsh: 1.3,
};

export function difficultyOf(value: unknown): Difficulty | null {
  return DIFFICULTIES.find((d) => d === value) ?? null;
}

export const suspicionRate = (level: Difficulty): number => SUSPICION_RATE[level];

// Save backfill: anything unknown loads as normal.
export const cleanDifficulty = (value: unknown): Difficulty => difficultyOf(value) ?? DEFAULT_DIFFICULTY;
