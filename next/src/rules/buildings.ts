// Buildings, ported from engine/items/buildings.js (expansion E,
// S6-T1): one table drives recipes, caps, ground and craft text.
// A hut is an upgraded shelter (the shelter entity stays, hut flag
// set); the rest stand as their own entities. Tent expansions and
// insulation, storage-pit and garden numbers, and the cover shares
// (old world/camp.js + clothing.js restQuality) live here as pure
// data/functions; the sim owns the entities.

import { WOOD } from "./fire.ts";
import { RATE } from "./needs.ts";
import type { SeasonName } from "./weather.ts";
import { SEASONS } from "./weather.ts";

export interface BuildingDef {
  name: string;
  icon: string;
  make: Record<string, number>;
  max: number;
  // Ground codes it may stand on; null = any walkable but water.
  ground: readonly string[] | null;
  info: string;
}

// Shelter and rack predate expansion E (old WOOD costs, caps from
// acts-camp/acts-stores: 6 shelters kept, MAX_RACKS 3).
export const SHELTER_MAX = 6;
export const MAX_RACKS = 3;

export const BUILDINGS: Readonly<Record<string, BuildingDef>> = {
  shelter: { name: "shelter", icon: "tent", make: { wood: WOOD.shelter }, max: SHELTER_MAX, ground: ["G", "F", "S", "H", "R"], info: "a roof against weather and predators; sleeps one, expandable to three" },
  rack: { name: "drying rack", icon: "rack", make: { wood: WOOD.rack }, max: MAX_RACKS, ground: ["G", "F", "S", "H"], info: "raw food hung on it keeps far longer dried" },
  hut: { name: "hut", icon: "home", make: { wood: 6, leaves: 4, hides: 1 }, max: 6, ground: null, info: "upgrade a shelter: warmer, better rest, predators and weather kept further out" },
  storage: { name: "storage pit", icon: "chest", make: { wood: 4, stones: 2 }, max: 2, ground: ["G", "F", "S", "H"], info: "store up to 12 portions of food; it ages at half rate in the pit" },
  firepit: { name: "stone firepit", icon: "firepit", make: { stones: 4 }, max: 3, ground: ["G", "F", "S", "H"], info: "fires lit in it burn half again as long, shrug off wind and rain, light in a storm; upgrade it to a clay hearth, then a stone fireplace" },
  lookout: { name: "lookout platform", icon: "lookout", make: { wood: 8, leaves: 2 }, max: 2, ground: ["G", "F", "S", "H", "R"], info: "from it places are spotted further off, the forecast is surer and predators are seen sooner" },
  garden: { name: "garden plot", icon: "garden", make: { wood: 3, leaves: 3 }, max: 3, ground: ["G", "F", "H"], info: "plant 2 berries, harvest about 5 after about three days; rain and summer hurry growth, cold, storm and winter slow it" },
  chest: { name: "chest", icon: "chest", make: { wood: 6 }, max: 4, ground: ["G", "F", "S", "H"], info: "12 slots for anything you carry" },
  cookpot: { name: "cooking pot", icon: "claypot", make: { stones: 5, wood: 2 }, max: 2, ground: ["G", "F", "S", "H"], info: "three ingredients by a fire make a meal" },
  bench: { name: "workbench", icon: "bench", make: { wood: 4, stones: 2 }, max: 2, ground: ["G", "F", "S", "H"], info: "advanced tools and arrows are made and mended standing at it" },
  wellhouse: { name: "well-house", icon: "wellhouse", make: { stones: 10, planks: 4 }, max: 1, ground: ["G", "S", "H"], info: "built beside the well: a cool cellar, so food kept in the village goes off a third slower" },
  wall: { name: "wall", icon: "wall", make: { wood: 2 }, max: 40, ground: ["G", "F", "S", "H", "R"], info: "nothing walks through it; a hammer takes it down" },
  gate: { name: "gate", icon: "gate", make: { wood: 4 }, max: 4, ground: ["G", "F", "S", "H", "R"], info: "people pass, beasts do not" },
  well: { name: "well", icon: "well", make: { stones: 8, wood: 4 }, max: 2, ground: ["G", "F", "S", "H"], info: "water where you want it; not within a short walk of another well" },
  forge: { name: "forge", icon: "forge", make: { stones: 8, wood: 4, clay: 2 }, max: 1, ground: ["G", "S", "H", "R"], info: "iron is worked standing at it, and watching once teaches how" },
  mill: { name: "mill", icon: "mill", make: { stones: 8, planks: 2 }, max: 1, ground: ["G", "S", "H"], info: "a hand quern on a stone bed: grain ground standing at it gives twice the flour; with a hoe and seed grain the fields can be sown to grain" },
  kiln: { name: "kiln", icon: "kiln", make: { bricks: 6, clay: 2 }, max: 1, ground: ["G", "S", "H"], info: "clay fired standing at it gives twice the bricks; the first step toward ore and iron" },
};

