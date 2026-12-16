// Prerequisites: what has to happen before an act can work, and env(), the engine
// surface an action's prep/do may use. Built on demand, once, contents exact.
import { DOG, dogDist, dogFood, dogHurt, dogLabel, dogNear, dogOf, dogPos, dogPresent, dogTamed, dogWith, feedDog } from "../actors/dog.js";
import { boarOdds, predatorRisk, predatorsKnown } from "../actors/predators.js";
import Ch from "../character/character.js";
import Cd from "../character/conditions.js";
import { level, mods, sicken } from "../character/health.js";
import Mood from "../character/mood.js";
import { builder, knows, learn, recalls, skill } from "../character/skills.js";
import { SEASONS, dayNum, isNight, seasonOf } from "../core/clock.js";
import { LOW, MAX_LEVEL, MAX_NEED } from "../core/needs.js";
import { forecast, raining, weatherOf } from "../core/weather.js";
import { BUILDINGS, FIRE_LEVELS, GARDEN_YIELD, GROW_TICKS, PLANT_BERRIES, STORE_CAP, STORE_RATE, benchAt, benchHere, buildHave, canPayBuild, fireLevelAt, firepitAt, gardenAt, gardenRipe, gardenYield, hutHere, lookoutAt, lookoutHere, payBuild, storeAt, storedCount, storedFood, tentUpAt } from "../items/buildings.js";
import { BED, GARMENTS, SLOTS, STIFF_TICKS, bedHere, wearIt } from "../items/clothing.js";
import { DRINK, FIRE_TICKS, FIRE_TICKS_PIT, SIGNAL_TICKS, TORCH_TICKS, WOOD, torchLit } from "../items/fire.js";
import { DRY_TICKS, EAT, FOOD, MAX_RACKS, RAW, RECIPES, bestFood, canRecipe, foodName, raw, recipeMissing, recipeNeeds } from "../items/food.js";
import Items from "../items/items.js";
import { RAFT_PARTS, raftCapacity, raftHere, raftLostOdds, raftOdds, raftSize, raftSupplies } from "../items/raft.js";
import { foodRisk, rackAt, spoiled, stock, unstock } from "../items/spoilage.js";
import { TOOLS, garmentMake, hasTool, repairCost, toolKnown, toolUses, useTool } from "../items/tools.js";
import { MAX_TRAPS, TRAPS, trapAt, trapOutcome } from "../items/traps.js";
import { POLLUTION, canBoil, carried, setWater, sickRisk, waterAt, waterCap, waterRisk } from "../items/water.js";
import { ACTS } from "./acts.js";
import { dry, haul } from "./conditions.js";
import { advance } from "./tick.js";
import { foundCamps } from "../save/legacy.js";
import { ANIMALS, animalAt, gameAt } from "../world/animals.js";
import { caveHere, fireNear, here, hutCover, shelterFull, sheltered, stokeFire } from "../world/camp.js";
import { spent, take } from "../world/depletion.js";
import { tile, walkable } from "../world/gen.js";
import { siteState } from "../world/kinds.js";
import { ESCAPE_SIGNALS, mirrorOdds, mirrorSky, shipHint, shipToday } from "../world/ship.js";
import Sites from "../world/sites.js";
import { HOME_RANGE, atKind, findWhere, homeBed, homeShelter, nearKind, scanLookout } from "../world/targets.js";

// What an action may use of the engine. Built on demand, once, so the order of definitions above does not matter.
let E = null;

export const env = () => E || (E = { wantsSpear, recalls, Items, ACTS, BED, DRINK, DRY_TICKS, EAT, ESCAPE_SIGNALS, MAX_RACKS, raining, shipToday, shipHint, mirrorOdds, mirrorSky, foundCamps, FIRE_TICKS, FOOD, GARMENTS, TOOLS, hasTool, toolUses, toolKnown, useTool, repairCost, HOME_RANGE, LOW, MAX_LEVEL, MAX_NEED, RAW, SIGNAL_TICKS, SLOTS, STIFF_TICKS, WOOD, advance, atKind, bedHere, bestFood, builder, boarOdds, predatorRisk, predatorsKnown, dayNum, dry, findWhere, fireNear, foodRisk, gameAt, animalAt, ANIMALS, haul, here, homeGo, isNight, knows, learn, level, mods, nearKind, rackAt, SITES: Sites.SITES, siteAt: Sites.siteAt, siteState, caveHere, trapAt, trapOutcome, TRAPS, MAX_TRAPS, spent, take, raw, sheltered, hutCover, shelterFull, skill, spoiled, stock, stokeFire, stormy, tile, unstock, waterAt, waterRisk, wearIt, weatherOf, waterCap, canBoil, carried, setWater, sickRisk, POLLUTION, moodAte: (s, k) => Mood.ate(s, k, Items[k]?.eat?.wellFed), RECIPES, recipeNeeds, recipeMissing, canRecipe, sicken, illnessStage: Cd.illnessStage, illnessLabel: Cd.illnessLabel, cleanSick: Cd.cleanSick, emptySick: Cd.emptySick, moodGrant: (s, k) => Mood.grant(s, k), BUILDINGS, FIRE_LEVELS, fireLevelAt, STORE_CAP, STORE_RATE, GROW_TICKS, GARDEN_YIELD, PLANT_BERRIES, FIRE_TICKS_PIT, hutHere, storeAt, firepitAt, FIRE_LEVELS, fireLevelAt, lookoutAt, lookoutHere, gardenAt, gardenRipe, gardenYield, benchAt, benchHere, buildHave, canPayBuild, payBuild, tentUpAt, garmentMake, storedCount, storedFood, scanLookout, forecast, SEASONS, seasonOf, torchLit, TORCH_TICKS, raftHere, raftOdds, raftLostOdds, raftSupplies, raftCapacity, raftSize, RAFT_PARTS, DOG, dogOf, dogPresent, dogTamed, dogWith, dogNear, dogDist, dogPos, dogLabel, dogFood, feedDog, dogHurt, foodName, walkable });

