// Timed action definitions (plan.md 6.4, 12.3, 12.5): the duration table,
// which skill each action draws on, whether partial progress survives an
// interruption, and the old skill/condition scaling of how long an action
// takes (engine/run/acts.js SKILL_FAST, engine/run/conditions.js pace() and
// ticksFor()).
//
// Durations are real seconds at base skill, set for the new game in 12.5;
// the old tick costs are kept on each def for reference only. Every number
// is a named constant so durations can be tuned one by one (12.3).

import { LOW } from "./needs.ts";
import { secondsToSteps } from "./time-scale.ts";

// Duration tiers from plan.md 12.5.
export const QUICK_ACTION_SECONDS = 3; // drink, eat, stoke, fill (old 1 tick)
export const SHORT_ACTION_SECONDS = 6; // forage, gather, dig, boil, cook (old 2)
export const LONG_ACTION_SECONDS = 9; // chop, fish, light fire (old 3)
export const HUNT_SECONDS = 12; // hunt (old 4)
export const SHELTER_SECONDS = 18; // build a shelter (old 6)

// Each skill level takes SKILL_FAST off the time, never below half the base
// duration (old acts.js: SKILL_FAST 0.05, ticksFor floor ceil(t/2)) and
// never above double, however bad conditions get (ticksFor cap t*2).
export const SKILL_FAST = 0.05;
export const SKILL_STEP = 0.04; // chance per level; used when yields land
export const MIN_DURATION_SHARE = 0.5;
export const MAX_DURATION_SHARE = 2;
// A one-tick old action stayed one tick unless pace dragged it to two
// (ticksFor: f >= 1.5 doubles a 1-tick act). Quick actions keep that rule.
export const QUICK_DRAG_FACTOR = 1.5;

// Strain: injury, illness penalty, stiffness and freezing each slow work
// (old conditions.js strain(); WEAK_COST is the stiffness/cold share).
export const WEAK_COST = 0.05;
export const INJURY_STRAIN = 0.1;
// Pace bounds and weights (old conditions.js pace()).
export const PACE_MIN = 0.7;
export const PACE_MAX = 2;
export const PACE_STRAIN_WEIGHT = 2;
export const PACE_GLOOM_WEIGHT = 0.15;
export const PACE_WEATHER_WEIGHT = 2;
export const PACE_WORK_WEIGHT = 0.8;

// Skills (old character.js): level n starts at 10 * n^2 xp, capped at 10.
export const SKILL_MAX_LEVEL = 10;
export const SKILL_XP_PER_LEVEL_SQUARED = 10;
export const SKILLS = [
  "fishing",
  "hunting",
  "firemaking",
  "foraging",
  "building",
  "crafting",
  "cooking",
  "medicine",
  "sneaking",
  "fighting",
] as const;
export type SkillName = (typeof SKILLS)[number];

export function skillLevelFromXp(xp: number | undefined): number {
  if (!xp || !Number.isFinite(xp) || xp <= 0) return 0;
  return Math.min(SKILL_MAX_LEVEL, Math.floor(Math.sqrt(xp / SKILL_XP_PER_LEVEL_SQUARED)));
}

export interface ActionDef {
  id: string;
  // Real seconds at base skill in fair conditions (plan.md 12.5).
  seconds: number;
  // Old tick cost, reference only.
  oldTicks: number;
  // Skill that speeds this action, from the old action tables; null for
  // actions no skill helps (drink, eat, stoke, fill).
  skill: SkillName | null;
  // Worky actions are slowed by strain, dark and weather (old WORKY);
  // the rest always take their base time.
  worky: boolean;
  // Whether partial progress is kept when the action is interrupted
  // (plan.md 6.4). Work that stands where it was left (a half-chopped
  // tree, a half-built shelter, food on the fire) keeps its progress;
  // a mouthful, a cast line or a fled animal does not.
  keepProgress: boolean;
}

function def(
  id: string,
  seconds: number,
  oldTicks: number,
  skill: SkillName | null,
  worky: boolean,
  keepProgress: boolean,
): ActionDef {
  return { id, seconds, oldTicks, skill, worky, keepProgress };
}

