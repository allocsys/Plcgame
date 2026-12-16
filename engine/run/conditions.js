// Conditions: one model behind an act's time, chance and yield. Place, character
// and luck push the three numbers the same way.
import { DOG, dogWith } from "../actors/dog.js";
import { SNEAK_SHOT } from "../actors/predators.js";
import Ch from "../character/character.js";
import Cd from "../character/conditions.js";
import { mods } from "../character/health.js";
import Mood from "../character/mood.js";
import { SEASONS, dayNum, daylight, seasonOf } from "../core/clock.js";
import { LOW } from "../core/needs.js";
import { clamp, isInt, seeded } from "../core/util.js";
import { weatherOf, windfall, wx } from "../core/weather.js";
import { firepitAt, lookoutHere } from "../items/buildings.js";
import { stiff } from "../items/clothing.js";
import { torchLit } from "../items/fire.js";
import { BUILD_ACTS, hasTool } from "../items/tools.js";
import { ACTS, SKILL_FAST, SKILL_STEP, WEAK_COST, WORKY, skillOf } from "./acts.js";
import { ANIMALS, animalAt, gameAt, shoalNear } from "../world/animals.js";
import { fireNear, sheltered } from "../world/camp.js";
import { thinned } from "../world/depletion.js";
import { tile } from "../world/gen.js";

// ---- Conditions: one model behind an act's time, chance and yield ----
// Place (weather, light, terrain, game and shoals), the character (skill, traits, tools, injury, illness, tiredness, hunger, thirst, cold,
// stiffness) and luck (the luck of the day, plus the roll itself) all push the three numbers the same way: a bad day is slow, unlikely and meagre.
export const FORTUNE = 0.04, CRIT = 0.12; // a lucky or unlucky day moves every chance by up to 4 points; 12% of the winning (or losing) band is a stroke of luck (or a mishap)

export function fortune(s) { // -1 (bad day) .. 1 (good day), seeded from the world and the day, so it needs no saved state; day 1 is always fair
  if (dayNum(s.time) <= 1) return 0;
  return seeded((isInt(s.wseed) ? s.wseed : 1) * 6007 + dayNum(s.time) * 7919 + 17)() * 2 - 1;
}

export const strain = s => (0.1 * s.injury + Cd.effects(s).penalty + (stiff(s) ? WEAK_COST : 0) + (s.warmth < LOW ? WEAK_COST : 0)) * mods(s).grit; // illness bends odds/pace through its stage penalty (conditions.js), once

const gloom = s => fireNear(s) || torchLit(s) ? 0 : 1 - daylight(s.time); // working in the dark without a fire

// How long an act drags on: 1 is the usual pace. Strain, dark and bad weather slow it; good hands speed it.
export function pace(s, act, world) {
  if (!WORKY.includes(act)) return 1;
  return clamp((1 + 2 * strain(s) + 0.15 * gloom(s) + (sheltered(s, world) ? 0 : 2 * wx(s).work) - 0.8 * mods(s).work) * Mood.modifiers(s).pace, 0.7, 2); // mood and effects bend the pace, bounded in mood.js
}

// How much an act brings in: 1 is the usual haul. Place, tools and skill raise it; strain, dark and weather cut it; a good day lifts it a little.
export function plenty(s, act, world) {
  if (!["forage", "fish", "hunt", "chop", "gather"].includes(act)) return 1;
  const place = act === "fish" ? (shoalNear(world, s.x, s.y) ? 0.25 : 0) : act === "hunt" ? (gameAt(world, s.x, s.y) ? 0.15 : 0) + (dogWith(s) ? 0.05 : 0) : act === "forage" ? (animalAt(world, s.x, s.y) === "crab" ? 0.15 : tile(world, s.x, s.y) === "F" ? 0.1 : 0) : 0;
  const tool = (hasTool(s, "spear") ? (act === "fish" ? 0.15 : act === "hunt" ? 0.1 : 0) : 0) + (act === "fish" && hasTool(s, "rod") ? 0.1 : 0); // axe, knife and saw add flat amounts in their acts, line and bow help the chance
  const season = SEASONS[seasonOf(s)][act] ?? 1; // autumn berries, summer shoals, winter scarcity (SEASONS)
  return clamp(season + place + tool + (act === "chop" && windfall(s) ? 0.25 : 0) + 0.03 * skillOf(s, act) + 0.5 * mods(s).work - strain(s) - 0.2 * gloom(s) - (sheltered(s, world) ? 0 : 1.5 * wx(s).work) + 0.1 * fortune(s) + Cd.effects(s).haul + (act === "chop" || act === "hunt" ? mods(s).haul : 0) - 0.6 * thinned(s, act), 0.5, 1.6);
}