// Worth carving a spear before a hunt or a catch: he has none in hand, and practice or going badly hungry has taught him it
// helps. A broken spear (0 uses) is always remade: he has had one, so he knows.
export const wantsSpear = s => !hasTool(s, "spear") && (toolUses(s, "spear") === 0 || skill(s, "hunting") >= 1 || skill(s, "fishing") >= 1 || (s.lessons?.hunger || 0) >= Ch.lessonsNeeded(s.char));

// Where the next meal should come from. After two empty tries at one source, the other is tried.
function foodSource(s, w, tries, needRaw) {
  const opts = [];
  if (nearKind(s, w, "fishing")) opts.push("fish");
  if (nearKind(s, w, "game") && !Cd.shuns(s, "hunt") && !Mood.avoids(s, "hunt")) opts.push("hunt"); // too worn out, sore or feverish to choose a risky hunt himself (a typed hunt still goes ahead)
  if (!needRaw && nearKind(s, w, "forage")) {
    // Berries are the quick answer in daylight; in the dark or foul weather a fish is no worse a bet.
    if (!isNight(s.time) || !opts.length) opts.unshift("forage"); else opts.push("forage");
  }
  // Crabs cook, so a shore of them is a raw-food source too (berries and eggs are not gathered for the pot unasked:
  // eggs come with ordinary foraging, crabs are the shore's answer when there is nothing to cook).
  if (needRaw && nearKind(s, w, "crabs")) opts.push("forage");
  if (!opts.length) return null;
  return opts[Math.floor(tries / 2) % opts.length];
}

const stormy = (s, world) => ["storm", "thunder"].includes(weatherOf(s)) && !sheltered(s, world);

// Walk back to cover you already own: the next step { act: "goto", x, y, why } when a shelter (or, with a second text, a bed) is close, else null.
export function homeGo(s, w, shelterWhy, bedWhy) {
  const t = !sheltered(s, w) && homeShelter(s, w), b = !t && bedWhy && !bedHere(s) && !sheltered(s, w) && homeBed(s, w), at = t || b;
  return at ? { act: "goto", x: at[0], y: at[1], why: t ? shelterWhy : bedWhy } : null;
}

export function prerequisite(s, w, step, tries) {
  const act = step.act, inv = s.inv;
  const wood = (n, what) => inv.wood < n && nearKind(s, w, "forest") ? { act: "chop", why: "You need " + n + " wood for " + what + ", so you gather some first." } : null;
  const food = needRaw => {
    if (s.thirst < 35 && (carried(s).clean || nearKind(s, w, "water"))) return { act: "drink", why: "You are parched, so you drink before going on." };
    const shy = nearKind(s, w, "game") && (Cd.shuns(s, "hunt") || Mood.avoids(s, "hunt"));
    const src = foodSource(s, w, tries, needRaw), lead = shy ? "You are in no state to risk a hunt" : needRaw ? "You have nothing to cook" : "You have nothing to eat";
    if (!src) return null;
    if (src === "forage") return needRaw ? { act: "forage", want: { item: "crab", n: 1 }, why: lead + ", so you gather crabs on the shore." } : { act: "forage", why: lead + ", so you look for berries." };
    if (!hasTool(s, "spear") && (inv.wood >= WOOD.spear || nearKind(s, w, "forest"))) return wood(WOOD.spear, "a spear") || { act: "spear", why: lead + ". A spear will help, so you carve one." };
    return { act: src, why: lead + ", so you " + (src === "fish" ? "try to catch a fish." : "go hunting.") };
  };
  const a = ACTS[act], def = a && ACTS[a.prepAs || act];
  return def?.prep ? def.prep({ s, w, step, tries, act, inv, wood, food }, env()) : null;
}

export const MAX_PREP = 10, PREP_TICKS = 18; // at most this much time is spent getting ready for one step