// The 12.5 table. Skill/worky from engine/data/acts-*.js: chop draws on
// building in the old tables, gather and dig on foraging.
export const ACTION_DEFS: Readonly<Record<string, ActionDef>> = {
  drink: def("drink", QUICK_ACTION_SECONDS, 1, null, false, false),
  eat: def("eat", QUICK_ACTION_SECONDS, 1, null, false, false),
  stoke: def("stoke", QUICK_ACTION_SECONDS, 1, null, false, false),
  fill: def("fill", QUICK_ACTION_SECONDS, 1, null, false, false),
  forage: def("forage", SHORT_ACTION_SECONDS, 2, "foraging", true, true),
  gather: def("gather", SHORT_ACTION_SECONDS, 2, "foraging", true, true),
  dig: def("dig", SHORT_ACTION_SECONDS, 2, "foraging", true, true),
  boil: def("boil", SHORT_ACTION_SECONDS, 2, "cooking", true, true),
  cook: def("cook", SHORT_ACTION_SECONDS, 2, "cooking", true, true),
  chop: def("chop", LONG_ACTION_SECONDS, 3, "building", true, true),
  fish: def("fish", LONG_ACTION_SECONDS, 3, "fishing", true, false),
  fire: def("fire", LONG_ACTION_SECONDS, 3, "firemaking", true, false),
  hunt: def("hunt", HUNT_SECONDS, 4, "hunting", true, false),
  shelter: def("shelter", SHELTER_SECONDS, 6, "building", true, true),
};

export function actionDef(id: string): ActionDef | undefined {
  return Object.hasOwn(ACTION_DEFS, id) ? ACTION_DEFS[id] : undefined;
}

// Everything outside the action that bends its pace. Defaults are neutral:
// a healthy, warm, average-handed actor in daylight and calm weather.
// Weather, mood, clothing stiffness and traits fill their fields in as
// those systems port (Slices 2-3); warmth already comes from live needs.
export interface PaceInputs {
  injury?: number; // severity 0..3
  illnessPenalty?: number; // old conditions.js stage penalty
  stiff?: boolean; // stiff clothing (old clothing.js stiff())
  warmth?: number; // live warmth; below LOW strains work
  gritMul?: number; // willpower trait multiplier on strain
  gloom?: number; // 0 lit .. 1 pitch dark without fire or torch
  weatherWork?: number; // old weather wx().work penalty
  sheltered?: boolean; // cover keeps weather work penalties off
  workMod?: number; // trait/dexterity work bonus (old mods().work)
  moodPaceMul?: number; // old Mood.modifiers().pace
}

// How much conditions slow the actor: 1 is the usual pace (old strain()).
export function strainFactor(inputs: PaceInputs): number {
  const strain =
    INJURY_STRAIN * (inputs.injury ?? 0) +
    (inputs.illnessPenalty ?? 0) +
    (inputs.stiff ? WEAK_COST : 0) +
    ((inputs.warmth ?? LOW) < LOW ? WEAK_COST : 0);
  return strain * (inputs.gritMul ?? 1);
}

// Pace multiplier for an action: strain, dark and bad weather slow worky
// actions, good hands speed them; non-worky actions are never bent.
export function paceFactor(action: ActionDef, inputs: PaceInputs): number {
  if (!action.worky) return 1;
  const raw =
    (1 +
      PACE_STRAIN_WEIGHT * strainFactor(inputs) +
      PACE_GLOOM_WEIGHT * (inputs.gloom ?? 0) +
      (inputs.sheltered ? 0 : PACE_WEATHER_WEIGHT * (inputs.weatherWork ?? 0)) -
      PACE_WORK_WEIGHT * (inputs.workMod ?? 0)) *
    (inputs.moodPaceMul ?? 1);
  return Math.min(PACE_MAX, Math.max(PACE_MIN, raw));
}

// How long an action takes this actor, in steps: base seconds scaled by
// skill (each level SKILL_FAST faster) and pace, floored at half the base
// and capped at double (old ticksFor). Quick actions keep the old 1-tick
// rule: they only stretch when conditions drag them past QUICK_DRAG_FACTOR.
export function actionDurationSteps(
  action: ActionDef,
  skillLevel: number,
  inputs: PaceInputs = {},
): number {
  const baseSteps = secondsToSteps(action.seconds);
  const factor = (1 - SKILL_FAST * Math.max(0, skillLevel)) * paceFactor(action, inputs);
  if (action.oldTicks <= 1) {
    return factor >= QUICK_DRAG_FACTOR ? baseSteps * 2 : baseSteps;
  }
  const scaled = Math.round(baseSteps * factor);
  const floor = Math.ceil(baseSteps * MIN_DURATION_SHARE);
  const cap = baseSteps * MAX_DURATION_SHARE;
  return Math.min(cap, Math.max(floor, scaled));
}