export const haul = (base, f) => Math.max(1, Math.round(base * f));

// Time an act takes for this character, as expected before any luck: skilled hands are quicker, strain and weather slow it.
export const ticksFor = (s, act, world) => {
  const t = ACTS[act].ticks;
  if (t < 1) return t;
  const f = (1 - SKILL_FAST * skillOf(s, act)) * pace(s, act, world);
  let n = t === 1 ? (f >= 1.5 ? 2 : 1) : clamp(Math.round(t * f), Math.ceil(t / 2), t * 2);
  // A hammer speeds building by two ticks, a shovel digging a pit or plot by two more (three off at most, never under three);
  // digging clay by hand, with no shovel, takes twice as long.
  if (BUILD_ACTS.includes(act)) n = Math.max(3, n - Math.min(3, (hasTool(s, "hammer") ? 2 : 0) + (hasTool(s, "shovel") && (act === "storage" || act === "garden") ? 2 : 0)));
  if (act === "dig" && !hasTool(s, "shovel")) n += 2;
  return n;
};

// Wood stays dry under cover or in dry weather; rain and storm soak it.
export const dry = (s, world) => sheltered(s, world) || !["rain", "storm", "thunder"].includes(weatherOf(s));

// Chance of an act working right now: base, plus terrain, tools, skill and traits, minus injury, illness, weakness, unlit night work
// and bad weather (a shelter keeps weather out), kept within 5%..95%. Fire is about dry tinder, not light or sky: it ignores night and weather
// work penalties and loses 20% on wet wood instead.
// opts.sneak on a hunt (moving quietly, "hunt quietly") adds 10 points to the shot.
export function chance(s, act, world, opts) {
  const a = ACTS[act];
  if (!a || a.base == null) return 1;
  const code = tile(world, s.x, s.y);
  const prey = gameAt(world, s.x, s.y);
  const bonus = (act === "forage" ? (animalAt(world, s.x, s.y) === "crab" ? 0.15 : code === "F" ? 0.15 : 0) : 0) + (act === "hunt" && prey ? ANIMALS[prey].hunt : 0) + (act === "hunt" && dogWith(s) ? DOG.hunt : 0) // the dog finds the tracks and flushes game + (act === "fish" && shoalNear(world, s.x, s.y) ? 0.2 : 0);
  const tool = (hasTool(s, "spear") ? (act === "fish" ? 0.2 : act === "hunt" ? 0.15 : 0) : 0)
    + (act === "fish" ? hasTool(s, "rod") ? 0.25 : hasTool(s, "line") ? 0.15 : 0 : 0) // a rod beats a line; the two do not stack
    + (act === "hunt" && hasTool(s, "bow") && s.inv?.arrows > 0 ? 0.15 : 0) + (act === "dig" && !hasTool(s, "shovel") ? -0.2 : 0);
  const m = mods(s), hurt = strain(s);
  let p = a.base + bonus + tool + m.work + SKILL_STEP * skillOf(s, act) - hurt + Mood.modifiers(s).odds + FORTUNE * fortune(s) + (["forage", "fish", "hunt"].includes(act) ? m.sense : 0) - 0.3 * thinned(s, act);
  if (act === "fire" || act === "light") p += (dry(s, world) || firepitAt(s, s.x, s.y) ? (sheltered(s, world) ? 0 : wx(s).fire) : -0.2) + (sheltered(s, world) ? 0.05 : 0) + (act === "fire" && firepitAt(s, s.x, s.y) ? 0.1 : 0); // a stone pit shelters the tinder; a torch head catches the same spark
  else p += (act === "hunt" ? m.sneak + SKILL_STEP * 0.75 * Ch.levelOf(s.xp?.sneaking) + (opts?.sneak ? SNEAK_SHOT : 0) : 0) - (fireNear(s) || torchLit(s) ? 0 : 0.15 * (1 - daylight(s.time))) - (sheltered(s, world) ? 0 : wx(s).work + (["forage", "hunt", "fish"].includes(act) ? wx(s).sight : 0)) + (lookoutHere(s) && ["forage", "hunt", "fish"].includes(act) ? 0.05 : 0); // sight jobs from the platform
  return clamp(p, 0.05, 0.95);
}
