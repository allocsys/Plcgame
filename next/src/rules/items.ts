// Items, food, recipes and water, ported from the old engine
// (engine/items/items.js for the table, food.js for recipes and the food
// lists, water.js for pollution and containers, spoilage.js for batch
// ages and food risk). Data stays data; every number is a named constant
// or a table field so it can be retuned (plan.md 12.3). Lifetimes are in
// old ticks (game hours) and rescale through rules/time-scale.ts (12.2).
//
// Deferred with their slices: tools and wear, garments, buildings,
// traps, drying/curing, mood well-fed and remedy care. The table keeps
// their fields (bench, mortar, care, wellFed) so those ports are data
// already in place, not a retype.

import { ticksToSteps } from "./time-scale.ts";

// One pack holds at most this many of an item (old stock() cap).
export const INV_CAP = 99;
// Perishable batches kept per item; older ones merge, keeping the older
// stamp (old MAX_BATCHES in food.js).
export const MAX_BATCHES = 4;

// What a portion gives. gain is hunger restored; order is which food is
// eaten first (lowest); cooksTo marks raw food (spoils, can make ill);
// thirst/warmth ride along; care is remedy ticks for the ill and
// wellFed how long a proper meal well-feds (both land with conditions
// and mood in Slice 3).
export interface EatDef {
  gain: number;
  order: number;
  cooksTo?: string;
  risk?: number;
  thirst?: number;
  warmth?: number;
  care?: number;
  wellFed?: number;
}

// Ticks a portion keeps: past risky it can make you ill, past gone it
// rots away. Weather bends both in the old game (wx().spoil); weather
// ports in Slice 3, so the neutral factor is 1 until then.
export interface LifeDef {
  risky?: number;
  gone: number;
}

export interface ItemDef {
  name: string;
  icon: string;
  // The action that gathers it, when one does.
  from?: string;
  eat?: EatDef;
  life?: LifeDef;
  // A water container: drinks it carries, and whether carried water
  // can be boiled in it (a shell holds but cannot boil).
  holds?: number;
  boils?: boolean;
  // Materials the make action builds it from; yields defaults to 1.
  make?: Record<string, number>;
  yields?: number;
  bench?: boolean;
  mortar?: boolean;
  kiln?: boolean; // fired standing at a kiln (plan.md 16, rung 3)
  mill?: boolean; // ground standing at a mill (plan.md 16, rung 5)
}

