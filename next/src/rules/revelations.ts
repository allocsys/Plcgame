// Revelations (plan.md section 7): the strongest nudges and the
// riskiest. P6 starts with Insight, a skill leap. Pure rules; the sim
// in sim/revelation.ts does the rolling and the mutating.
import { SKILLS, SKILL_MAX_LEVEL, SKILL_XP_PER_LEVEL_SQUARED, skillLevelFromXp } from "./actions.ts";
import type { SkillName } from "./actions.ts";
import { STAT_KEYS, clamp } from "./bonds.ts";
import type { CharStats } from "./bonds.ts";
import { STAT_MAX } from "./character.ts";
import { STEPS_PER_DAY } from "./time-scale.ts";

// Suspicion an Insight adds when it lands (plan.md section 6).
export const INSIGHT_SUSPICION = 15;

export function isSkillName(value: unknown): value is SkillName {
  return SKILLS.some((s) => s === value);
}

function xpOf(xp: number | undefined): number {
  return typeof xp === "number" && Number.isFinite(xp) && xp > 0 ? xp : 0;
}

// How much it feels like his own idea: closer when he already knows
// the craft a little. A novice is a stretch, a veteran a small step.
export function insightFit(xp: number | undefined): number {
  return clamp(0.3 + 0.1 * skillLevelFromXp(xp), 0, 1);
}

// The xp that lifts him to the start of the next level, or 0 when the
// skill is already at its top (level n starts at 10 * n^2 xp).
export function insightXp(xp: number | undefined): number {
  const level = skillLevelFromXp(xp);
  if (level >= SKILL_MAX_LEVEL) return 0;
  return SKILL_XP_PER_LEVEL_SQUARED * (level + 1) * (level + 1) - xpOf(xp);
}

// Gift (plan.md section 7): a permanent +1 to one stat. Rare, with a
// hard cooldown, and the loudest thing the voice can do.
export const GIFT_SUSPICION = 25;
export const GIFT_COOLDOWN_STEPS = 3 * STEPS_PER_DAY;

export function isStatKey(value: unknown): value is keyof CharStats {
  return STAT_KEYS.some((k) => k === value);
}

// Whether a stat can still rise (stats top out at STAT_MAX).
export const canGift = (stat: number): boolean => stat < STAT_MAX;

// A weak stat is the easier one to believe in: fit 0.5 at 1 down to
// 0.1 at the top. Never a natural thought, so always a stretch.
export function giftFit(stat: number): number {
  return clamp(0.6 - 0.1 * stat, 0.1, 0.5);
}

// The cooldown is hard: no Gift within three days of the last one.
export function giftReady(last: number | null, step: number): boolean {
  return last === null || step - last >= GIFT_COOLDOWN_STEPS;
}
