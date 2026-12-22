// Hunch (plan.md section 7): some recipes are knowledge-gated for the
// host in a real game. Two ways in: the voice plants the idea (a Hunch
// nudge, cheaper the closer he is), or he works it out himself from
// his skills, stats and what he carries (daily check), and every
// recipe has a latest day by which he gets there anyway, so a host who
// is never nudged is not stuck. Pure rules; sim/revelation.ts rolls
// and sim/mind.ts runs the daily check.
import { clamp } from "./bonds.ts";
import type { CharStats } from "./bonds.ts";
import { skillLevelFromXp } from "./actions.ts";
import type { SkillName } from "./actions.ts";

export interface GatedDef {
  label: string;
  skill: SkillName; // the craft that makes it feel natural
  mats: Readonly<Record<string, number>>; // what in his pack nudges the idea
  base: number; // closeness from nothing at all
  day: number; // game day by which he thinks of it unaided
  after?: string; // a recipe he must already know first (plan.md 16)
  era?: number; // the first era in which it can be thought of (ERA-5), 0 when omitted
}

export const GATED: Readonly<Record<string, GatedDef>> = {
  spear: { label: "spear", skill: "hunting", mats: { wood: 1 }, base: 0.35, day: 2 },
  shelter: { label: "shelter", skill: "building", mats: { wood: 2, leaves: 2 }, base: 0.3, day: 3 },
  bow: { label: "bow", skill: "hunting", mats: { wood: 2, leaves: 2 }, base: 0.15, day: 6 },
  mortar: { label: "mortar", skill: "crafting", mats: { stones: 2 }, base: 0.1, day: 8 },
  // Village technology ladder (plan.md 16, rung 1): the voice's push is what
  // makes the village faster; unaided he gets there late.
  hoe: { label: "hoe", skill: "building", mats: { wood: 2, stones: 1 }, base: 0.15, day: 12 },
  kiln: { label: "kiln", skill: "building", mats: { bricks: 6, clay: 2 }, base: 0.1, day: 14 },
  ironaxe: { label: "iron axe", skill: "crafting", mats: { iron: 2, wood: 1 }, base: 0.1, day: 22, after: "iron" },
  ironknife: { label: "iron knife", skill: "crafting", mats: { iron: 2, wood: 1 }, base: 0.1, day: 22, after: "iron" },
  ironpick: { label: "iron pick", skill: "crafting", mats: { iron: 2, wood: 1 }, base: 0.1, day: 22, after: "iron" },
  mill: { label: "mill", skill: "building", mats: { stones: 8, planks: 2 }, base: 0.1, day: 16, after: "hoe" },
  wellhouse: { label: "well-house", skill: "building", mats: { stones: 10, planks: 4 }, base: 0.1, day: 20 },
  // Rung 7 (plan.md 18): barge parts wait on the kiln. Thought of before
  // iron, which needs the voyage upriver to the smith.
  raftpart: { label: "river barge", skill: "building", mats: { planks: 2, rope: 1 }, base: 0.1, day: 17, after: "kiln" },
  // High medieval (era 1, ERA-5): the iron share, one rung the new era adds.
  plough: { label: "plough", skill: "building", mats: { iron: 2, wood: 2 }, base: 0.1, day: 30, after: "iron", era: 1 },
  // Renaissance (era 2, plan.md 20): glass from fired clay, and a clock.
  spyglass: { label: "spyglass", skill: "crafting", mats: { clay: 4, wood: 2 }, base: 0.1, day: 35, after: "kiln", era: 2 },
  clock: { label: "clock", skill: "crafting", mats: { iron: 3, planks: 2 }, base: 0.05, day: 40, after: "ironaxe", era: 2 },
  press: { label: "printing press", skill: "building", mats: { iron: 3, planks: 6 }, base: 0.05, day: 45, after: "clock", era: 2 },
  iron: { label: "bar of iron", skill: "crafting", mats: { ore: 2, wood: 2 }, base: 0.1, day: 18, after: "kiln" },
};

export const GATED_RECIPES: readonly string[] = Object.keys(GATED);

export function gatedDef(recipe: unknown): GatedDef | undefined {
  return typeof recipe === "string" && Object.hasOwn(GATED, recipe) ? GATED[recipe] : undefined;
}

// How near he is to thinking of it himself, 0..1: a little from
// nothing, more with the craft's skill, a sharp mind and the
// materials already in his pack.
export function closeness(
  recipe: string,
  stats: CharStats,
  skillXp: Readonly<Record<string, number>>,
  inv: Readonly<Record<string, number>>,
): number {
  const def = gatedDef(recipe);
  if (!def) return 0;
  const level = skillLevelFromXp(skillXp[def.skill]);
  const needs = Object.entries(def.mats);
  const held = needs.length
    ? needs.reduce((sum, [item, n]) => sum + clamp((inv[item] ?? 0) / n, 0, 1), 0) / needs.length
    : 0;
  const minds = 0.04 * (stats.int - 3) + 0.04 * (stats.intuition - 3);
  return clamp(def.base + 0.12 * level + minds + 0.25 * held, 0, 1);
}

// Past this closeness he works it out on his own at noon.
export const NATURAL_AT = 0.7;

// How much a planted idea feels like his own: a stretch from nothing,
// easy when he was nearly there.
export function hunchFit(close: number): number {
  return clamp(0.2 + 0.7 * close, 0.2, 0.9);
}

// Suspicion a Hunch adds when it lands (plan.md section 6).
export const HUNCH_SUSPICION = 5;
// With a printing press in the household new ideas seem less strange.
export const PRESS_SUSPICION_SHARE = 0.5;
export function hunchSuspicion(press: boolean): number {
  return press ? Math.round(HUNCH_SUSPICION * PRESS_SUSPICION_SHARE) : HUNCH_SUSPICION;
}

// Whether the daily check lets him think of it: close enough, or the
// recipe's latest day has come.
export function discoversUnaided(recipe: string, close: number, day: number): boolean {
  const def = gatedDef(recipe);
  return !!def && (close >= NATURAL_AT || day >= def.day);
}

// The day count the unaided check uses: a rung of the current era waits
// from that era's opening, older ones from the start of the game.
export function waitedDays(recipe: string, day: number, era: number, since = 0): number {
  return (gatedDef(recipe)?.era ?? 0) === era ? day - since : day;
}

// Whether the recipe it waits on (if any) is already known.
export function prerequisiteKnown(recipe: string, known: readonly string[]): boolean {
  const after = gatedDef(recipe)?.after;
  return !after || known.includes(after);
}

// Whether the era has come far enough for the recipe to be thought of.
export function eraReached(recipe: string, era: number): boolean {
  return (gatedDef(recipe)?.era ?? 0) <= era;
}

// The gated recipes the voice could plant now: not known, prerequisite known,
// and the era far enough on.
export function plantable(known: readonly string[], era = 0): string[] {
  return GATED_RECIPES.filter((recipe) => !known.includes(recipe) && prerequisiteKnown(recipe, known) && eraReached(recipe, era));
}

// Save backfill: only gated recipe ids survive, once each.
export function cleanKnown(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    if (gatedDef(entry) && !out.includes(entry as string)) out.push(entry as string);
  }
  return out;
}