// The old ITEMS table, in pack order, with eat gains retuned in
// S3-T6 (plan.md 12.3: roughly half the old gains, so food work fills
// its share of the day; tools/balance-report.md). Words/get/ahead/ages (planner and
// abandoned-camp fields) return with those systems.
export const ITEMS: Readonly<Record<string, ItemDef>> = {
  wood: { name: "Wood", icon: "wood", from: "chop" },
  stones: { name: "Stones", icon: "stones", from: "gather" },
  berries: { name: "Berries", icon: "berries", from: "forage", eat: { gain: 5, order: 2 }, life: { gone: 72 } },
  fish: { name: "Fish", icon: "fish", from: "fish", eat: { gain: 14, order: 5, cooksTo: "cooked" }, life: { risky: 24, gone: 72 } },
  meat: { name: "Meat", icon: "meat", from: "hunt", eat: { gain: 16, order: 6, cooksTo: "cooked" }, life: { risky: 24, gone: 72 } },
  crab: { name: "Crab", icon: "crab", from: "forage", eat: { gain: 8, order: 4, cooksTo: "cooked", risk: 0.45 }, life: { risky: 18, gone: 48 } },
  eggs: { name: "Eggs", icon: "egg", from: "forage", eat: { gain: 7, order: 4, cooksTo: "cooked", risk: 0.2 }, life: { risky: 48, gone: 96 } },
  cooked: { name: "Cooked food", icon: "pot", eat: { gain: 18, order: 1 }, life: { risky: 48, gone: 96 } },
  stew: { name: "Stew", icon: "stew", from: "cook", eat: { gain: 28, order: 0, warmth: 5, wellFed: 48 }, life: { risky: 48, gone: 96 } },
  soup: { name: "Soup", icon: "soup", from: "cook", eat: { gain: 24, order: 0, thirst: 20, warmth: 8, care: 24, wellFed: 36 }, life: { risky: 24, gone: 72 } },
  dried: { name: "Dried food", icon: "dried", eat: { gain: 14, order: 3 }, life: { gone: 240 } },
  herbs: { name: "Herbs", icon: "herb", from: "forage" },
  leaves: { name: "Leaves", icon: "leaf", from: "forage" },
  hides: { name: "Hides", icon: "hide", from: "hunt" },
  feathers: { name: "Feathers", icon: "feather", from: "forage" },
  shell: { name: "Turtle shell", icon: "shell", from: "hunt", holds: 1 },
  bamboo: { name: "Bamboo", icon: "bamboo", from: "forage" },
  flask: { name: "Bamboo flask", icon: "flask", from: "make", holds: 2, boils: true, make: { bamboo: 1, leaves: 1 } },
  pot: { name: "Clay pot", icon: "claypot", from: "make", holds: 4, boils: true, make: { stones: 3 } },
  planks: { name: "Planks", icon: "planks", from: "chop" },
  clay: { name: "Clay", icon: "clay", from: "dig" },
  ore: { name: "Iron ore", icon: "ore", from: "gather" },
  iron: { name: "Iron", icon: "iron", from: "make", make: { ore: 2, wood: 2 }, yields: 1, kiln: true },
  grain: { name: "Grain", icon: "grain", from: "harvest" },
  flour: { name: "Flour", icon: "flour", from: "make", make: { grain: 2 }, yields: 2, mill: true },
  bread: { name: "Bread", icon: "bread", from: "cook", eat: { gain: 34, order: 0, wellFed: 60 }, life: { risky: 120, gone: 240 } },
  bricks: { name: "Clay bricks", icon: "bricks", from: "make", make: { clay: 2 }, yields: 2 },
  arrows: { name: "Arrows", icon: "arrows", from: "make", make: { wood: 1, feathers: 1 }, yields: 3, bench: true },
  medicine: { name: "Medicine", icon: "medicine", from: "make", make: { herbs: 2 }, mortar: true },
  rope: { name: "Rope", icon: "rope", from: "make", make: { leaves: 4 } },
  salt: { name: "Salt", icon: "salt", from: "salt" },
  salted: { name: "Salted food", icon: "salted", eat: { gain: 15, order: 3 }, life: { gone: 480 } },
  jam: { name: "Berry jam", icon: "jam", from: "cook", eat: { gain: 12, order: 3, wellFed: 12 }, life: { gone: 360 } },
  trailmix: { name: "Trail mix", icon: "trailmix", from: "cook", eat: { gain: 21, order: 1, wellFed: 24 }, life: { gone: 240 } },
  tea: { name: "Herb tea", icon: "tea", from: "cook", eat: { gain: 2, order: 8, thirst: 30, warmth: 10, care: 24 }, life: { risky: 12, gone: 36 } },
  torch: { name: "Torch", icon: "torch", from: "make", make: { wood: 1, leaves: 2 } },
  // Clothing, traps and the spear (S3-T3, rules/gear.ts): made like
  // any worked good, worn/set/held through use (sim/effects-gear.ts).
  leafcloak: { name: "Leaf cloak", icon: "leafcloak", from: "make", make: { leaves: 6 } },
  feathercloak: { name: "Feather cloak", icon: "feathercloak", from: "make", make: { feathers: 6, leaves: 2 } },
  hidecoat: { name: "Hide coat", icon: "hidecoat", from: "make", make: { hides: 3 } },
  backpack: { name: "Backpack", icon: "backpack", from: "make", make: { leaves: 4, wood: 2 } },
  hidecap: { name: "Hide cap", icon: "hidecap", from: "make", make: { hides: 1 } },
  snare: { name: "Snare", icon: "snare", from: "make", make: { wood: 2, leaves: 2 } },
  fishtrap: { name: "Fish trap", icon: "fishtrap", from: "make", make: { wood: 3, leaves: 3 } },
  spear: { name: "Spear", icon: "spear", from: "make", make: { wood: 1 } },
  raftpart: { name: "Barge parts", icon: "raftpart", from: "make", make: { planks: 2, rope: 1, wood: 2 }, yields: 1, bench: true },
};