export function buildingDef(id: string): BuildingDef | undefined {
  return Object.hasOwn(BUILDINGS, id) ? BUILDINGS[id] : undefined;
}

// Building entity kinds in the sim (hut upgrades a shelter in
// place, so it has no kind of its own).
export const BUILDING_KINDS: readonly string[] = [
  "shelter", "rack", "storage", "firepit", "lookout", "garden", "bench", "kiln", "wellhouse", "mill", "chest", "cookpot", "wall", "gate", "forge",
];

// Built only in new play, on a tile the player picks.
export const NEW_PLAY_BUILDS: readonly string[] = ["chest", "cookpot", "wall", "gate", "well", "forge"];
// A new well must stand at least this far from any other.
export const WELL_SPACING = 12;

// A bed of leaves (old acts-stores bed, clothing.js BED): 4
// leaves, up to six kept, rest quality in restQuality below.
export const BED_LEAVES = 4;
export const BED_MAX = 6;

// Worked materials pay a building's shares: planks stand in for
// wood, clay bricks for stones, rope lashes where leaves would
// bind, each spent first (old buildHave/canPayBuild/payBuild).
const SUBSTITUTE: Readonly<Record<string, string>> = {
  wood: "planks", stones: "bricks", leaves: "rope",
};
export function buildHave(inv: Readonly<Record<string, number>>, m: string): number {
  const sub = SUBSTITUTE[m];
  return (inv[m] ?? 0) + (sub ? inv[sub] ?? 0 : 0);
}
export function canPayBuild(
  inv: Readonly<Record<string, number>>, recipe: Readonly<Record<string, number>>,
): boolean {
  return Object.entries(recipe).every(([m, n]) => buildHave(inv, m) >= n);
}
export function buildMissing(
  inv: Readonly<Record<string, number>>, recipe: Readonly<Record<string, number>>,
): { item: string; n: number }[] {
  return Object.entries(recipe)
    .filter(([m, n]) => buildHave(inv, m) < n)
    .map(([item, n]) => ({ item, n: n - buildHave(inv, item) }));
}
// What paying a build recipe takes from the pack, substitutes
// first. Pure: the caller removes these amounts.
export function buildPayment(
  inv: Readonly<Record<string, number>>, recipe: Readonly<Record<string, number>>,
): Record<string, number> {
  const pay: Record<string, number> = {};
  for (const [m, n] of Object.entries(recipe)) {
    let left = n;
    const sub = SUBSTITUTE[m];
    if (sub) {
      const take = Math.min(left, inv[sub] ?? 0);
      if (take > 0) pay[sub] = (pay[sub] ?? 0) + take;
      left -= take;
    }
    if (left > 0) pay[m] = (pay[m] ?? 0) + left;
  }
  return pay;
}

export const STORE_CAP = 12;
export const STORE_RATE = 0.5; // stored food ages at this share of the pack rate

