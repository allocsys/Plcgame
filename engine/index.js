// Engine facade: the old Survival API, unchanged, assembled from the domain
// modules (plan.md R3). Callers and tests import this; the rules live in
// core/, world/, character/, items/, actors/, planning/, run/, story/ and save/.
import { PARTY_CAP, PERSONAL as PERSONAL_FIELDS, actorName, actorView, companionNote, actorsOf, addActor, aliveActors, heroOf, isAlive as actorAlive, makeActor, partySize, promoteNext } from "./actors/actor.js";
import { REL_EVENTS, applyRelEvent, bondLabel, charisma, cleanRel, ensureRel, fightChance, hasTrait, leading, relOf, refusesToLeave, startRel, willHelp, willShareLast, willingness } from "./actors/bond.js";
import { CONDUCT_EVENTS, RATIONS, applyRation, conductLabel, conductOf, conductRisk, crisisLoyalty, exposureCheck, grievanceFactor, justified, perceivedConduct, recordConduct, setRation, shareOut } from "./actors/conduct.js";
import { ARRIVALS, PICK_CAP, POOL_SIZE, acceptJoinCounter, arrivalChance, candidatePool, dismissNewcomer, generateChar, offerJoin, pickCandidates, rollArrival } from "./actors/gen.js";
import { PROPOSAL_KINDS, STANCES, TOGETHER_ACTS, applyProposal, makeProposal, needFit, needUrgency, persuade, persuasionTerms } from "./actors/talk.js";
import { rankFor, shareOutJobs } from "./actors/delegate.js";
import { QUEUE_MAX, clearQueue, dequeue, enqueue, moveQueued } from "./actors/queue.js";
import { PARTY_LOG_MAX, cleanPartyLog, memoryLine, partyLogLines, recordParty } from "./actors/party-log.js";
import { conductLine, reactionLine } from "./actors/react.js";
import { handleDeath, heroCausedDeath } from "./actors/death.js";
import { RAFT_GATHER, RESCUE, boardRescue, cleanRescue, dismissRescue, endingFacts, expireRescue, finishRaftEscape, openRescue, raftBoarding, raftCandidates, rescueCandidates } from "./actors/rescue.js";
import { boardingConsent, planRaftLaunch, raftLoad, resolveRaftVoyage, takeRaftSupplies } from "./actors/voyage.js";
import { CRISIS_KINDS, EXTREMES, activeCrisis, cleanCrisis, dailyExtremes, expireCrisis, extremeKind, extremeRisk, resolveCrisis } from "./actors/extremes.js";
import { CAMP_RANGE, FIRE_RANGE, campCentre, campDuplicate, campPlacement, campQuality, campReach, learnCamp, placementWalk, structuresOf } from "./planning/camp-sense.js";
import { ACT_LABEL, CLAIM_TTL, candidatesFor, chooseAssignments, cleanOrder, cleanQueue, cleanTask, freshClaims, moveItem, orderFeasible, resolveClaims, taskLabel, taskProgress } from "./planning/party.js";
import "./run/party.js"; // registers companion execution with tick (C4)
import { DOG, DOG_FOOD, cleanDog, dogDist, dogFood, dogHurt, dogLabel, dogNear, dogOf, dogPos, dogPresent, dogTamed, dogWith, emptyDog, feedDog } from "./actors/dog.js";
import { PREDATORS, boarOdds, emptyPredators, predatorRisk, predatorsKnown } from "./actors/predators.js";
import Cd from "./character/conditions.js";
import Dreams from "./character/dreams.js";
import { sicken, vitals, weak } from "./character/health.js";
import Mood from "./character/mood.js";
import { moodContext } from "./character/omens.js";
import { knows, learn, skill, train } from "./character/skills.js";
import { DAWN_HOUR, DAY_LEN, NIGHT_FROM, SEASONS, SEASON_LEN, SEASON_ORDER, YEAR_LEN, dayNum, daylight, isNight, seasonAt, seasonDay, seasonOf, seasonOfDay, clockHour } from "./core/clock.js";
import { COLLAPSE_TICKS, DMG, HP_MAX, LOW, MAX_LEVEL, MAX_NEED, RATE, WARM } from "./core/needs.js";
import { seeded } from "./core/util.js";
import { TURN, WEATHER, WEATHER_DAILY, WEATHER_ODDS, forecast, raining, turnNote, weatherAt, weatherOf, weatherOfDay, windfall, wx } from "./core/weather.js";
import { BUILDINGS, FIRE_LEVELS, GARDEN_YIELD, GROW_TICKS, OVERRIPE, PLANT_BERRIES, STORE_CAP, STORE_RATE, benchAt, benchHere, buildHave, canPayBuild, fireLevelAt, firepitAt, gardenAt, gardenRipe, gardenYield, hutHere, lookoutAt, lookoutHere, payBuild, storeAt, storedCount, storedFood, TENT_EXPAND, TENT_INSULATE, TENT_CAP_MAX, TENT_INS_MAX, tentUpAt, tentCapAt, tentInsAt, cleanTentUp } from "./items/buildings.js";
import { BED, GARMENTS, HUT_REST, SLOTS, STIFF_TICKS, WET, bedHere, clothes, overheating, restQuality, stiff, wearFactor, wearIt, wetLabel } from "./items/clothing.js";
import { FIRE_LOW, FIRE_TICKS, FIRE_TICKS_PIT, SIGNAL_TICKS, STOKE_TICKS, TORCH_TICKS, WOOD, torchLit } from "./items/fire.js";
import { DRY_TICKS, EAT, FOOD, MAX_BATCHES, MAX_RACKS, PERISH, RAW_RISK, RECIPES, SMOKE_TICKS, canRecipe, raw, recipeMissing, recipeNeeds } from "./items/food.js";
import Items from "./items/items.js";
import { RAFT_CAPACITY, RAFT_ENLARGE, RAFT_PARTS, packSupplies, raftCapacity, raftHere, raftLostOdds, raftOdds, raftSize, raftSupplies } from "./items/raft.js";
import { foodRisk, goingOff, rackAt, smoking, spoiled, stock, stockAge, unstock } from "./items/spoilage.js";
import { BUILD_ACTS, TOOLS, TOOL_FOR, emptyTools, garmentMake, hasTool, repairCost, toolKnown, toolNearly, toolUses, toolWork, useTool } from "./items/tools.js";
import { MAX_TRAPS, TRAPS, TRAP_CAP, trapAt, trapOutcome } from "./items/traps.js";
import { POLLUTION, SPOIL_AFTER, SPOIL_RISK, canBoil, carried, sickRisk, waterAt, waterCap, waterCarried, waterRisk } from "./items/water.js";
import { ACTS, ACT_NAMES, menuText, skillOf } from "./run/acts.js";
import { approach } from "./run/approach.js";
import { FORTUNE, chance, dry, fortune, pace, plenty, strain, ticksFor } from "./run/conditions.js";
import { doAct } from "./run/doact.js";
import { MAX_ROUTE, MAX_STEPS, MAX_TICKS, MAX_WANT, YIELDS, sanitizePlan } from "./run/plans.js";
import { prerequisite } from "./run/prereq.js";
import { runPlan } from "./run/runplan.js";
import { advance, tick } from "./run/tick.js";
import { cleanState } from "./save/clean.js";
import { INHERIT_CAP, INHERIT_SHARE, MAX_CAMPS, MAX_GAP, MIN_GAP, ageCamp, campOf, foundCamps, inheritedSkills, legacyGame } from "./save/legacy.js";
import { newGame } from "./save/state.js";
import { mapText, needLabel, statusText } from "./story/status.js";
import { ANIMALS, animalAt, animals, gameAt, shoalNear } from "./world/animals.js";
import { caveHere, coverKeeps, fireNear, hutCover, shelterFull, sheltered, stokeFire, wetChillShare } from "./world/camp.js";
import { REGROWTH_PER_EXTRA, STOCKS, spent, stockBack, stockCap, take, usedAt } from "./world/depletion.js";
import { discover } from "./world/discovery.js";
import { MAX_PATH, TERRAIN, cleanWorld, findPath, genWorld, inside, nearTile, tile, walkable } from "./world/gen.js";
import { KINDS, seenSite, siteState } from "./world/kinds.js";
import { ESCAPE_SIGNALS, mirrorOdds, mirrorSky, nextShipIn, shipDay, shipHint, shipToday } from "./world/ship.js";
import Sites from "./world/sites.js";
import { HOME_RANGE, atKind, findNear, findWhere, homeBed, homeShelter, scanLookout } from "./world/targets.js";