export function itemDef(id: string): ItemDef | undefined {
  return Object.hasOwn(ITEMS, id) ? ITEMS[id] : undefined;
}

// Food in eat-first order, raw food, and food that rots in batches.
export const FOOD: readonly string[] = Object.keys(ITEMS)
  .filter((k) => ITEMS[k]?.eat)
  .sort((a, b) => (ITEMS[a]?.eat?.order ?? 0) - (ITEMS[b]?.eat?.order ?? 0));
export const RAW: readonly string[] = Object.keys(ITEMS).filter((k) => ITEMS[k]?.eat?.cooksTo);
export const PERISH: readonly string[] = Object.keys(ITEMS).filter((k) => ITEMS[k]?.life);

export function isFood(id: string): boolean {
  return !!itemDef(id)?.eat;
}
export function isRaw(id: string): boolean {
  return !!itemDef(id)?.eat?.cooksTo;
}
export function isPerishable(id: string): boolean {
  return !!itemDef(id)?.life;
}

// Combined-ingredient recipes (old food.js RECIPES): needs are pack
// ingredients spent oldest-batch-first; alt is a choice of sets; water
// is drinks of water (carried dirty counts, it boils in the pot, else
// a source underfoot); vessel needs a pot or flask. Trail mix needs
// no fire.
export interface RecipeDef {
  name: string;
  needs?: Record<string, number>;
  alt?: Record<string, number>[];
  water?: number;
  fire: boolean;
  vessel?: boolean;
  info: string;
}

export const RECIPES: Readonly<Record<string, RecipeDef>> = {
  stew: { name: "stew", needs: { meat: 1, berries: 1 }, fire: true, info: "1 meat and 1 berries at a fire; +62 hunger and a long well-fed feeling" },
  soup: { name: "soup", alt: [{ fish: 1, herbs: 1 }, { crab: 1, herbs: 1 }], water: 1, fire: true, vessel: true, info: "1 fish or crab, 1 herbs and water, boiled in a pot or flask at a fire; +52 hunger, +20 thirst, and kind to the ill" },
  jam: { name: "berry jam", needs: { berries: 2, salt: 1 }, fire: true, info: "2 berries and 1 salt at a fire; keeps about fifteen days" },
  trailmix: { name: "trail mix", needs: { dried: 1, berries: 1 }, fire: false, info: "1 dried food and 1 berries mixed in the pack, no fire; +46 hunger, keeps about ten days" },
  bread: { name: "bread", needs: { flour: 2 }, fire: true, info: "2 flour baked at a fire; +34 hunger and a long well-fed feeling, keeps about ten days" },
  tea: { name: "herb tea", needs: { herbs: 1 }, water: 1, fire: true, vessel: true, info: "1 herbs and water, boiled in a pot or flask at a fire; +30 thirst and a remedy for illness" },
};

export function recipeDef(id: string): RecipeDef | undefined {
  return Object.hasOwn(RECIPES, id) ? RECIPES[id] : undefined;
}

// The ingredient set a recipe would use from this pack: for alt
// recipes, a set that can be made, else the closest (most ingredients
// in hand, first wins ties). Null for an unknown recipe.
export function recipeNeeds(
  inv: Readonly<Record<string, number>>,
  id: string,
): Record<string, number> | null {
  const def = recipeDef(id);
  if (!def) return null;
  if (def.needs) return def.needs;
  const score = (set: Record<string, number>): number =>
    Object.entries(set).reduce((n, [m, c]) => n + Math.min(inv[m] ?? 0, c), 0);
  return [...(def.alt ?? [])].sort((a, b) => score(b) - score(a))[0] ?? null;
}