// Garden: plant to ripe, berries back, ticks ripe before rot.
export const GROW_TICKS = 72;
export const GARDEN_YIELD = 5;
export const PLANT_BERRIES = 2;
// Grain (plan.md 16, rung 5): sown once a mill stands, with a hoe in hand
// and seed grain in the pack; slower to ripen than berries, a smaller share
// of the berry yield per portion but kept, ground and baked.
export const PLANT_GRAIN = 2;
export const GRAIN_GROW_TICKS = 96;
export const GRAIN_YIELD_SHARE = 0.8;
export const OVERRIPE_TICKS = 96;
// A hoe in hand adds this many portions at harvest (plan.md 16, rung 1).
export const HOE_BONUS = 2;
// An iron plough adds one more than a hoe (plan.md 17, ERA-5).
export const PLOUGH_BONUS = 3;
// Bricks made standing at a kiln come out in this multiple (plan.md 16, rung 2).
export const KILN_BRICK_MULT = 2;
// The well-house (plan.md 16, rung 6) must stand this near the well, and
// food carried within COOL_RANGE of it ages at COOL_AGE_SHARE of the pace.
export const WELLHOUSE_NEAR_WELL = 4;
export const COOL_RANGE = 14;
export const COOL_AGE_SHARE = 2 / 3;
// Growth rate by weather (old tick.js), times the season's garden
// share. Above 1 ripens sooner, below 1 later.
export const GARDEN_WEATHER_RATE: Readonly<Record<string, number>> = {
  rain: 1.5, drizzle: 1.4, clear: 1.15, calm: 1.25, heat: 0.8,
  overcast: 1, fog: 0.75, cold: 0.5, storm: 0.5, thunder: 0.5,
};
export function gardenRate(weatherCode: string, season: SeasonName): number {
  return (GARDEN_WEATHER_RATE[weatherCode] ?? 1) * SEASONS[season].garden;
}
// A summer crop gives more, a winter one less (old gardenYield).
export function gardenYield(season: SeasonName): number {
  return Math.max(1, Math.round(GARDEN_YIELD * SEASONS[season].yield));
}

// Tent expansions and insulation: a shelter or hut sleeps one by
// default; expand adds a lean-to wing per extra sleeper (cap 3,
// the party cap), insulation lines the walls in two steps.
export const TENT_EXPAND: Readonly<Record<number, Record<string, number>>> = {
  2: { wood: 3, leaves: 3 },
  3: { wood: 4, leaves: 4, hides: 1 },
}; // cost to reach that capacity
export const TENT_INSULATE: readonly { name: string; make: Record<string, number> }[] = [
  { name: "leaf-and-hide lining", make: { leaves: 4, hides: 1 } },
  { name: "clay-daubed double walls", make: { clay: 4, leaves: 2, hides: 1 } },
]; // index 0 builds insulation 1, index 1 builds insulation 2
export const TENT_CAP_MAX = 3;
export const TENT_INS_MAX = 2;

// ---- Cover shares (old world/camp.js, items/clothing.js) ----
// Share of the cold that still gets in under cover: shelter 40%,
// hut 20%, cave 40%; each insulation step keeps a quarter, then
// 45%, more of it out (shelter 30%/22%, hut 15%/11%).
export function coverKeeps(opts: { hut: boolean; cave: boolean; ins: number }): number {
  if (opts.cave) return 0.4;
  const base = opts.hut ? 0.2 : 0.4;
  return base * ([1, 0.75, 0.55][Math.max(0, Math.min(2, opts.ins))] as number);
}
// Share of wet-clothes chill that still bites under cover.
export function wetChillShare(opts: {
  sheltered: boolean; hut: boolean; cave: boolean; ins: number;
}): number {
  if (!opts.sheltered) return 1;
  const table = opts.hut ? [0.25, 0.2, 0.15] : [0.5, 0.4, 0.3];
  return table[opts.cave ? 0 : Math.max(0, Math.min(2, opts.ins))] as number;
}
// Rest quality while sleeping (old clothing.js restQuality):
// rough 0.5, a bed alone 0.75, shelter or cave 1, bed under a
// roof or a hut alone SNUG 1.15, a bed in a hut HUT_REST 1.3,
// plus 0.05 per insulation step under a roof.
export const SNUG = 1.15;
export const HUT_REST = 1.3;
export const BED_REST = 0.75;
export function restQuality(opts: {
  sheltered: boolean; hut: boolean; cave: boolean; ins: number; bed?: boolean;
}): number {
  const base = opts.hut && opts.sheltered
    ? (opts.bed ? HUT_REST : SNUG)
    : opts.sheltered ? (opts.bed ? SNUG : 1)
    : opts.bed ? BED_REST : RATE.sleepRough;
  return base + (opts.sheltered && !opts.cave ? opts.ins * 0.05 : 0);
}
