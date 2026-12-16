import { DOG, DOG_FOOD, cleanDog, dogDist, dogFood, dogHurt, dogLabel, dogNear, dogOf, dogPos, dogPresent, dogTamed, dogTick, dogWith, emptyDog, feedDog } from "./actors/dog.js";
import { PREDATORS, SNEAK_SHOT, boarOdds, emptyPredators, predatorRisk, predatorTick, predatorsKnown } from "./actors/predators.js";
import Ch from "./character/character.js";
import Cd from "./character/conditions.js";
import Dreams from "./character/dreams.js";
import { level, mods, sicken, vitals, weak } from "./character/health.js";
import Mood from "./character/mood.js";
import { dreamNotes, milestoneNotes, moodContext, omenNotes, thresholdKinds } from "./character/omens.js";
import { builder, knows, learn, recalls, skill, train } from "./character/skills.js";
import { DAY_LEN, NIGHT_FROM, SEASONS, SEASON_LEN, SEASON_ORDER, YEAR_LEN, dayNum, daylight, isNight, seasonAt, seasonDay, seasonOf, seasonOfDay } from "./core/clock.js";
import { COLLAPSE_TICKS, DMG, HP_MAX, LOW, MAX_LEVEL, MAX_NEED, RATE, REGEN_AT, REGEN_EVERY, WARM } from "./core/needs.js";
import { clamp, isInt, seeded } from "./core/util.js";
import { TURN, WEATHER, WEATHER_DAILY, WEATHER_ODDS, forecast, raining, turnNote, weatherAt, weatherOf, weatherOfDay, windfall, wx } from "./core/weather.js";
import { BUILDINGS, FIRE_LEVELS, GARDEN_YIELD, GROW_TICKS, OVERRIPE, PLANT_BERRIES, STORE_CAP, STORE_RATE, benchAt, benchHere, buildHave, canPayBuild, fireLevelAt, firepitAt, gardenAt, gardenRipe, gardenYield, hutHere, lookoutAt, lookoutHere, payBuild, storeAt, storedCount, storedFood } from "./items/buildings.js";
import { BED, GARMENTS, HEAVY, HUT_REST, SLOTS, STIFF_TICKS, WET, bedHere, clothes, overheating, restQuality, stiff, wearFactor, wearIt, wetLabel } from "./items/clothing.js";
import { DRINK, FIRE_LOW, FIRE_TICKS, FIRE_TICKS_PIT, SIGNAL_TICKS, STOKE_TICKS, TORCH_TICKS, WOOD, torchLit } from "./items/fire.js";
import { DRY_TICKS, EAT, FOOD, MAX_BATCHES, MAX_RACKS, PERISH, RAW, RAW_RISK, RECIPES, SMOKE_TICKS, bestFood, canRecipe, foodName, raw, recipeMissing, recipeNeeds } from "./items/food.js";
import Items from "./items/items.js";
import { RAFT_PARTS, raftHere, raftLostOdds, raftOdds, raftSupplies } from "./items/raft.js";
import { foodRisk, goingOff, rackAt, smoking, spoiled, stock, stockAge, unstock } from "./items/spoilage.js";
import { BUILD_ACTS, TOOLS, TOOL_FOR, emptyTools, garmentMake, hasTool, repairCost, toolKnown, toolNearly, toolUses, toolWork, useTool } from "./items/tools.js";
import { MAX_TRAPS, TRAPS, TRAP_CAP, trapAt, trapOutcome } from "./items/traps.js";
import { POLLUTION, SPOIL_AFTER, SPOIL_RISK, canBoil, carried, setWater, sickRisk, waterAt, waterCap, waterCarried, waterRisk } from "./items/water.js";
import Pl from "./planning/planner.js";
import { ACTS, ACT_NAMES, SKILL_FAST, SKILL_STEP, WEAK_COST, WORKY, menuText, skillOf } from "./run/acts.js";
import { cleanState } from "./save/clean.js";
import { INHERIT_CAP, INHERIT_SHARE, MAX_CAMPS, MAX_GAP, MIN_GAP, ageCamp, campOf, foundCamps, inheritedSkills, legacyGame } from "./save/legacy.js";
import { newGame } from "./save/state.js";
import { ANIMALS, animalAt, animals, gameAt, shoalNear } from "./world/animals.js";
import { caveHere, fireNear, here, sheltered, stokeFire } from "./world/camp.js";
import { SPENT_MSG, STOCKS, spent, take, thinned, usedAt } from "./world/depletion.js";
import { discover } from "./world/discovery.js";
import { MAX_PATH, TERRAIN, cleanWorld, findPath, genWorld, inside, nearTile, neighbours, size, tile, walkable } from "./world/gen.js";
import { KINDS, KIND_TEXT, atSite, kindOf, seenSite, siteState } from "./world/kinds.js";
import { ESCAPE_SIGNALS, SAIL_NOTE, mirrorOdds, mirrorSky, nextShipIn, shipDay, shipHint, shipToday } from "./world/ship.js";
import Sites from "./world/sites.js";
import { HOME_RANGE, atKind, findDist, findNear, findWhere, homeBed, homeShelter, nearKind, scanLookout } from "./world/targets.js";
let __api;
// Survival engine: the code owns every number and every roll. The AI only plans.
// Being split into domain modules (plan.md R3); what remains here imports the
// extracted sections back, and engine/index.js is the facade callers use.
(function () {
  "use strict";
  // ---- Conditions: one model behind an act's time, chance and yield ----
  // Place (weather, light, terrain, game and shoals), the character (skill, traits, tools, injury, illness, tiredness, hunger, thirst, cold,
  // stiffness) and luck (the luck of the day, plus the roll itself) all push the three numbers the same way: a bad day is slow, unlikely and meagre.
  const FORTUNE = 0.04, CRIT = 0.12; // a lucky or unlucky day moves every chance by up to 4 points; 12% of the winning (or losing) band is a stroke of luck (or a mishap)
  function fortune(s) { // -1 (bad day) .. 1 (good day), seeded from the world and the day, so it needs no saved state; day 1 is always fair
    if (dayNum(s.time) <= 1) return 0;
    return seeded((isInt(s.wseed) ? s.wseed : 1) * 6007 + dayNum(s.time) * 7919 + 17)() * 2 - 1;
  }
  const strain = s => (0.1 * s.injury + Cd.effects(s).penalty + (stiff(s) ? WEAK_COST : 0) + (s.warmth < LOW ? WEAK_COST : 0)) * mods(s).grit; // illness bends odds/pace through its stage penalty (conditions.js), once
  const gloom = s => fireNear(s) || torchLit(s) ? 0 : 1 - daylight(s.time); // working in the dark without a fire
  // How long an act drags on: 1 is the usual pace. Strain, dark and bad weather slow it; good hands speed it.
  function pace(s, act, world) {
    if (!WORKY.includes(act)) return 1;
    return clamp((1 + 2 * strain(s) + 0.15 * gloom(s) + (sheltered(s, world) ? 0 : 2 * wx(s).work) - 0.8 * mods(s).work) * Mood.modifiers(s).pace, 0.7, 2); // mood and effects bend the pace, bounded in mood.js
  }
  // How much an act brings in: 1 is the usual haul. Place, tools and skill raise it; strain, dark and weather cut it; a good day lifts it a little.
  function plenty(s, act, world) {
    if (!["forage", "fish", "hunt", "chop", "gather"].includes(act)) return 1;
    const place = act === "fish" ? (shoalNear(world, s.x, s.y) ? 0.25 : 0) : act === "hunt" ? (gameAt(world, s.x, s.y) ? 0.15 : 0) + (dogWith(s) ? 0.05 : 0) : act === "forage" ? (animalAt(world, s.x, s.y) === "crab" ? 0.15 : tile(world, s.x, s.y) === "F" ? 0.1 : 0) : 0;
    const tool = (hasTool(s, "spear") ? (act === "fish" ? 0.15 : act === "hunt" ? 0.1 : 0) : 0) + (act === "fish" && hasTool(s, "rod") ? 0.1 : 0); // axe, knife and saw add flat amounts in their acts, line and bow help the chance
    const season = SEASONS[seasonOf(s)][act] ?? 1; // autumn berries, summer shoals, winter scarcity (SEASONS)
    return clamp(season + place + tool + (act === "chop" && windfall(s) ? 0.25 : 0) + 0.03 * skillOf(s, act) + 0.5 * mods(s).work - strain(s) - 0.2 * gloom(s) - (sheltered(s, world) ? 0 : 1.5 * wx(s).work) + 0.1 * fortune(s) + Cd.effects(s).haul + (act === "chop" || act === "hunt" ? mods(s).haul : 0) - 0.6 * thinned(s, act), 0.5, 1.6);
  }
  const haul = (base, f) => Math.max(1, Math.round(base * f));
  // Time an act takes for this character, as expected before any luck: skilled hands are quicker, strain and weather slow it.
  const ticksFor = (s, act, world) => {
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
  const dry = (s, world) => sheltered(s, world) || !["rain", "storm", "thunder"].includes(weatherOf(s));

  // Chance of an act working right now: base, plus terrain, tools, skill and traits, minus injury, illness, weakness, unlit night work
  // and bad weather (a shelter keeps weather out), kept within 5%..95%. Fire is about dry tinder, not light or sky: it ignores night and weather
  // work penalties and loses 20% on wet wood instead.
  // opts.sneak on a hunt (moving quietly, "hunt quietly") adds 10 points to the shot.
  function chance(s, act, world, opts) {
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

  // The kind of place an act needs you to stand at, when you are not there yet and the act could otherwise work. null = nothing to do.
  const NEEDS_AT = Object.fromEntries(Object.entries(ACTS).filter(([, a]) => a.at).map(([k, a]) => [k, a.at]));
  function approach(s, world, act, step) {
    let kind = NEEDS_AT[act];
    if (act === "forage" && step?.want?.item === "bamboo") return tile(world, s.x, s.y) === "F" ? null : "forest"; // bamboo only grows among trees
    // A named animal yield is looked for where that animal lives, not on the nearest generic ground.
    if (act === "forage" && step?.want?.item === "crab") return atKind(s, world, "crabs", s.x, s.y) ? null : "crabs";
    if (act === "forage" && ["eggs", "feathers"].includes(step?.want?.item)) return atKind(s, world, "nest", s.x, s.y) ? null : "nest";
    if (act === "hunt" && step?.want?.item === "shell") return atKind(s, world, "turtle", s.x, s.y) ? null : "turtle";
    if (kind === "drink") {
      const w = carried(s), boil = act === "boil" || step?.boil === true;
      if (!boil && w.clean) return null; // clean water in hand is drunk where he stands
      if (boil && w.dirty) return null; // carried water boils at any fire; the fire is the prep's problem
      if (w.dirty && fireNear(s) && canBoil(s)) return null; // a plain drink beside a fire boils the carried water where he stands
      if (boil && w.clean && !waterAt(s, world, s.x, s.y)) return null; // already boiled: nothing to fetch
      if (waterAt(s, world, s.x, s.y)) return null; // already at a source (a swamp underfoot counts)
      if (!boil && w.dirty && !findNear(world, s, "drink")) return null; // no source in reach: the dirty water is the last resort
    }
    if (act === "set") { // a snare wants forest or grass, a fish trap the water's edge; unnamed, whichever this tile suits
      if ((s.traps || []).length >= MAX_TRAPS) return null; // refused in place, not after a walk
      const want = step?.item === "fishtrap" ? "fishtrap" : step?.item === "snare" ? "snare" : null;
      if (want) return atKind(s, world, want, s.x, s.y) ? null : want;
      return atKind(s, world, "snare", s.x, s.y) || atKind(s, world, "fishtrap", s.x, s.y) ? null : "snare";
    }
    if (act === "search") { // a named site, or the nearest one he has found; standing on one is enough, found or not
      const want = Sites.KINDS.includes(step?.item) ? step.item : null;
      if (want) return atSite(world, want, s.x, s.y) ? null : want;
      return Sites.siteAt(world, s.x, s.y) ? null : "site";
    }
    if (act === "hut") return atKind(s, world, "upgradable", s.x, s.y) || hutHere(s) ? null : findNear(world, s, "upgradable") ? "upgradable" : null;
    if (act === "stash") return atKind(s, world, "storageroom", s.x, s.y) ? null : findNear(world, s, "storageroom") ? "storageroom" : "storage";
    if (act === "retrieve") return atKind(s, world, "storagefull", s.x, s.y) ? null : findNear(world, s, "storagefull") ? "storagefull" : "storage";
    if (act === "plant") return atKind(s, world, "gardenempty", s.x, s.y) ? null : findNear(world, s, "gardenempty") ? "gardenempty" : "garden";
    if (act === "harvest") return atKind(s, world, "gardenripe", s.x, s.y) ? null : findNear(world, s, "gardenripe") ? "gardenripe" : "garden";
    if (act === "raft" && s.raft) return raftHere(s) ? null : "raft"; // mending (or refusing) happens at the raft, not any shore
    if (act === "feed" || act === "stay" || (act === "treat" && step?.item === "dog"))
      return dogPresent(s) && dogDist(s) > 1 ? "dog" : null; // walk to the dog first; an unseen or gone dog is refused in place
    if (act === "cook" && (RECIPES[step?.item] ? RECIPES[step.item].fire : raw(s) > 0)) kind = "fire";
    if (act === "signal" && s.inv.wood >= WOOD.signal && !s.signalDays.includes(dayNum(s.time)) && !raining(s)) kind = "rocks";
    if (act === "flash") return !s.inv.mirror || !mirrorSky(s) || s.mirrorDay === dayNum(s.time) || s.signalDays.includes(dayNum(s.time)) ? null // refused in place, not after a walk
      : lookoutHere(s) || atKind(s, world, "rocks", s.x, s.y) ? null : "rocks"; // high ground: the rocks, or his own platform
    if (act === "respects") return atKind(s, world, "remains", s.x, s.y) ? null : foundCamps(s).some(c => c.respectsDay !== dayNum(s.time)) ? "remains" : null;
    return kind && !atKind(s, world, kind, s.x, s.y) ? kind : null;
  }
  // ---- Time ----
  const level2 = (s, k, d) => { s[k] = level(s[k] + d); };
  // Advance one tick. mode is "move", "work" or "sleep". Returns notes about what just happened (low needs, damage).
  // world is only for what stands on a tile (a rack in the sun); without it drying still works, just never faster.
  function tick(s, mode, rng = Math.random, world) {
    const notes = [], before = { hunger: s.hunger, thirst: s.thirst, warmth: s.warmth, energy: s.energy }, wasHot = overheating(s, world);
    const sky = weatherOf(s);
    s.time++;
    const w = wx(s), turn = turnNote(sky, weatherOf(s));
    if (turn) notes.push(turn);
    if (s.time % DAY_LEN === 0 && shipToday(s)) notes.push(SAIL_NOTE);
    if (s.time % DAY_LEN === 0 && seasonOfDay(dayNum(s.time)) !== seasonOfDay(dayNum(s.time) - 1)) notes.push(SEASONS[seasonOf(s)].turn);
    // Wind and rain eat open fires faster; a shelter on the fire's tile keeps it burning.
    if (w.drain > 1) for (const f of s.fires || []) if (!(s.shelters || []).includes(f.x + "," + f.y)) f.until -= Math.floor((w.drain - 1) * FIRE_LEVELS[fireLevelAt(s, f.x, f.y)].drainShare); // walls blunt wind and rain; a chimney shrugs both off
    s.fires = (s.fires || []).filter(f => f.until > s.time);
    // A carried torch burns down, and rain, storm or sleep put it out (a shelter keeps the rain off it).
    if (s.torchUntil > 0) {
      if (mode === "sleep") { s.torchUntil = 0; notes.push("Your torch goes out as you settle to sleep."); }
      else if (["rain", "storm", "thunder"].includes(weatherOf(s)) && !sheltered(s, world)) { s.torchUntil = 0; notes.push("The rain kills your torch."); }
      else if (s.torchUntil <= s.time) { s.torchUntil = 0; notes.push("Your torch burns out."); }
    }
    if (mode !== "sleep" && stokeFire(s, true)) notes.push("The fire is burning low, so you add a log.");
    // Worn clothes wear out: a tick of wear awake, more at work and out in rain or a storm. At a quarter left they keep only
    // half the cold and rain out (clothes()), but they never fall apart to nothing; repair brings them back.
    if (mode !== "sleep") {
      const rate = 1 + (mode === "work" ? 1 : 0) + (!sheltered(s, world) ? (w.wet >= 14 ? 2 : w.wet >= 8 ? 1 : 0) : 0);
      for (const slot of SLOTS) {
        const k = s.worn?.[slot], g = GARMENTS[k];
        if (!g) continue;
        if (!isInt(s.wear?.[k])) s.wear = { ...s.wear, [k]: g.life };
        const before = s.wear[k];
        s.wear[k] = Math.max(0, before - rate);
        if (before > g.life / 4 && s.wear[k] <= g.life / 4) notes.push("Your " + g.name + " is wearing thin; it keeps only half the cold and rain out now.");
      }
    }
    // Food past its life rots away, oldest batches first; one note however much goes.
    const rotted = [];
    for (const k of PERISH) {
      const list = s.batches?.[k];
      if (!list?.length) continue;
      const keep = list.filter(b => s.time - b[1] < Items[k].life.gone / w.spoil), lost = list.reduce((n, b) => n + b[0], 0) - keep.reduce((n, b) => n + b[0], 0);
      if (lost) { s.batches[k] = keep; s.inv[k] = Math.max(0, s.inv[k] - lost); rotted.push(k); }
    }
    if (rotted.length) notes.push("Some of your " + rotted.map(k => k === "cooked" ? "cooked food" : k === "dried" ? "dried food" : k).join(" and ") + (rotted.length > 1 || rotted[0] === "berries" ? " have" : " has") + " rotted.");
    // Stored food ages at STORE_RATE: a batch's effective age is what it had when put in, plus half the
    // time since. Past its life (weather still counts) it rots in the pit, one note however much goes.
    if (s.stores?.length) {
      let lost = false;
      for (const t of s.stores) for (const k of Object.keys(t.food || {})) {
        const keep = t.food[k].filter(b => (b[2] - b[1]) + (s.time - b[2]) * STORE_RATE < Items[k].life.gone / w.spoil);
        if (keep.length !== t.food[k].length) lost = true;
        if (keep.length) t.food[k] = keep; else delete t.food[k];
      }
      if (lost) notes.push("Some food in your storage pit has rotted.");
    }
    // Garden growth: rain and summer hurry it, a calm clear spell helps, cold, fog, storm and winter slow it. Ripe is
    // announced once; left OVERRIPE ticks past ripe the crop rots where it grew.
    if (s.gardens?.length) {
      const rate = ({ rain: 1.5, drizzle: 1.4, clear: 1.15, calm: 1.25, heat: 0.8, overcast: 1, fog: 0.75, cold: 0.5, storm: 0.5, thunder: 0.5 }[weatherOf(s)] ?? 1) * SEASONS[seasonOf(s)].garden;
      for (const t of s.gardens) {
        if (t.planted == null) continue;
        if (s.time >= t.done + OVERRIPE) { t.planted = null; t.done = null; notes.push("The berries in your garden plot have rotted on the bush."); continue; }
        const was = s.time - 1 < t.done;
        if (s.time < t.done) t.done -= rate - 1;
        if (was && s.time >= t.done) notes.push("Berries are ripe in your garden plot.");
      }
    }
    // What hangs on a rack dries: done is when it will be ready, and each tick moves it by the weather's dry rate (rain and drizzle
    // pause it, heat and a calm spell hurry it, fog and cold slow it), sun on sand doubles the pace, and a fire beside the rack
    // smokes it three times as fast, rain or not.
    // Once ready it keeps for dried food's life, then rots on the rack.
    if (s.drying?.length) {
      const sunny = ["clear", "calm", "heat"].includes(weatherOf(s));
      s.drying = s.drying.filter(d => {
        if (s.time >= d.done + Items.dried.life.gone / w.spoil) { notes.push("The dried " + d.kind + " on the rack has rotted."); return false; }
        const was = s.time - 1 < d.done; // not ready before this tick
        if (s.time < d.done) {
          const smokeFire = (s.fires || []).find(f => f.until > s.time && Math.abs(f.x - d.x) + Math.abs(f.y - d.y) <= 1);
          const rate = smokeFire ? DRY_TICKS / SMOKE_TICKS * (firepitAt(s, smokeFire.x, smokeFire.y) ? 1.5 : 1) : Math.min(2.5, w.dry * (sunny && world && tile(world, d.x, d.y) === "S" ? 2 : 1)); // a pit fire smokes half again as fast
          d.done -= rate - 1;
        }
        if (was && s.time >= d.done) notes.push("The " + d.kind + " on the rack has dried.");
        return true;
      });
    }
    const sleeping = mode === "sleep", ill = Cd.effects(s), had = Cd.labels(s), cover = sheltered(s, world), warm = fireNear(s), sick = ill.drain, m = mods(s), dress = clothes(s), hot = overheating(s, world), fx = Mood.modifiers(s), hurt0 = s.injury; // sick: the illness stage drain (conditions.js)
    s.hunger -= RATE.hunger * m.hunger * (sleeping ? 0.5 : fx.drain) * sick; // mood and effects bend the drain while awake, bounded in mood.js
    s.thirst -= RATE.thirst * m.thirst * (sleeping ? 0.5 : fx.drain) * sick * (hot ? 1.25 : 1) * (cover ? 1 + (w.thirst - 1) / 2 : w.thirst);
    s.energy += sleeping ? RATE.sleepEnergy * restQuality(s, world) * fx.rest * ill.rest * (cover ? 1 : w.rest) : -RATE.energy * m.tire * ill.tire * fx.drain * (mode === "move" ? 1.2 : 1) * (hot ? 1.2 : 1);
    let cold = WARM.night + (WARM.day - WARM.night) * daylight(s.time) + w.chill;
    if (cold < 0 && cover) cold *= hutHere(s) ? WARM.shelterKeeps / 2 : WARM.shelterKeeps; // hut walls keep twice the cold out
    if (cold < 0) cold *= m.cold * ill.cold * (1 - dress.warm); // clothes keep part of the cold out
    // Wet clothes pull heat away (a shelter keeps most of that off too); rain soaks you unless you are under cover or your clothes shed it, and fire, cover and clear air dry you.
    cold -= s.wet / WET.chill * (hutHere(s) ? 0.25 : cover ? 0.5 : 1);
    s.warmth += cold + (warm ? WARM.fire : torchLit(s) ? 1 : 0); // a torch is a little warmth in the hand
    if (w.wet && !cover) s.wet += w.wet * (1 - dress.rain);
    else s.wet -= warm ? WET.dryFire : cover ? WET.dryCover : WET.dryClear * w.dry;
    s.wet = clamp(s.wet, 0, MAX_NEED);
    for (const k of ["hunger", "thirst", "warmth", "energy"]) s[k] = clamp(s[k], 0, MAX_NEED);
    // Damage from empty needs and from untreated injury or illness.
    let dmg = (s.thirst <= 0 ? DMG.thirst : 0) + (s.hunger <= 0 ? DMG.hunger : 0) + (s.warmth <= 0 ? DMG.cold : 0)
      + (s.injury >= 2 ? DMG.bleed : 0) + (s.illness >= MAX_LEVEL ? DMG.sick : 0);
    if (dmg) { s.hp = Math.max(0, s.hp - dmg); }
    else if (s.hp < s.max - ill.maxHp && s.time % Math.round(REGEN_EVERY * m.heal * ill.heal) === 0 && s.injury === 0 && s.illness === 0 && s.hunger >= REGEN_AT && s.thirst >= REGEN_AT && s.warmth >= REGEN_AT) s.hp++;
    // Going without adds up. A wasted body cannot hold as much health.
    Cd.age(s, sleeping, m);
    s.hp = Math.min(s.hp, s.max - Cd.effects(s).maxHp);
    for (const label of Cd.labels(s)) if (!had.includes(label)) notes.push("You are " + label + ".");
    // Chills make you ill; the cold ground takes its toll on someone sleeping rough at night with no fire.
    if (s.warmth < LOW && rng() < 0.06 + (s.wet >= 50 ? WET.sick : 0)) sicken(s, "exposure");
    if (sleeping && !cover && !bedHere(s) && !warm && isNight(s.time) && rng() < 0.05) { sicken(s, "exposure"); notes.push("The cold ground chills you to the bone."); }
    // The illness itself, stage by stage (conditions.js ILLNESS): it sinks when he is cold, wet,
    // hungry, thirsty or working through it, and lifts with rest under cover (a hut best), warmth,
    // food and drink in him, and remedy care (tea, broth, herbs, medicine: s.sick.careUntil).
    // A stage holds at least a few ticks before it can sink further, so one bad hour never cascades.
    if (s.illness > 0 && s.hp > 0) {
      s.sick = Cd.cleanSick(s.sick, s.time, s.illness);
      const stage = Cd.illnessStage(s), care = s.sick.careUntil > s.time;
      if (!sleeping && stage.vomit && s.time - s.sick.lastVomit >= 6 && rng() < stage.vomit) {
        s.sick.lastVomit = s.time; s.thirst = clamp(s.thirst - 8, 0, MAX_NEED); s.hunger = clamp(s.hunger - 5, 0, MAX_NEED); s.energy = clamp(s.energy - 3, 0, MAX_NEED);
        notes.push("You are sick where you stand, and feel wrung out.");
      }
      const hardship = (s.warmth < 35 ? 1 : 0) + (s.wet >= 60 ? 1 : 0) + (s.hunger < LOW ? 1 : 0) + (s.thirst < LOW ? 1 : 0) + (!sleeping && mode === "work" && s.illness >= 2 ? 1 : 0);
      const resting = sleeping ? (hutHere(s) ? 2 : cover ? 1.6 : bedHere(s) || warm ? 1.1 : 0.4) : warm || cover ? 0.35 : 0.15;
      const fed = s.hunger >= 40 && s.thirst >= 40 && s.warmth >= 40 ? 1.3 : s.hunger < LOW || s.thirst < LOW ? 0.5 : 1;
      // Recovery is rest's work: sleeping, or awake only under remedy care by cover or fire.
      const recover = s.time > s.sick.changed ? [0, 0.09, 0.045, 0.018][s.illness] * resting * fed * (care ? 2.2 : 1) * (sleeping || care && (cover || warm) ? 1 : 0) : 0; // a stage just gained holds the tick
      const sink = s.illness < MAX_LEVEL && s.time - s.sick.changed >= 6 && hardship > 0 && !care
        ? 0.008 * hardship * (sleeping && cover ? 0.3 : 1) : 0;
      if (rng() < recover) {
        s.illness--; s.sick.changed = s.time;
        if (!s.illness) { s.sick = Cd.emptySick(); notes.push("The illness lifts. You feel yourself again."); }
        else notes.push("The illness eases: you are only " + Cd.illnessLabel(s) + " now.");
      } else if (rng() < sink) {
        sicken(s, s.sick.cause);
        notes.push("The illness deepens: you are " + Cd.illnessLabel(s) + " now. " + Cd.illnessStage(s).hint.replace(/^./, c => c.toUpperCase()) + ".");
      }
    }
    if (s.injury === 1 && s.energy >= 50 && s.hunger >= REGEN_AT && rng() < 0.04) level2(s, "injury", -1);
    predatorTick(s, mode, rng, world, notes); // after the tick's own damage: a wound from tonight bleeds from the next tick
    dogTick(s, mode, rng, world, notes); // the dog arrives, hungers, heals, leaves, or trots after you
    // Lightning in a thunderstorm: a small chance a tick in the open, twice on high ground; cover is safe. Injury, never death outright.
    if (w.bolt > 0 && !cover && s.hp > 0 && !s.over && rng() < w.bolt * (world && ["R", "H"].includes(tile(world, s.x, s.y)) ? 2 : 1)) {
      if (s.injury < MAX_LEVEL) s.injury = level(s.injury + 1);
      notes.push("Lightning strikes close enough to throw you down, stunned and hurt.");
    }
    if (hot && !wasHot) notes.push("You are overheating in these heavy clothes.");
    // Mood drifts toward its target and effects run out (mood.js); a fresh injury leaves him sore, and a
    // storm night in the open leaves him homesick. Gain and expiry lines only, never the drift itself.
    if (s.hp > 0) {
      if (s.injury > hurt0) notes.push(...Mood.grant(s, "sore"));
      if (sleeping && !cover && isNight(s.time) && ["storm", "thunder"].includes(weatherOf(s))) notes.push(...Mood.grant(s, "homesick"), ...Mood.grant(s, "chilled"));
      notes.push(...Mood.age(s, moodContext(s, world)));
      notes.push(...omenNotes(s, mode, world)); // a rare sign while awake (dreams.js), seeded, days apart
      notes.push(...milestoneNotes(s, thresholdKinds(s))); // day thresholds and the first winter day land here, mid-plan if need be
    }
    for (const [k, label] of [["hunger", "You are starving."], ["thirst", "You are parched."], ["warmth", "You are freezing."], ["energy", "You can barely stay awake."]])
      if (before[k] >= LOW && s[k] < LOW) notes.push(label);
    for (const k of ["hunger", "thirst"]) if (before[k] >= LOW / 2 && s[k] < LOW / 2) { const l = learn(s, k); if (l) notes.push(l); }
    if (s.hp <= 0) { s.over = true; s.cause = s.thirst <= 0 ? "died of thirst" : s.warmth <= 0 ? "froze to death" : s.hunger <= 0 ? "starved" : s.injury >= 2 ? "bled out" : "died of illness"; notes.push("You die: " + s.cause + "."); }
    return notes;
  }
  // Advance n ticks. Exhaustion makes you collapse and sleep rough for a few ticks. Returns notes.
  function advance(s, n, mode, rng = Math.random, world) {
    const notes = [];
    for (let i = 0; i < n && !s.over; i++) {
      notes.push(...tick(s, mode, rng, world));
      if (!s.over && s.energy <= 0 && mode !== "sleep") {
        notes.push("You collapse from exhaustion.");
        const l = learn(s, "energy"); if (l) notes.push(l);
        for (let j = 0; j < COLLAPSE_TICKS && !s.over; j++) notes.push(...tick(s, "sleep", rng, world));
      }
    }
    return notes;
  }
  // What an action may use of the engine. Built on demand, once, so the order of definitions above does not matter.
  let E = null;
  const env = () => E || (E = { wantsSpear, recalls, Items, ACTS, BED, DRINK, DRY_TICKS, EAT, ESCAPE_SIGNALS, MAX_RACKS, raining, shipToday, shipHint, mirrorOdds, mirrorSky, foundCamps, FIRE_TICKS, FOOD, GARMENTS, TOOLS, hasTool, toolUses, toolKnown, useTool, repairCost, HOME_RANGE, LOW, MAX_LEVEL, MAX_NEED, RAW, SIGNAL_TICKS, SLOTS, STIFF_TICKS, WOOD, advance, atKind, bedHere, bestFood, builder, boarOdds, predatorRisk, predatorsKnown, dayNum, dry, findWhere, fireNear, foodRisk, gameAt, animalAt, ANIMALS, haul, here, homeGo, isNight, knows, learn, level, mods, nearKind, rackAt, SITES: Sites.SITES, siteAt: Sites.siteAt, siteState, caveHere, trapAt, trapOutcome, TRAPS, MAX_TRAPS, spent, take, raw, sheltered, skill, spoiled, stock, stokeFire, stormy, tile, unstock, waterAt, waterRisk, wearIt, weatherOf, waterCap, canBoil, carried, setWater, sickRisk, POLLUTION, moodAte: (s, k) => Mood.ate(s, k, Items[k]?.eat?.wellFed), RECIPES, recipeNeeds, recipeMissing, canRecipe, sicken, illnessStage: Cd.illnessStage, illnessLabel: Cd.illnessLabel, cleanSick: Cd.cleanSick, emptySick: Cd.emptySick, moodGrant: (s, k) => Mood.grant(s, k), BUILDINGS, FIRE_LEVELS, fireLevelAt, STORE_CAP, STORE_RATE, GROW_TICKS, GARDEN_YIELD, PLANT_BERRIES, FIRE_TICKS_PIT, hutHere, storeAt, firepitAt, FIRE_LEVELS, fireLevelAt, lookoutAt, lookoutHere, gardenAt, gardenRipe, gardenYield, benchAt, benchHere, buildHave, canPayBuild, payBuild, garmentMake, storedCount, storedFood, scanLookout, forecast, SEASONS, seasonOf, torchLit, TORCH_TICKS, raftHere, raftOdds, raftLostOdds, raftSupplies, RAFT_PARTS, DOG, dogOf, dogPresent, dogTamed, dogWith, dogNear, dogDist, dogPos, dogLabel, dogFood, feedDog, dogHurt, foodName, walkable });
  function doAct(s, world, act, rng = Math.random, opts = {}) {
    const t0 = s.time, hurt0 = s.injury, was = { dog: dogTamed(s), raft: !!s.raft, site: Sites.KINDS.some(k => seenSite(s, k)) };
    const ev = perform(s, world, act, rng, opts);
    const risk = WORKY.includes(act) && s.time > t0 && !s.over ? Cd.effects(s).accident : 0;
    if (risk && rng() < risk - mods(s).sense && s.injury < MAX_LEVEL) { s.injury++; ev.notes.push("Your hands are clumsy with tiredness and you hurt yourself."); }
    // What the act leaves him feeling (mood.js): a good sleep under cover rests him, bare ground leaves
    // him sore, time by a fire warms him, a fresh injury makes him sore. Notes join the act's own.
    if (ev.ok && act === "sleep") {
      s.lastRest = restQuality(s, world);
      if (s.lastRest >= 1) ev.notes.push(...Mood.grant(s, "rested"));
      else if (s.lastRest <= RATE.sleepRough) ev.notes.push(...Mood.grant(s, "sore"));
      if (fireNear(s)) ev.notes.push(...Mood.grant(s, "warmed"));
    }
    if (ev.ok && act === "wait" && fireNear(s)) ev.notes.push(...Mood.grant(s, "warmed")); // resting by the fire
    if (ev.ok && act === "sleep") ev.notes.push(...dreamNotes(s, world)); // one dream a day, on waking; a nightmare can cancel the rested feeling
    if (s.injury > hurt0 && !ev.notes.some(n => /sore/.test(n))) ev.notes.push(...Mood.grant(s, "sore"));
    // Firsts land as the act finishes: a fire or signal lit (seen by a ship or not), a shelter
    // or hut raised, a raft part made, the raft assembled (not mended), the dog won over.
    // Tick already marked the day thresholds; a place found marked itself in discover().
    if (ev.ok) ev.notes.push(...milestoneNotes(s, [
      ...(act === "fire" ? ["fire"] : []), ...(act === "shelter" ? ["shelter"] : []), ...(act === "hut" ? ["hut"] : []),
      ...(act === "signal" || act === "flash" ? ["signal"] : []), ...(act === "make" && opts.item === "raftpart" ? ["raftpart"] : []),
      ...(act === "raft" && !was.raft && s.raft ? ["raft"] : []), ...(!was.dog && dogTamed(s) ? ["dog"] : []),
      ...(!was.site && Sites.KINDS.some(k => seenSite(s, k)) ? ["site"] : []) // spotted from a lookout (climb); walking finds mark themselves in discover()
    ]));
    if (s.time > t0 && !(s.over && !s.escaped)) { ev.gains = train(s, act, ev.ok); if (ev.enc) ev.gains.push(...train(s, ev.enc, ev.won)); }
    return ev;
  }
  // Do one non-walking act. Mutates state, rolls with rng. Returns { act, ok, msg, notes }.
  // opts.item names the food to eat (otherwise the best one in the pack).
  function perform(s, world, act, rng, opts) {
    const a = ACTS[act], code = tile(world, s.x, s.y), r = (ok, msg, notes = []) => ({ act, ok, msg, notes });
    if (!a || act === "goto") return r(false, "Unknown action.");
    if (s.over) return r(false, "");
    const forest = code === "F", water = nearTile(world, s.x, s.y, "W"), inv = s.inv;
    // The roll itself carries the luck: the best slice of a success is a stroke of luck (+1 haul, a tick saved on a long job), the worst
    // slice of a failure a mishap (a tick lost). No extra random numbers are drawn.
    if (spent(s, act, s.x, s.y)) return r(false, SPENT_MSG[act]);
    let luck = 0;
    const roll = () => {
      const p = chance(s, act, world, opts), u = rng(), ok = u < p;
      luck = ok ? (u < p * CRIT ? 1 : 0) : u > 1 - (1 - p) * CRIT ? -1 : 0;
      return ok;
    };
    const spend = () => { const t = ticksFor(s, act, world); return advance(s, t + (luck < 0 ? 1 : luck > 0 && t >= 3 ? -1 : 0), "work", rng, world); };
    const fate = ok => ok ? (luck > 0 ? " A stroke of luck." : "") : luck < 0 ? " Bad luck." : "";
    const f = plenty(s, act, world), bonus = () => luck > 0 ? 1 : 0;
    const c = { s, world, rng, opts, a, code, r, forest, water, inv, roll, spend, fate, f, bonus, act };
    const out = ACTS[a.runAs || act].run(c, env());
    if (out.ok) take(s, act);
    return out;
  }

  // ---- Plans ----
  // The AI returns { narration, route: [[x,y],...], steps: [{act, x?, y?}] }. Anything else is dropped. Numbers the AI invents
  // (hp, chances, results) never reach the state: the engine rolls everything itself.
  const MAX_ROUTE = 6, MAX_STEPS = 6, MAX_TICKS = 48, STOP_HP = 0.3;
  // "gather 6 wood" / "fish until I have 3": the act repeats until the pack holds enough (bounded by the time budget).
  const YIELDS = {};
  for (const [k, it] of Object.entries(Items)) if (it.from) (YIELDS[it.from] ||= []).push(k);
  const MAX_WANT = 30, MAX_REPEAT = 20;
  const wantOf = (act, w) => w && typeof w === "object" && (YIELDS[act] || []).includes(w.item) && isInt(w.n) && w.n >= 1 && w.n <= MAX_WANT ? { item: w.item, n: w.n, total: w.total === true } : null;
  const pt = (w, p) => {
    const x = Array.isArray(p) ? p[0] : p?.x, y = Array.isArray(p) ? p[1] : p?.y;
    return inside(w, x, y) ? [x, y] : null;
  };
  // Hunt stance: fight or flee decides what happens when a boar charges (fight wins if both are given), sneak adds to the shot.
  const huntStance = s => s && typeof s === "object" ? { ...(s.fight === true ? { fight: true } : s.flee === true ? { flee: true } : {}), ...(s.sneak === true ? { sneak: true } : {}) } : {};
  function sanitizePlan(raw, world) {
    const a = raw && typeof raw === "object" ? raw : {};
    const route = (Array.isArray(a.route) ? a.route : []).map(p => pt(world, p)).filter(Boolean).slice(0, MAX_ROUTE);
    const steps = [];
    for (const s of Array.isArray(a.steps) ? a.steps : []) {
      const act = String(typeof s === "string" ? s : s?.act || "").toLowerCase();
      if (!ACTS[act]) continue;
      if (act === "goto") {
        const kind = s && typeof s === "object" ? kindOf(s.to) : null, p = kind ? null : pt(world, s);
        if (kind) steps.push({ act, to: kind }); else if (p) steps.push({ act, x: p[0], y: p[1] });
      }
      else if (act === "eat" && s && typeof s === "object" && FOOD.includes(s.item)) steps.push({ act, item: s.item });
      else if (act === "cook" && s && typeof s === "object" && RECIPES[String(s.item || "").toLowerCase()]) steps.push({ act, item: String(s.item).toLowerCase() });
      else if (act === "feed") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; steps.push(FOOD.includes(item) ? { act, item } : { act }); }
      else if (act === "treat" && s && typeof s === "object" && String(s.item || "").toLowerCase() === "dog") steps.push({ act, item: "dog" });
      else if (act === "make" || act === "wear") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; if ((GARMENTS[item] && (act === "wear" || GARMENTS[item].make)) || (act === "make" && (Items[item]?.make || TOOLS[item]))) steps.push({ act, item }); }
      else if (act === "set") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; steps.push(TRAPS[item] ? { act, item } : { act }); }
      else if (act === "search") { const item = s && typeof s === "object" ? String(s.item || s.to || "").toLowerCase() : ""; const kind = Sites.KINDS.includes(item) ? item : kindOf(item); steps.push(Sites.KINDS.includes(kind) ? { act, item: kind } : { act }); }
      else if (act === "repair") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; steps.push(TOOLS[item] || GARMENTS[item] || SLOTS.includes(item) ? { act, item } : { act }); }
      else if (act === "strip") { const item = s && typeof s === "object" ? String(s.item || "").toLowerCase() : ""; steps.push(SLOTS.includes(item) || GARMENTS[item] ? { act, item } : { act }); }
      else if (act === "boil" || (act === "drink" && s && typeof s === "object" && s.boil === true)) steps.push({ act: "drink", boil: true }); // one meaning: boil, then drink
      else {
        const want = s && typeof s === "object" ? wantOf(act, s.want) : null;
        steps.push({ act, ...(want ? { want } : {}), ...(act === "hunt" ? huntStance(s) : {}) });
      }
      if (steps.length >= MAX_STEPS) break;
    }
    return { narration: typeof a.narration === "string" ? a.narration.trim().slice(0, 600) : "", route, steps };
  }

  // Walk to a tile one step at a time. Returns { ok, msg }. Stops early if you are badly hurt or the time budget runs out.
  function walkTo(s, world, x, y, ctx, events, rng, arrive) {
    const path = findPath(world, s.x, s.y, x, y);
    if (!path) { events.push({ act: "goto", ok: false, msg: "You cannot find a way there.", notes: [] }); return false; }
    const hp0 = s.hp;
    for (const [px, py] of path) {
      const cost = TERRAIN[tile(world, px, py)].cost;
      if (ctx.budget < cost) { events.push({ act: "goto", ok: false, msg: "You stop to get your bearings.", notes: [] }); return false; }
      s.x = px; s.y = py; ctx.budget -= cost; ctx.trail.push([px, py]);
      const seen0 = s.predators?.last, notes = advance(s, cost, "move", rng, world);
      if (notes.length) events.push({ act: "goto", ok: !s.over, msg: "", notes, ...(s.predators?.last !== seen0 ? { predator: true } : {}) }); // the painter shows its eyes for this step
      if (s.over) return false;
      discover(s, events, world);
      if (s.hp < hp0 && s.hp <= s.max * STOP_HP) { events.push({ act: "goto", ok: false, msg: "You stop, in no state to go on.", notes: [] }); return false; }
    }
    events.push({ act: "goto", ok: true, msg: arrive || "You arrive at " + TERRAIN[tile(world, x, y)].name + ".", notes: [] });
    return true;
  }
  // Walk to the nearest tile of a kind. quiet = an act is about to use the spot, so no "already there" line.
  function goKind(s, world, kind, ctx, events, rng, quiet) {
    if (atKind(s, world, kind, s.x, s.y)) { if (!quiet) events.push({ act: "goto", ok: true, msg: "You are already there.", notes: [] }); return true; }
    const t = findNear(world, s, kind);
    if (!t) { events.push({ act: "goto", ok: false, msg: Sites.KINDS.includes(kind) ? "You have not found " + Sites.SITES[kind].title + " yet." : kind === "site" ? "You have found nowhere worth searching yet." : "You find no " + (kind === "forage" ? "good ground" : kind === "fishing" ? "water" : kind) + " within reach.", notes: [] }); return false; }
    return walkTo(s, world, t[0], t[1], ctx, events, rng, KIND_TEXT[kind]);
  }
  // Worth carving a spear before a hunt or a catch: he has none in hand, and practice or going badly hungry has taught him it
  // helps. A broken spear (0 uses) is always remade: he has had one, so he knows.
  const wantsSpear = s => !hasTool(s, "spear") && (toolUses(s, "spear") === 0 || skill(s, "hunting") >= 1 || skill(s, "fishing") >= 1 || (s.lessons?.hunger || 0) >= Ch.lessonsNeeded(s.char));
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
  function homeGo(s, w, shelterWhy, bedWhy) {
    const t = !sheltered(s, w) && homeShelter(s, w), b = !t && bedWhy && !bedHere(s) && !sheltered(s, w) && homeBed(s, w), at = t || b;
    return at ? { act: "goto", x: at[0], y: at[1], why: t ? shelterWhy : bedWhy } : null;
  }
  function prerequisite(s, w, step, tries) {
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
  const MAX_PREP = 10, PREP_TICKS = 18; // at most this much time is spent getting ready for one step
  // Execute a sanitized plan. Each event is stamped with t (the clock), at (index in the trail) and v (health and needs) as of the moment
  // it happened, so the UI can play the plan back over time. Mutates state. Returns { events, ticks, stopped, trail } where each event is { act, ok, msg, notes } and trail is the tiles walked, [[x, y], ...] from the start.
  // A failed walk ends the plan (the rest assumed you got there). A failed act only costs time. Plans also end on death, rescue,
  // low health or when the per-command time budget is used up.
  function runPlan(s, world, plan, rng = Math.random) {
    const events = [], start = s.time, ctx = { budget: MAX_TICKS, trail: [[s.x, s.y]] };
    let stopped = null;
    Object.defineProperty(events, "push", { value: ev => Array.prototype.push.call(events, Object.assign(ev, { t: s.time, at: ctx.trail.length - 1, v: vitals(s) })) });
    const todo = [...plan.route.map(([x, y]) => ({ act: "goto", x, y })), ...plan.steps];
    discover(s, events, world); // a camp or a site right beside you from the start
    const q = {
      acts: ACTS, fireNear, sheltered: s => sheltered(s, world),
      hasNear: (s, kind) => !!findNear(world, s, kind),
      travels: (s, act, st) => !!approach(s, world, act, st),
      atWater: s => !!waterAt(s, world, s.x, s.y),
      trip: (s, st) => st.act === "goto" ? (st.to ? findDist(world, s, st.to) : findDist(world, s, null, st.x, st.y)) ?? 0
        : approach(s, world, st.act, st) ? findDist(world, s, approach(s, world, st.act, st)) ?? 0 : 0,
      within: (s, kind, steps) => !!findNear(world, s, kind, steps),
      dueTrapWithin: (s, steps, due) => (s.traps || []).some(t => s.time - t.set >= due && (findDist(world, s, null, t.x, t.y) ?? 99) <= steps),
      isNight, weather: weatherOf, FIRE_LOW, WOOD, LOW, BED, GARMENTS, HEAVY, overheating, knows, bedHere, builder, dayNum,
      home: s => !!homeShelter(s, world),
      fit: s => !s.injury && !s.illness && s.energy >= 35 && !Cd.shuns(s, "hunt") && !Mood.avoids(s, "hunt"),
      smoking,
      predatorRisk: s => predatorRisk(s, world),
      forecast: s => forecast(s).code,
      season: s => seasonOf(s),
      wantsSpear,
      toolWork, wearFactor
    };
    const say = (ok, msg) => events.push({ act: "plan", ok, msg, notes: [] });
    // Carry out one step, doing whatever it needs first. needs = interrupt the work for hunger, thirst, cold or exhaustion.
    function achieve(st, needs) {
      // An explicit order to boil water is never swapped for a plain drink: if no fire can be made, the step is skipped instead.
      if (st.act === "drink" && st.boil && !fireNear(s) && s.inv.wood < WOOD.fire && !nearKind(s, world, "forest") && !(carried(s).clean && !carried(s).dirty && !waterAt(s, world, s.x, s.y))) {
        say(false, "You have no wood and no way to make a fire, so you cannot boil water.");
        return;
      }
      // Do whatever the act needs first (find food, gather wood, light a fire), one engine-chosen step at a time.
      let said = null;
      let t0 = s.time, prep = 0, repeats = 0;
      const want = st.want, goal = want ? (want.total ? want.n : s.inv[want.item] + want.n) : 0;
      if (want && s.inv[want.item] >= goal) { say(true, "You already have " + s.inv[want.item] + " " + want.item + "."); return; }
      for (; !stopped && !s.over; prep++) {
        const tries = prep;
        let pre = tries < MAX_PREP && s.time - t0 < PREP_TICKS ? prerequisite(s, world, st, tries) : null;
        let cur = pre ? { act: pre.act, ...(pre.want ? { want: pre.want } : {}), ...(pre.item ? { item: pre.item } : {}) } : st; // a prep step keeps its want, so approach() walks to the right animal
        // A prep step may need prep of its own (cure -> boil salt -> light a fire; raft -> make parts -> twist rope):
        // ask again for the step in hand, a few deep, so chains of making resolve instead of failing in place.
        for (let depth = 0; pre && cur.act !== "goto" && depth < 3; depth++) {
          const deeper = prerequisite(s, world, cur, tries);
          if (!deeper) break;
          pre = deeper;
          cur = { act: pre.act, ...(pre.want ? { want: pre.want } : {}), ...(pre.item ? { item: pre.item } : {}) };
        }
        if (needs && pre?.act !== "goto") { const tm = s.time; if (!tend(cur.act, st.act)) break; if (s.time > tm) t0 += s.time - tm; }
        if (pre && pre.why !== said) { said = pre.why; say(true, pre.why); }
        // The next thing to do is to walk to something you already have (your shelter, a burning fire): go, then look again.
        if (pre && pre.act === "goto") {
          if (!walkTo(s, world, pre.x, pre.y, ctx, events, rng, pre.arrive || "You arrive at " + (atSite(world, "cave", pre.x, pre.y) ? "the cave." : atKind(s, world, "shelter", pre.x, pre.y) ? "your shelter." : atKind(s, world, "bed", pre.x, pre.y) ? "your bed." : atKind(s, world, "rack", pre.x, pre.y) ? "the drying rack." : "the fire."))) stopped = s.over ? "over" : "walk";
          t0 = s.time; // the walk is not part of the time allowed for getting ready
          continue;
        }
        // Not at the right place for this act (the plan's route was off or missing): walk to the nearest right place first.
        const hold = pre && (st.act === "drink" && cur.act === "fire" && !raining(s) && !carried(s).dirty ? "water" : st.act === "treat" && cur.act === "forage" ? "forest" : null);
        const kind = approach(s, world, cur.act, cur) || (hold && !atKind(s, world, hold, s.x, s.y) ? hold : null);
        if (kind && !goKind(s, world, kind, ctx, events, rng, true)) { stopped = s.over ? "over" : "walk"; break; }
        if (ctx.budget < ticksFor(s, cur.act)) { stopped = "time"; break; }
        const hp0 = s.hp, tm0 = s.time, seen0 = s.predators?.last, ev = doAct(s, world, cur.act, rng, cur);
        if (s.predators?.last !== seen0) ev.predator = true; // the painter shows its eyes for this step
        ctx.budget -= s.time - tm0;
        events.push(ev);
        if (!s.over && s.hp < hp0 && s.hp <= s.max * STOP_HP) { stopped = "hurt"; break; }
        if (!pre) {
          if (!want || s.inv[want.item] >= goal || ++repeats >= MAX_REPEAT) break;
          prep = -1; t0 = s.time; // another go, with a fresh allowance for getting ready
        }
      }
      if (want && !s.over && s.inv[want.item] < goal) say(false, "You stop with " + s.inv[want.item] + " of " + goal + " " + want.item + ".");
    }
    // Deal with anything pressing before working on. false = the work has to be dropped.
    function tend(act, goal) {
      const camp = Pl.campDue(s, act, goal, q);
      if (camp && !stopped && !s.over) {
        s.campTry = dayNum(s.time); say(true, camp.say);
        for (const step of camp.steps) { if (stopped || s.over || ctx.budget < ACTS[step.act].ticks) break; achieve(step, false); }
      }
      const dress = Pl.dressDue(s, act, goal, q);
      if (dress && !stopped && !s.over && ctx.budget >= ACTS[dress.steps[0].act].ticks) {
        if (dress.made) s.dressTry = dayNum(s.time);
        say(true, dress.say);
        for (const step of dress.steps) { if (stopped || s.over) break; achieve(step, false); }
      }
      const heal = Pl.healthDue(s, act, goal, q);
      if (heal && !stopped && !s.over) tendWound(heal);
      if (stopped || s.over) return false;
      // A recipe from a surplus when spirits or hunger call for it, or broth/tea for the ill. Once a command.
      const recipe = !ctx.recipe && !stopped && !s.over && Pl.recipeDue(s, act, goal, q);
      if (recipe) { ctx.recipe = true; say(true, recipe.say); for (const step of recipe.steps) { if (stopped || s.over || ctx.budget < ACTS[step.act].ticks) break; achieve(step, false); } }
      const cool = Pl.coolDue(s, act, goal, q);
      if (cool && !stopped && !s.over && ctx.budget >= ACTS[cool.steps[0].act].ticks) { say(true, cool.say); achieve(cool.steps[0], false); }
      if (!ctx.fed && !stopped && !s.over && Pl.fireDue(s, act, goal, q)) {
        ctx.fed = true; say(true, "Your fire will be dying down, so you go back to feed it.");
        const wood = s.inv.wood;
        if (!goKind(s, world, "fire", ctx, events, rng, true)) stopped = s.over ? "over" : "walk";
        else if (s.inv.wood === wood && stokeFire(s, false)) say(true, "You feed the fire.");
      }
      const dry = !ctx.dried && Pl.dryDue(s, act, goal, q);
      if (dry && !stopped && !s.over) dryOff(dry);
      // Stored food fetched, a ripe plot harvested, a surplus stashed, an empty plot planted. Once a command.
      const built = !ctx.built && !stopped && !s.over && Pl.buildingDue(s, act, goal, q);
      if (built) { ctx.built = true; say(true, built.say); achieve(built.steps[0], false); }
      // Hungry, with a trap set a while ago a short walk away, he checks it before looking for food some other way. Once a command.
      const trap = !ctx.trapped && !stopped && !s.over && Pl.trapDue(s, act, goal, q);
      if (trap) { ctx.trapped = true; say(true, trap.say); achieve(trap.steps[0], false); }
      // Dusk with predators likely and no fire: light one before dark. Once a command, so a failed lighting is not retried.
      const guard = !ctx.guarded && !stopped && !s.over && Pl.predatorDue(s, act, goal, q);
      if (guard) { ctx.guarded = true; say(true, guard.say); achieve(guard.steps[0], false); }
      // The dog is hungry and there is food to spare: he is fed from the surplus, once a command,
      // never from the castaway's own next meal (planner.js dogDue keeps the bounds).
      const dog = !ctx.dogFed && !stopped && !s.over && Pl.dogDue(s, act, goal, q);
      if (dog) { ctx.dogFed = true; say(true, dog.say); achieve(dog.steps[0], false); }
      // Low mood with every need met: a comfort first (a cooked meal, a rest by the fire), once a command.
      const comfort = !ctx.comforted && !stopped && !s.over && Pl.comfortDue(s, act, goal, q);
      if (comfort) { ctx.comforted = true; say(true, comfort.say); for (const step of comfort.steps) { if (stopped || s.over || ctx.budget < ACTS[step.act].ticks) break; achieve(step, false); } }
      for (const { need, below, giveUp, say: line } of Pl.pressing(s, act, goal, q)) {
        if (stopped || s.over) continue;
        const fits = !need.takes || ctx.budget >= ACTS[need.takes].ticks; // no time left to deal with it: only the fail check below applies
        if (fits) say(true, line);
        const enough = Math.max(need.enough, below);
        for (let i = 0; fits && i < 3 && s[need.key] < enough && !stopped && !s.over; i++) {
          const before = s[need.key];
          achieve(need.step, false);
          if (s[need.key] <= before) break;
        }
        // Still badly off, or help is far and it did not work: the job is left for later.
        if (need.fail && s[need.key] < giveUp && !stopped && !s.over) { say(false, need.fail); stopped = "needs"; }
      }
      // A broken or nearly broken tool is remade or mended before the job that uses it, gathering what it needs first.
      // Once a command: if the materials are not to be had, the job goes ahead without it rather than trying again.
      const tool = !ctx.tooled && !stopped && !s.over && Pl.toolDue(s, act, goal, q);
      if (tool) { ctx.tooled = true; say(true, tool.say); for (const step of tool.steps) { if (stopped || s.over) break; achieve(step, false); } }
      // Tomorrow's sky, as he reads it: fill up before a heatwave, gather wood before a cold snap or a storm, roof before thunder.
      // Once a command, and each prep stops once it is done (full containers, wood in hand, a shelter near), so it cannot loop.
      const skyPrep = !ctx.sky && !stopped && !s.over && Pl.weatherDue(s, act, goal, q);
      if (skyPrep) { ctx.sky = true; say(true, skyPrep.say); for (const step of skyPrep.steps) { if (stopped || s.over) break; achieve(step, false); } }
      // Passing a source with room in the containers, he tops up, once a command.
      const refill = !ctx.filled && !stopped && !s.over && Pl.refillDue(s, act, goal, q);
      if (refill) { ctx.filled = true; say(true, refill.say); achieve(refill.steps[0], false); }
      // In autumn a smaller surplus is put by before winter (salt, rack or pit), once a command.
      const stockpile = !ctx.stockpiled && !stopped && !s.over && Pl.seasonDue(s, act, goal, q);
      if (stockpile) { ctx.stockpiled = true; say(true, stockpile.say); achieve(stockpile.steps[0], false); }
      // A surplus of raw food near a rack is hung to dry before it turns, once a command, after pressing needs are dealt with.
      const hang = !ctx.hung && !stopped && !s.over && Pl.hangDue(s, act, goal, q);
      if (hang) { ctx.hung = true; say(true, hang.say); achieve(hang.steps[0], false); }
      return !stopped && !s.over;
    }
    function tendWound(heal) {
      if (heal.say) say(true, heal.say);
      if (!s.inv.herbs && !s.inv.medicine) s.healTry = dayNum(s.time);
      for (let i = 0; i < heal.tries && !s.inv.herbs && !s.inv.medicine && !stopped && !s.over && ctx.budget >= ACTS.forage.ticks; i++) achieve({ act: "forage" }, false);
      if ((s.inv.herbs || s.inv.medicine) && !stopped && !s.over && ctx.budget >= ACTS.treat.ticks) achieve({ act: "treat" }, false);
      else if (heal.fail && !stopped && !s.over) { say(false, heal.fail); stopped = "needs"; }
    }
    // Get under cover or beside a fire and wait there until the worst of the wet is gone. Once a command.
    function dryOff(dry) {
      ctx.dried = true; say(true, dry.say);
      const home = dry.home && homeGo(s, world, "");
      if (home && !walkTo(s, world, home.x, home.y, ctx, events, rng, "You arrive at your shelter.")) { stopped = s.over ? "over" : "walk"; return; }
      for (const step of dry.steps) { if (stopped || s.over || ctx.budget < ACTS[step.act].ticks) return; achieve(step, false); }
      const drying = () => sheltered(s, world) || (fireNear(s) && !wx(s).wet);
      for (let i = 0; i < 6 && !stopped && !s.over && ctx.budget > 0 && s.wet >= Pl.DRY && drying(); i++) achieve({ act: "wait" }, false);
    }
    // Gather what the rest of the plan will use up before walking off to use it. skip = steps that trip made unnecessary.
    const skip = new Set();
    let muddled = false;
    function provision(from) {
      if (Cd.foggy(s)) { if (!muddled && Pl.shortfalls(s, todo.slice(from), q).length) { muddled = true; say(false, "Your head is too foggy to think ahead."); } return; }
      for (const { item, total, redundant } of Pl.shortfalls(s, todo.slice(from), q)) {
        if (stopped || s.over) return;
        say(true, "You need " + total + " " + item + " for what you have in mind, so you gather it before setting out.");
        achieve({ act: Pl.MATERIALS[item].act, want: { item, n: total, total: true } }, true);
        if (s.inv[item] >= total) redundant.forEach(st => skip.add(st));
      }
      // Setting out on a long trip with room in the containers, he fills up first while water is still near.
      const fill = !ctx.filled && !stopped && !s.over && Pl.fillDue(s, todo[from], q);
      if (fill) { ctx.filled = true; say(true, fill.say); achieve(fill.steps[0], true); }
    }
    for (let i = 0; i < todo.length; i++) {
      const st = todo[i];
      if (s.over) break;
      if (i === 0 || st.act === "goto") provision(i);
      if (stopped === "over") stopped = null;
      if (stopped || s.over) break;
      if (skip.has(st)) continue;
      if (st.act === "goto") {
        const ok = st.to ? goKind(s, world, st.to, ctx, events, rng) : walkTo(s, world, st.x, st.y, ctx, events, rng);
        if (!ok) { stopped = s.over ? null : "walk"; break; }
        continue;
      }
      achieve(st, true);
      if (stopped === "over") stopped = null;
      if (stopped) break;
    }
    return { events, ticks: s.time - start, stopped, trail: ctx.trail };
  }

  // ---- Text for the prompt and the UI ----
  const needLabel = v => v >= 80 ? "fine" : v >= 50 ? "okay" : v >= LOW ? "low" : "critical";
  const levelLabel = n => ["none", "mild", "bad", "severe"][level(n)];
  const invText = inv => Object.entries(inv).filter(([, n]) => n > 0).map(([k, n]) => n + " " + k).join(", ") || "nothing";
  function statusText(s, world) {
    const code = tile(world, s.x, s.y), around = neighbours(world, s.x, s.y).map(([x, y]) => TERRAIN[tile(world, x, y)].name);
    return "DAY " + dayNum(s.time) + " (" + seasonOf(s) + ", day " + seasonDay(dayNum(s.time)) + " of " + SEASON_LEN + (isNight(s.time) ? ", night" : ", day") + "), weather: " + wx(s).name + ". Sky signs: " + forecast(s).text + " POSITION " + s.x + "," + s.y + " on " + TERRAIN[code].name + ", next to " + [...new Set(around)].join(", ") + ". "
      + "HP " + s.hp + "/" + s.max + ". hunger " + needLabel(s.hunger) + ", thirst " + needLabel(s.thirst) + ", warmth " + needLabel(s.warmth) + ", energy " + needLabel(s.energy)
      + ". injury " + levelLabel(s.injury) + ", illness " + (Cd.illnessLabel(s) ? Cd.illnessLabel(s) + " (" + levelLabel(s.illness) + (s.sick?.cause && s.sick.cause !== "unknown" ? ", from " + s.sick.cause : "") + "; " + Cd.illnessStage(s).hint + ")" : "none") + ". Mood " + Mood.band(s).kind + " (" + Math.round(Mood.moodOf(s)) + ")"
      + (Mood.report(s).length ? ", effects: " + Mood.report(s).map(r => r.label + " (" + r.left + " ticks left)").join(", ") : "") + ". PACK: " + invText(s.inv) + ". "
      + "Wearing: " + (SLOTS.map(k => GARMENTS[s.worn?.[k]] ? GARMENTS[s.worn[k]].name + (wearFactor(s, s.worn[k]) < 1 ? " (worn thin)" : "") : null).filter(Boolean).join(", ") || "nothing") + (s.gear?.length ? " (also carrying: " + s.gear.map(g => GARMENTS[g].name).join(", ") + ")" : "") + ", " + wetLabel(s.wet) + (Cd.labels(s).length ? ", " + Cd.labels(s).join(", ") : "") + (stiff(s) ? ", stiff from the ground" : "") + (overheating(s) ? ", overheating" : "") + ". "
      + (Object.keys(TOOLS).some(k => toolKnown(s, k)) ? "Tools: " + Object.keys(TOOLS).filter(k => toolKnown(s, k)).map(k => TOOLS[k].name + (toolUses(s, k) === 0 ? " (broken)" : " (" + toolUses(s, k) + " uses left)")).join(", ") + ". " : "")
      + (bedHere(s) ? (caveHere(s, world) ? "A bed of leaves is laid in the cave. " : sheltered(s) ? "A bed of leaves is laid in your shelter here. " : "A bed of leaves is here. ") : "")
      + (Sites.siteAt(world, s.x, s.y) ? "You are at " + Sites.SITES[Sites.siteAt(world, s.x, s.y).kind].title + ". " : "")
      + (Sites.KINDS.some(k => seenSite(s, k)) ? "Places found (goto wreck|cave|spring, search to look through one): " + Sites.KINDS.filter(k => seenSite(s, k)).map(k => { const p = Sites.siteOf(world, k); return Sites.SITES[k].name + " at " + p.x + "," + p.y + (k === "wreck" && siteState(s, k).looted ? " (searched)" : ""); }).join("; ") + ". " : "")
      + (weatherOf(s) === "fog" ? "Fog hides tracks and shoals. " : (animalAt(world, s.x, s.y) ? "Sign here: " + ANIMALS[animalAt(world, s.x, s.y)].sign + ". " : "") + (shoalNear(world, s.x, s.y) && animalAt(world, s.x, s.y) !== "fish" ? "Fish shoal in the water here. " : ""))
      + (windfall(s) ? "Fallen branches litter the ground after the storm. " : "")
      + (foundCamps(s).length ? "Old camps found (goto remains; respects at a grave once a day teaches its lesson): " + foundCamps(s).map(c => c.who + "'s grave at " + c.x + "," + c.y + " (lasted " + c.days + " days, " + c.cause + ")").join("; ") + ". " : "") + (Object.keys(STOCKS).some(a => spent(s, a, s.x, s.y)) ? "This spot is running out (" + Object.keys(STOCKS).filter(a => spent(s, a, s.x, s.y)).join(", ") + "). " : "") + (shipHint(s).text + " ") + (fireNear(s) ? "A fire burns here. " : "") + (caveHere(s, world) ? "The cave shelters you here. " : hutHere(s) ? "You are in your hut. " : sheltered(s) ? "You are in your shelter. " : "")
      + (waterCap(s) ? "Carried water: " + carried(s).clean + " clean, " + carried(s).dirty + " dirty" + (carried(s).dirty ? " (unboiled)" : "") + " of " + waterCap(s) + " drinks. " : "")
      + ((s.racks || []).length ? "Drying racks at " + s.racks.map(([x, y]) => x + "," + y).join("; ") + ". " : "")
      + ((s.traps || []).length ? "Traps set (check to collect): " + s.traps.map(t => TRAPS[t.kind].name + " at " + t.x + "," + t.y + " (set " + (s.time - t.set) + " ticks ago, " + t.uses + " uses left)").join("; ") + ". " : "")
      + ((s.drying || []).length ? "On the rack: " + s.drying.map(d => d.n + " " + d.kind + (s.time >= d.done ? " (dried, ready to collect)" : " (drying)")).join(", ") + ". " : "")
      + (PERISH.some(k => goingOff(s, k)) ? "Some food in the pack is going off. " : "")
      + (predatorsKnown(s) && predatorRisk(s, world) >= 0.01 && s.time % DAY_LEN >= 12 ? "Predators hunt after dark and no fire burns near you; a fire keeps them away. " : "")
      + ((s.huts || []).length ? "Huts at " + s.huts.join("; ") + " (goto hut). " : "")
      + ((s.stores || []).length ? "Storage pits (stash/retrieve): " + s.stores.map(t => t.x + "," + t.y + " holding " + storedCount(t) + "/" + STORE_CAP + (storedCount(t) ? " (" + Object.entries(t.food).map(([k, list]) => list.reduce((n, b) => n + b[0], 0) + " " + k).join(", ") + ")" : "")).join("; ") + ". " : "")
      + ((s.firepits || []).length ? "Fireplaces: " + s.firepits.map(p => FIRE_LEVELS[fireLevelAt(s, p[0], p[1])].name + " at " + p[0] + "," + p[1]).join("; ") + ". " : "")
      + ((s.lookouts || []).length ? "Lookout platforms at " + s.lookouts.map(([x, y]) => x + "," + y).join("; ") + (lookoutHere(s) ? " (you are on one: climb to look around)" : "") + ". " : "")
      + ((s.gardens || []).length ? "Garden plots: " + s.gardens.map(t => t.x + "," + t.y + (t.planted == null ? " (empty, plant berries)" : gardenRipe(s, t) ? " (ripe, harvest)" : " (growing)")).join("; ") + ". " : "")
      + ((s.benches || []).length ? "Workbenches at " + s.benches.map(([x, y]) => x + "," + y).join("; ") + (benchHere(s) ? " (you stand at one: advanced tools and arrows can be made and mended)" : " (goto bench; advanced tools and arrows are made there)") + ". " : "")
      + (lookoutHere(s) && weatherOf(s) !== "fog" ? (() => { const near = [...new Set(animals(world).filter(a => Math.abs(a.x - s.x) + Math.abs(a.y - s.y) <= 2).map(a => ANIMALS[a.kind].sign))]; return near.length ? "From the lookout: " + near.join(", ") + " nearby. " : ""; })() : "")
      + (torchLit(s) ? "A lit torch burns in your hand (" + (s.torchUntil - s.time) + " ticks left). " : "")
      + (s.raft ? "Your raft waits at " + s.raft.x + "," + s.raft.y + " (hull " + s.raft.hull + "/100; launch to sail, odds about " + Math.round(raftOdds(s) * 100) + "% in this weather with what you carry). " : (s.inv.raftpart || 0) ? "Raft parts in the pack: " + s.inv.raftpart + "/" + RAFT_PARTS + " (raft assembles them on the shore). " : "")
      + (dogPresent(s) || ["gone", "dead"].includes(dogOf(s).state) && dogOf(s).seen ? "Dog: " + dogLabel(s) + (dogOf(s).state === "wild" ? " at the edge of camp (feed the dog to win him over)" : dogOf(s).state === "taming" ? " (feed the dog to win him over)" : dogOf(s).state === "tamed" ? " (feed the dog, call the dog, tell the dog to stay)" : "") + ". " : "")
      + (dogWith(s) && weatherOf(s) !== "fog" ? (() => { const near = [...new Set(animals(world).filter(a => Math.abs(a.x - s.x) + Math.abs(a.y - s.y) <= 2 && ANIMALS[a.kind].hunt != null).map(a => ANIMALS[a.kind].sign))]; return near.length ? dogOf(s).name + " scents " + near.join(", ") + " nearby. " : ""; })() : "")
      + (Dreams.milestoneList(s).length ? "Milestones marked: " + Dreams.milestoneList(s).map(m => m.label.toLowerCase() + " (day " + m.day + ")").join(", ") + ". " : "")
      + (Dreams.DREAMS[s.omens?.dreamKind] && dayNum(s.time) - s.omens.dreamDay <= 1 ? "Last night: " + Dreams.DREAMS[s.omens.dreamKind].label + ". " : "")
      + (Dreams.OMENS[s.omens?.omenKind] && dayNum(s.time) - s.omens.omenDay <= 1 ? "Recent omen: " + Dreams.OMENS[s.omens.omenKind].label + ". " : "")
      + (s.legacyGift ? "Inherited from " + s.legacyGift.who + ": " + (Object.keys(s.legacyGift.skills).length ? Object.entries(s.legacyGift.skills).map(([k, xp]) => k + " level " + Ch.levelOf(xp)).join(", ") : "no skills") + ". " : "")
      + "Signals seen: " + s.signalDays.length + "/" + ESCAPE_SIGNALS + (s.inv.mirror ? " (a signal mirror in the pack: flash it on a clear ship day)" : "") + ".";
  }
  // Short map legend for the prompt: tile codes and where the lake, forests and rocks are (centres only, to keep it small).
  function mapText(world) {
    const { w, h } = size(world), where = code => {
      let n = 0, sx = 0, sy = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (world.rows[y][x] === code) { n++; sx += x; sy += y; }
      return n ? TERRAIN[code].name + " around " + Math.round(sx / n) + "," + Math.round(sy / n) : null;
    };
    return "MAP " + w + "x" + h + " (x right, y down): " + ["W", "F", "R", "S", "M", "H"].map(where).filter(Boolean).join("; ") + ".";
  }
  const api = {
    DAY_LEN, NIGHT_FROM, isNight, dayNum, SEASONS, SEASON_ORDER, SEASON_LEN, YEAR_LEN, seasonOfDay, seasonDay, seasonAt, seasonOf, WEATHER, WEATHER_DAILY, WEATHER_ODDS, weatherOfDay, weatherAt, weatherOf, wx, forecast, windfall, turnNote, daylight, TURN, MAX_NEED, HP_MAX, LOW, RATE, WARM, DMG, MAX_LEVEL, COLLAPSE_TICKS, TERRAIN, FOOD,
    ITEMS: Items, raw, YIELDS, MAX_WANT, ESCAPE_SIGNALS, shipDay, shipToday, nextShipIn, shipHint, mirrorOdds, mirrorSky, inheritedSkills, INHERIT_SHARE, INHERIT_CAP, WOOD, FIRE_TICKS, SIGNAL_TICKS, STOKE_TICKS, FIRE_LOW, stokeFire, EAT, ACTS, ACT_NAMES, MAX_ROUTE, MAX_STEPS, MAX_TICKS, MAX_PATH,
    SITES: Sites.SITES, sites: Sites.sites, siteAt: Sites.siteAt, siteOf: Sites.siteOf, seenSite, siteState, caveHere,
    STOCKS, usedAt, spent, take, MAX_CAMPS, MIN_GAP, MAX_GAP, legacyGame, campOf, ageCamp, discover, foundCamps, seeded, animals, ANIMALS, animalAt, gameAt, shoalNear, genWorld, cleanWorld, tile, inside, walkable, nearTile, findPath, KINDS, atKind, findNear, findWhere, homeShelter, homeBed, HOME_RANGE, approach, newGame, cleanState, fireNear, sheltered,
    GARMENTS, SLOTS, BED, STIFF_TICKS, WET, clothes, wearFactor, wetLabel, bedHere, stiff, overheating, restQuality, wearIt, TOOLS, TOOL_FOR, toolUses, hasTool, toolKnown, toolNearly, useTool, repairCost, toolWork, POLLUTION, RAW_RISK, SPOIL_RISK, SPOIL_AFTER, waterAt, waterRisk, sickRisk, foodRisk, stockAge, spoiled, goingOff, stock, unstock, PERISH, MAX_BATCHES, MAX_RACKS, DRY_TICKS, SMOKE_TICKS, rackAt, smoking, TRAPS, MAX_TRAPS, TRAP_CAP, trapAt, trapOutcome, raining, waterCap, waterCarried, canBoil, carried,
    TORCH_TICKS, torchLit, RAFT_PARTS, raftHere, raftOdds, raftLostOdds, raftSupplies, BUILDINGS, BUILD_ACTS, STORE_CAP, STORE_RATE, GROW_TICKS, GARDEN_YIELD, PLANT_BERRIES, OVERRIPE, FIRE_TICKS_PIT, HUT_REST, hutHere, storeAt, firepitAt, FIRE_LEVELS, fireLevelAt, lookoutAt, lookoutHere, gardenAt, gardenRipe, gardenYield, benchAt, benchHere, buildHave, canPayBuild, payBuild, garmentMake, emptyTools, storedCount, storedFood, scanLookout,
    RECIPES, recipeNeeds, recipeMissing, canRecipe, sicken, MILESTONES: Dreams.MILESTONES, milestoneList: Dreams.milestoneList, nextMilestones: Dreams.nextMilestones, hasMilestone: Dreams.hasMilestone, DREAMS: Dreams.DREAMS, OMENS: Dreams.OMENS, illnessStage: Cd.illnessStage, illnessLabel: Cd.illnessLabel, DOG, DOG_FOOD, emptyDog, cleanDog, dogOf, dogPresent, dogTamed, dogWith, dogNear, dogDist, dogPos, dogLabel, dogFood, feedDog, dogHurt, vitals, moodContext, moodOf: Mood.moodOf, moodBand: Mood.band, moodModifiers: Mood.modifiers, knows, learn, skill, skillOf, ticksFor, FORTUNE, fortune, pace, plenty, strain, boarOdds, PREDATORS, predatorRisk, predatorsKnown, emptyPredators, weak, dry, train, prerequisite, menuText, chance, tick, advance, doAct, sanitizePlan, runPlan, statusText, mapText, needLabel
  };
  __api = api;
})();
export default __api;