// What a recipe still lacks from the pack alone (water and fire are
// the action's own checks): empty when it can be cooked.
export function recipeMissing(
  inv: Readonly<Record<string, number>>,
  id: string,
): { item: string; n: number }[] {
  return Object.entries(recipeNeeds(inv, id) ?? {})
    .filter(([m, c]) => (inv[m] ?? 0) < c)
    .map(([item, c]) => ({ item, n: c - (inv[item] ?? 0) }));
}

export function canRecipe(inv: Readonly<Record<string, number>>, id: string): boolean {
  return !!recipeDef(id) && recipeMissing(inv, id).length === 0;
}

// Can the pack pay a make cost, and what is short?
export function costMissing(
  inv: Readonly<Record<string, number>>,
  cost: Readonly<Record<string, number>>,
): { item: string; n: number }[] {
  return Object.entries(cost)
    .filter(([m, c]) => (inv[m] ?? 0) < c)
    .map(([item, c]) => ({ item, n: c - (inv[item] ?? 0) }));
}

// ---- Water and food safety (old water.js) ----
// Pollution is the chance a drink makes you ill before traits and
// health. Rain and the spring arrive with weather and sites (Slice 3);
// lake and swamp are live now.
export type WaterKind = "spring" | "rain" | "lake" | "swamp";
export const POLLUTION: Readonly<Record<WaterKind, number>> = {
  spring: 0,
  rain: 0.08,
  lake: 0.25,
  swamp: 0.55,
};
export const WATER_NAME: Readonly<Record<WaterKind, string>> = {
  spring: "spring water",
  rain: "rainwater",
  lake: "lake water",
  swamp: "swamp water",
};

// Extra sickness chance once the oldest portion passes its risky age;
// no risk ever exceeds MAX_SICK.
export const SPOIL_RISK = 0.25;
export const MAX_SICK = 0.9;
// Base chance raw food makes you ill (crab more, eggs less: eat.risk).
export const RAW_RISK = 0.4;

// Chance something with this base risk makes the actor ill: stomach
// traits and illness stage bend it in the old game (mods/conditions,
// Slice 3); being run down (hp under half) already counts.
export function sickRisk(base: number, hpShare: number): number {
  return Math.min(MAX_SICK, Math.max(0, base * (hpShare < 0.5 ? 1.25 : 1)));
}

// Sickness chance of eating a portion whose oldest batch is ageSteps
// old. Raw food carries its risk; anything past its risky age adds
// SPOIL_RISK; cooking skill makes a cleaner job of it (old foodRisk).
export function foodSickRisk(
  item: string,
  ageSteps: number,
  cookingLevel: number,
  hpShare: number,
): number {
  const def = itemDef(item);
  if (!def?.eat) return 0;
  const raw = def.eat.cooksTo ? (def.eat.risk ?? RAW_RISK) : 0;
  const spoiled = isSpoiledAge(item, ageSteps) ? SPOIL_RISK : 0;
  const base = raw + spoiled;
  if (!base) return 0;
  return sickRisk(base * Math.max(0.4, 1 - 0.06 * cookingLevel), hpShare);
}

// Whether a portion this old has turned risky, and whether it has
// rotted away entirely (old spoiled() and the tick rot check).
export function isSpoiledAge(item: string, ageSteps: number): boolean {
  const risky = itemDef(item)?.life?.risky;
  return risky !== undefined && ageSteps >= ticksToSteps(risky);
}
export function isRottedAge(item: string, ageSteps: number): boolean {
  const gone = itemDef(item)?.life?.gone;
  return gone !== undefined && ageSteps >= ticksToSteps(gone);
}

// Carried water capacity from the containers in the pack, and whether
// any of them can boil (old waterCap/canBoil).
export function waterCap(inv: Readonly<Record<string, number>>): number {
  let cap = 0;
  for (const [k, def] of Object.entries(ITEMS)) {
    if (def.holds) cap += (inv[k] ?? 0) * def.holds;
  }
  return cap;
}
export function canBoil(inv: Readonly<Record<string, number>>): boolean {
  return Object.entries(ITEMS).some(([k, def]) => def.boils && (inv[k] ?? 0) > 0);
}

