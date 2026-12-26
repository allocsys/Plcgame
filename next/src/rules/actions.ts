// Timed action definitions (plan.md 6.4, 12.3, 12.5): the duration table,
// which skill each action draws on, whether partial progress survives an
// interruption, and the old skill/condition scaling of how long an action
// takes (engine/run/acts.js SKILL_FAST, engine/run/conditions.js pace() and
// ticksFor()).
//
// Durations are real seconds at base skill: the 12.5 starting values
// (3/6/9/12/18) retuned in S3-T6 to the 12.3 balance targets, where
// work takes long enough that keeping alive fills 40-70% of waking
// time (tools/balance-report.md);
// the old tick costs are kept on each def for reference only. Every number
// is a named constant so durations can be tuned one by one (12.3).

import { LOW } from "./needs.ts";
import { secondsToSteps } from "./time-scale.ts";

// Duration tiers: plan.md 12.5 starting values, retuned S3-T6.
export const QUICK_ACTION_SECONDS = 7; // drink, eat, stoke, fill (old 1 tick)
export const SHORT_ACTION_SECONDS = 20; // forage, gather, dig, boil, cook (old 2)
export const LONG_ACTION_SECONDS = 26; // chop, fish, light fire (old 3)
export const HUNT_SECONDS = 12; // hunt (old 4): a short stalk, then the strike; was 36 s of standing still
export const SHELTER_SECONDS = 52; // build a shelter (old 6)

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
// Skills with no safe way in (todo #17): fleeing a predator and surviving a
// boar charge or a snake bite teach fighting; grinding medicine teaches
// medicine without anyone having to be hurt.
export const FLEE_FIGHT_XP = 8;
export const MELEE_HUNT_FIGHT_XP = 6;
export const MAKE_MEDICINE_XP = 8;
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
  // Base success chance before skill, place and thinning (old act
  // tables `base`); null means the action always works.
  base: number | null;
  // Skills trained by doing it, success or failure (old `trains`).
  trains: readonly SkillName[];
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
  base: number | null = null,
  trains: readonly SkillName[] = [],
): ActionDef {
  return { id, seconds, oldTicks, skill, worky, keepProgress, base, trains };
}