const api = {
  PARTY_CAP, PERSONAL_FIELDS, makeActor, actorView, actorsOf, heroOf, aliveActors, actorAlive, actorName, companionNote, partySize, addActor, promoteNext, stockCap, stockBack, REGROWTH_PER_EXTRA,
  REL_EVENTS, startRel, cleanRel, relOf, ensureRel, applyRelEvent, willingness, willShareLast, willHelp, refusesToLeave, fightChance, bondLabel, leading, charisma, hasTrait,
  PROPOSAL_KINDS, STANCES, TOGETHER_ACTS, rankFor, shareOutJobs, makeProposal, needFit, needUrgency, persuasionTerms, persuade, applyProposal,
  CAMP_RANGE, FIRE_RANGE, campCentre, campDuplicate, campPlacement, campQuality, campReach, learnCamp, placementWalk, structuresOf,
  ACT_LABEL, CLAIM_TTL, candidatesFor, chooseAssignments, cleanTask, cleanOrder, cleanQueue, QUEUE_MAX, enqueue, dequeue, moveQueued, clearQueue, freshClaims, moveItem, orderFeasible, resolveClaims, taskLabel, taskProgress,
  POOL_SIZE, PICK_CAP, ARRIVALS, generateChar, candidatePool, pickCandidates, arrivalChance, rollArrival, offerJoin, acceptJoinCounter, dismissNewcomer,
  CONDUCT_EVENTS, RATIONS, conductOf, perceivedConduct, conductLabel, conductRisk, crisisLoyalty, justified, grievanceFactor, recordConduct, exposureCheck, setRation, shareOut, applyRation,
  PARTY_LOG_MAX, cleanPartyLog, recordParty, memoryLine, partyLogLines, conductLine, reactionLine, handleDeath, heroCausedDeath,
  RESCUE, RAFT_GATHER, cleanRescue, openRescue, rescueCandidates, boardRescue, dismissRescue, expireRescue, raftBoarding, raftCandidates, finishRaftEscape, endingFacts, boardingConsent, planRaftLaunch, raftLoad, takeRaftSupplies, resolveRaftVoyage, EXTREMES, CRISIS_KINDS, cleanCrisis, activeCrisis, extremeRisk, extremeKind, dailyExtremes, expireCrisis, resolveCrisis,
  DAWN_HOUR, clockHour, DAY_LEN, NIGHT_FROM, isNight, dayNum, SEASONS, SEASON_ORDER, SEASON_LEN, YEAR_LEN, seasonOfDay, seasonDay, seasonAt, seasonOf, WEATHER, WEATHER_DAILY, WEATHER_ODDS, weatherOfDay, weatherAt, weatherOf, wx, forecast, windfall, turnNote, daylight, TURN, MAX_NEED, HP_MAX, LOW, RATE, WARM, DMG, MAX_LEVEL, COLLAPSE_TICKS, TERRAIN, FOOD,
  ITEMS: Items, raw, YIELDS, MAX_WANT, ESCAPE_SIGNALS, shipDay, shipToday, nextShipIn, shipHint, mirrorOdds, mirrorSky, inheritedSkills, INHERIT_SHARE, INHERIT_CAP, WOOD, FIRE_TICKS, SIGNAL_TICKS, STOKE_TICKS, FIRE_LOW, stokeFire, EAT, ACTS, ACT_NAMES, MAX_ROUTE, MAX_STEPS, MAX_TICKS, MAX_PATH,
  SITES: Sites.SITES, sites: Sites.sites, siteAt: Sites.siteAt, siteOf: Sites.siteOf, seenSite, siteState, caveHere,
  STOCKS, usedAt, spent, take, MAX_CAMPS, MIN_GAP, MAX_GAP, legacyGame, campOf, ageCamp, discover, foundCamps, seeded, animals, ANIMALS, animalAt, gameAt, shoalNear, genWorld, cleanWorld, tile, inside, walkable, nearTile, findPath, KINDS, atKind, findNear, findWhere, homeShelter, homeBed, HOME_RANGE, approach, newGame, cleanState, fireNear, sheltered, shelterFull, hutCover, coverKeeps, wetChillShare,
  GARMENTS, SLOTS, BED, STIFF_TICKS, WET, clothes, wearFactor, wetLabel, bedHere, stiff, overheating, restQuality, wearIt, TOOLS, TOOL_FOR, toolUses, hasTool, toolKnown, toolNearly, useTool, repairCost, toolWork, POLLUTION, RAW_RISK, SPOIL_RISK, SPOIL_AFTER, waterAt, waterRisk, sickRisk, foodRisk, stockAge, spoiled, goingOff, stock, unstock, PERISH, MAX_BATCHES, MAX_RACKS, DRY_TICKS, SMOKE_TICKS, rackAt, smoking, TRAPS, MAX_TRAPS, TRAP_CAP, trapAt, trapOutcome, raining, waterCap, waterCarried, canBoil, carried,
  TORCH_TICKS, torchLit, RAFT_PARTS, RAFT_ENLARGE, RAFT_CAPACITY, raftSize, raftCapacity, packSupplies, raftHere, raftOdds, raftLostOdds, raftSupplies, BUILDINGS, BUILD_ACTS, STORE_CAP, STORE_RATE, GROW_TICKS, GARDEN_YIELD, PLANT_BERRIES, OVERRIPE, FIRE_TICKS_PIT, HUT_REST, hutHere, storeAt, firepitAt, FIRE_LEVELS, fireLevelAt, lookoutAt, lookoutHere, gardenAt, gardenRipe, gardenYield, benchAt, benchHere, buildHave, canPayBuild, payBuild, TENT_EXPAND, TENT_INSULATE, TENT_CAP_MAX, TENT_INS_MAX, tentUpAt, tentCapAt, tentInsAt, cleanTentUp, garmentMake, emptyTools, storedCount, storedFood, scanLookout,
  RECIPES, recipeNeeds, recipeMissing, canRecipe, sicken, MILESTONES: Dreams.MILESTONES, milestoneList: Dreams.milestoneList, nextMilestones: Dreams.nextMilestones, hasMilestone: Dreams.hasMilestone, DREAMS: Dreams.DREAMS, OMENS: Dreams.OMENS, illnessStage: Cd.illnessStage, illnessLabel: Cd.illnessLabel, DOG, DOG_FOOD, emptyDog, cleanDog, dogOf, dogPresent, dogTamed, dogWith, dogNear, dogDist, dogPos, dogLabel, dogFood, feedDog, dogHurt, vitals, moodContext, moodOf: Mood.moodOf, moodBand: Mood.band, moodModifiers: Mood.modifiers, moodRefusal: Mood.refusalChance, moodFollow: Mood.followWillingness, knows, learn, skill, skillOf, ticksFor, FORTUNE, fortune, pace, plenty, strain, boarOdds, PREDATORS, predatorRisk, predatorsKnown, emptyPredators, weak, dry, train, prerequisite, menuText, chance, tick, advance, doAct, sanitizePlan, runPlan, statusText, mapText, needLabel
};
export default api;