// The action table. Skill/worky from engine/data/acts-*.js: chop draws on
// building in the old tables, gather and dig on foraging.
export const ACTION_DEFS: Readonly<Record<string, ActionDef>> = {
  drink: def("drink", QUICK_ACTION_SECONDS, 1, null, false, false),
  eat: def("eat", QUICK_ACTION_SECONDS, 1, null, false, false),
  stoke: def("stoke", QUICK_ACTION_SECONDS, 1, null, false, false),
  fill: def("fill", QUICK_ACTION_SECONDS, 1, null, false, false),
  forage: def("forage", SHORT_ACTION_SECONDS, 2, "foraging", true, true, 0.4, ["foraging"]),
  gather: def("gather", SHORT_ACTION_SECONDS, 2, "foraging", true, true, 0.85, ["foraging"]),
  dig: def("dig", SHORT_ACTION_SECONDS, 2, "foraging", true, true, 0.85, ["foraging"]),
  boil: def("boil", SHORT_ACTION_SECONDS, 2, "cooking", true, true, null, ["cooking"]),
  cook: def("cook", SHORT_ACTION_SECONDS, 2, "cooking", true, true, null, ["cooking"]),
  chop: def("chop", LONG_ACTION_SECONDS, 3, "building", true, true, 0.65, ["building"]),
  fish: def("fish", LONG_ACTION_SECONDS, 3, "fishing", true, false, 0.5, ["fishing"]),
  fire: def("fire", LONG_ACTION_SECONDS, 3, "firemaking", true, false, 0.8, ["firemaking"]),
  hunt: def("hunt", HUNT_SECONDS, 4, "hunting", true, false, 0.35, ["hunting", "sneaking"]),
  shelter: def("shelter", SHELTER_SECONDS, 6, "building", true, true, null, ["building"]),
  // Make a worked good (old make, 3 ticks); pickup and light have no
  // 12.5 row, so they take the quick tier.
  make: def("make", LONG_ACTION_SECONDS, 3, "crafting", true, true, null, ["crafting"]),
  pickup: def("pickup", QUICK_ACTION_SECONDS, 1, null, false, false),
  light: def("light", QUICK_ACTION_SECONDS, 1, "firemaking", true, false, 0.8, ["firemaking"]),
  treat: def("treat", SHORT_ACTION_SECONDS, 2, "medicine", true, true, null, ["medicine"]),
  // Traps, clothing and the dog (S3-T3/T4; old ticks: set 3, check 2).
  settrap: def("settrap", LONG_ACTION_SECONDS, 3, "hunting", true, true, null, ["hunting"]),
  checktrap: def("checktrap", SHORT_ACTION_SECONDS, 2, "hunting", true, false, null, ["hunting"]),
  wear: def("wear", QUICK_ACTION_SECONDS, 1, null, false, false),
  feeddog: def("feeddog", QUICK_ACTION_SECONDS, 1, null, false, false),
  dogstay: def("dogstay", QUICK_ACTION_SECONDS, 1, null, false, false),
  dogfollow: def("dogfollow", QUICK_ACTION_SECONDS, 1, null, false, false),
  // Tools, buildings and sites (S6-T1; old ticks from
  // acts-build/acts-craft/acts-stores/acts-escape, seconds at
  // roughly the shelter tier's 52s/6 ticks for building work).
  repair: def("repair", SHORT_ACTION_SECONDS, 2, "crafting", true, true, null, ["crafting"]),
  search: def("search", LONG_ACTION_SECONDS, 3, "foraging", true, false, null, ["foraging"]),
  hut: def("hut", 72, 8, "building", true, true, null, ["building"]),
  expand: def("expand", 45, 5, "building", true, true, null, ["building"]),
  insulate: def("insulate", 45, 5, "building", true, true, null, ["building"]),
  storage: def("storage", SHELTER_SECONDS, 6, "building", true, true, null, ["building"]),
  stash: def("stash", QUICK_ACTION_SECONDS, 1, null, true, false),
  retrieve: def("retrieve", QUICK_ACTION_SECONDS, 1, null, true, false),
  firepit: def("firepit", 36, 4, "building", true, true, null, ["building"]),
  hearth: def("hearth", SHELTER_SECONDS, 6, "building", true, true, null, ["building"]),
  lookout: def("lookout", 72, 8, "building", true, true, null, ["building"]),
  climb: def("climb", SHORT_ACTION_SECONDS, 2, "foraging", true, false, null, ["foraging"]),
  garden: def("garden", 45, 5, "building", true, true, null, ["building"]),
  bench: def("bench", 45, 5, "building", true, true, null, ["building"]),
  kiln: def("kiln", 72, 8, "building", true, true, null, ["building"]),
  wellhouse: def("wellhouse", 96, 10, "building", true, true, null, ["building"]),
  mill: def("mill", 84, 9, "building", true, true, null, ["building"]),
  wall: def("wall", 20, 2, "building", true, true, null, ["building"]),
  gate: def("gate", 36, 4, "building", true, true, null, ["building"]),
  well: def("well", 96, 10, "building", true, true, null, ["building"]),
  forge: def("forge", 96, 10, "building", true, true, null, ["building"]),
  chest: def("chest", 36, 4, "building", true, true, null, ["building"]),
  cookpot: def("cookpot", 36, 4, "building", true, true, null, ["building"]),
  rack: def("rack", 36, 4, "building", true, true, null, ["building"]),
  plant: def("plant", SHORT_ACTION_SECONDS, 2, "foraging", true, true, null, ["foraging"]),
  harvest: def("harvest", SHORT_ACTION_SECONDS, 2, "foraging", true, false, null, ["foraging"]),
  inspect: def("inspect", QUICK_ACTION_SECONDS, 1, null, false, false),
  // Drying/curing, bed, raft and rescue (S6-T1 part B; old
  // ticks from acts-stores/acts-escape/acts-rescue data).
  bed: def("bed", 36, 4, "building", true, true, null, ["building"]),
  dry: def("dry", SHORT_ACTION_SECONDS, 2, "cooking", true, false, null, ["cooking"]),
  collect: def("collect", QUICK_ACTION_SECONDS, 1, null, false, false),
  salt: def("salt", LONG_ACTION_SECONDS, 3, "cooking", true, true, null, ["cooking"]),
  cure: def("cure", SHORT_ACTION_SECONDS, 2, "cooking", true, false, null, ["cooking"]),
  raft: def("raft", 72, 8, "building", true, true, null, ["building"]),
  enlarge: def("enlarge", 72, 8, "building", true, true, null, ["building"]),
  launch: def("launch", SHELTER_SECONDS, 6, null, true, false),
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

// Success chance and haul size (old conditions.js chance()/plenty()/
// haul(), neutral inputs): base plus skill, place and tool bonuses,
// minus strain and thinning, kept within 5%..95%. Weather, season,
// mood, traits and the luck of the day join as they port (Slice 3);
// the inputs are shaped for them. CRIT is the lucky slice of a success
// (+1 haul) and the unlucky slice of a failure.
export const CRIT = 0.12;
export const CHANCE_MIN = 0.05;
export const CHANCE_MAX = 0.95;
export const THINNED_CHANCE = 0.3;
export const THINNED_PLENTY = 0.6;
export const PLENTY_SKILL = 0.03;
export const PLENTY_MIN = 0.5;
export const PLENTY_MAX = 1.6;
// Skill xp for doing an action (old skills.js train, neutral mods):
// a success teaches more than a failure.
export const XP_SUCCESS = 6;
export const XP_FAILURE = 3;
// A spooked or missed hunt teaches stealth (todo #16): extra sneaking xp on
// top of XP_FAILURE, so about three failed hunts reach the sneak level.
export const HUNT_FAIL_SNEAK_XP = 18;

export interface ChanceInputs {
  skillLevel?: number;
  // 0..0.5 from depletion (rules/entities.ts thinnedShare).
  thinned?: number;
  // Place bonus (forest forage, a shoal) and tool bonus, old tables.
  placeBonus?: number;
  toolBonus?: number;
  warmth?: number;
  // Sky (S3-T1, old conditions.js): weather work/sight penalties,
  // gloom 0..1 unlit dark, season haul multiplier, luck of the day
  // -1..1, dry-weather fire bonus / wet-wood penalty, windfall haul.
  weatherWork?: number;
  sight?: number;
  gloom?: number;
  seasonMul?: number;
  fortune?: number;
  fireBonus?: number;
  wetWood?: boolean;
  windfall?: boolean;
  moodOdds?: number; // old Mood.modifiers().odds (S4-T3)
}

const SIGHT_JOBS = ["forage", "hunt", "fish"];
export const GLOOM_CHANCE = 0.15;
export const WET_WOOD_PENALTY = 0.2;

export function successChance(action: ActionDef, inputs: ChanceInputs = {}): number {
  if (action.base === null) return 1;
  const strain = (inputs.warmth ?? LOW) < LOW ? WEAK_COST : 0;
  let p =
    action.base +
    (inputs.placeBonus ?? 0) +
    (inputs.toolBonus ?? 0) +
    SKILL_STEP * (inputs.skillLevel ?? 0) -
    strain -
    THINNED_CHANCE * (inputs.thinned ?? 0) +
    0.04 * (inputs.fortune ?? 0) +
    (inputs.moodOdds ?? 0);
  // Fire is about dry tinder, not light or sky (old chance()).
  if (action.id === "fire" || action.id === "light") {
    p += inputs.wetWood ? -WET_WOOD_PENALTY : (inputs.fireBonus ?? 0);
  } else {
    p -=
      GLOOM_CHANCE * (inputs.gloom ?? 0) +
      (inputs.weatherWork ?? 0) +
      (SIGHT_JOBS.includes(action.id) ? (inputs.sight ?? 0) : 0);
  }
  return Math.min(CHANCE_MAX, Math.max(CHANCE_MIN, p));
}

// How much an action brings in: 1 is the usual haul.
const PLENTY_JOBS = ["forage", "fish", "hunt", "chop", "gather"];

export function plentyFactor(inputs: ChanceInputs = {}, actionId?: string): number {
  if (actionId !== undefined && !PLENTY_JOBS.includes(actionId)) return 1;
  const strain = (inputs.warmth ?? LOW) < LOW ? WEAK_COST : 0;
  const f =
    (inputs.seasonMul ?? 1) +
    (inputs.placeBonus ?? 0) +
    (inputs.toolBonus ?? 0) +
    (inputs.windfall ? 0.25 : 0) +
    PLENTY_SKILL * (inputs.skillLevel ?? 0) -
    strain -
    0.2 * (inputs.gloom ?? 0) -
    1.5 * (inputs.weatherWork ?? 0) +
    0.1 * (inputs.fortune ?? 0) -
    THINNED_PLENTY * (inputs.thinned ?? 0);
  return Math.min(PLENTY_MAX, Math.max(PLENTY_MIN, f));
}

export function haul(base: number, factor: number): number {
  return Math.max(1, Math.round(base * factor));
}
