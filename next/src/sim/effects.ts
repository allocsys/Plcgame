// What a completed timed action does (plan.md 6.4): the yields,
// costs and chances of the old acts (engine/run/acts-gather.js,
// acts-food.js, acts-camp.js, acts-craft.js make, acts-escape.js
// light), rolled on the sim PRNG in a fixed order. Each effect
// re-checks its context, because the world kept running while the
// action did: food can rot, a fire can go out, wood can be spent.
// Returning false is a failed roll or a refused effect; the caller
// trains the action's skills either way, success teaching more.
//
// Weather/season/gloom/fortune bends on chance and haul are wired
// (S3-T1, old conditions.js). Deferred: tool bonuses and wear,
// trait bends, remedy care and well-fed feelings. Mood odds
// are wired (S4-T3).

import type { ActionDef, ChanceInputs } from "../rules/actions.ts";
import {
  CRIT,
  MAKE_MEDICINE_XP,
  actionDef,
  haul,
  plentyFactor,
  successChance,
} from "../rules/actions.ts";
import { takeStock, thinnedShare } from "../rules/entities.ts";
import { FIRE_BURN_STEPS, TORCH_STEPS, WOOD, canStokeFuel, stokedFuelSteps } from "../rules/fire.ts";
import { KILN_BRICK_MULT } from "../rules/buildings.ts";
import { itemDef } from "../rules/items.ts";
import {
  SEASONS,
  daylightAtStep,
  fortuneOfDay,
  isRaining,
  seasonAtStep,
  windfallAtStep,
  wxAtStep,
} from "../rules/weather.ts";
import { dayAtStep } from "../rules/time-scale.ts";
import { animalDef } from "../rules/animals.ts";
import { moodOdds } from "../rules/bonds.ts";
import { afterTake, fleeFrom, isAnimal } from "./animals.ts";
import { actorSkillLevel, nearLitFire, stockEntityFor, tileCodeAt } from "./context.ts";
import { boil, cook, drink, eat, fill } from "./effects-food.ts";
import { GEAR_EFFECTS } from "./effects-gear.ts";
import { garmentDef } from "../rules/gear.ts";
import {
  garmentMake, hasTool, isHandTool, toolChanceBonus, toolDef, toolPlentyBonus, useTool,
} from "../rules/tools.ts";
import { fireLevelNear, kilnNear, millNear, SMITH_REFUSAL, SMITH_WORK, benchReady, smithReady } from "./camp.ts";
import { BUILD_EFFECTS } from "./effects-build.ts";
import { ESCAPE_EFFECTS } from "./effects-escape.ts";
import { STORES_EFFECTS } from "./effects-stores.ts";
import { inspect, repair, search } from "./effects-craft.ts";
import { chop, dig, fish, forage, gather, hunt } from "./effects-gather.ts";
import { rollPlain, wearTools } from "./effects-roll.ts";
import { note } from "./effects-shared.ts";
import { ticksToSteps } from "../rules/time-scale.ts";
import { FIRE_LEVELS } from "../rules/fire.ts";
import type { ActionEffect } from "./effects-shared.ts";
import { fail } from "./effects-shared.ts";
import { addItem, countOf, removeItem } from "./inventory.ts";
import { nextFloat } from "./rng.ts";
import { trainSkill } from "./skill-xp.ts";
import type { SimEvent } from "./events.ts";
import type { ActionState, ActorState, EntityState, SimState } from "./state.ts";
import { allocateId, findEntity, makeEntity } from "./state.ts";

export type { ActionEffect } from "./effects-shared.ts";

const fire: ActionEffect = (state, actor, action, events) => {
  // A placed fire burns on the chosen tile; the builder pays.
  const spot = action.at ?? actor;
  if (nearLitFire(state, spot.x, spot.y)) {
    return fail(actor, action, events, "A fire is already burning here.");
  }
  if (countOf(actor, "wood") < WOOD.fire) return fail(actor, action, events, `You need ${WOOD.fire} wood.`);
  removeItem(actor, "wood", WOOD.fire, events);
  if (!rollPlain(state, actor, action)) {
    addItem(state, actor, "wood", 1, events); // some wood is wasted
    return fail(actor, action, events, "The tinder will not catch. Some wood is wasted.");
  }
  // Relight the targeted or nearest dead campfire; else place a new one.
  let campfire: EntityState | undefined =
    action.targetId !== null ? findEntity(state, action.targetId) : undefined;
  if (!campfire || campfire.kind !== "campfire" || campfire.lit) {
    campfire = state.entities.find(
      (e) => e.kind === "campfire" && !e.lit &&
        Math.hypot(e.x - spot.x, e.y - spot.y) <= (action.at ? 0.5 : 1.6),
    );
  }
  if (!campfire) {
    campfire = makeEntity(allocateId(state), "campfire", spot.x, spot.y);
    state.entities.push(campfire);
  }
  campfire.lit = true;
  const level = fireLevelNear(state, campfire.x, campfire.y);
  campfire.level = level;
  campfire.fuelSteps = ticksToSteps(FIRE_LEVELS[level]?.ticks ?? 8);
  events.push({ type: "fireLit", actor: actor.id, entity: campfire.id });
  return true;
};

const stoke: ActionEffect = (state, actor, action, events) => {
  const target = action.targetId !== null ? findEntity(state, action.targetId) : undefined;
  const campfire = target?.kind === "campfire" && target.lit
    ? target
    : nearLitFire(state, actor.x, actor.y);
  if (!campfire) return fail(actor, action, events, "There is no fire next to you.");
  if (countOf(actor, "wood") < WOOD.stoke) return fail(actor, action, events, `You need ${WOOD.stoke} wood.`);
  const level = fireLevelNear(state, campfire.x, campfire.y);
  if (!canStokeFuel(campfire.fuelSteps, level)) return fail(actor, action, events, "The fire is already burning well.");
  removeItem(actor, "wood", WOOD.stoke, events);
  campfire.fuelSteps = stokedFuelSteps(campfire.fuelSteps, level);
  return true;
};

const make: ActionEffect = (state, actor, action, events) => {
  const item = action.item;
  if (!item) return fail(actor, action, events, "You do not know what to make.");
  const tool = toolDef(item);
  if (tool) {
    if (hasTool(actor.tools, item)) return fail(actor, action, events, `You already have a ${tool.name}.`);
    if (SMITH_WORK.has(item) && !smithReady(state, actor)) return fail(actor, action, events, SMITH_REFUSAL);
    if (!SMITH_WORK.has(item) && tool.bench && !benchReady(state, actor)) {
      return fail(actor, action, events, `A ${tool.name} needs a workbench: stand at one to make it.`);
    }
    for (const [m, n] of Object.entries(tool.make)) {
      if (countOf(actor, m) < n) return fail(actor, action, events, `You need ${n} ${m} for a ${tool.name}.`);
    }
    for (const [m, n] of Object.entries(tool.make)) removeItem(actor, m, n, events);
    actor.tools[item] = tool.uses;
    if (actor.hand !== undefined && isHandTool(item)) actor.hand = item;
    note(events, actor, `You make a ${tool.name} (${tool.info}; ${tool.uses} uses).`);
    return true;
  }
  const garment = garmentDef(item);
  if (garment?.make) {
    if (actor.worn[garment.slot] === item || countOf(actor, item) > 0) {
      return fail(actor, action, events, `You already have a ${garment.name}.`);
    }
    const recipe = garmentMake(actor.tools, item) ?? garment.make;
    for (const [m, n] of Object.entries(recipe)) {
      if (countOf(actor, m) < n) return fail(actor, action, events, `You need ${n} ${m} for a ${garment.name}.`);
    }
    for (const [m, n] of Object.entries(recipe)) removeItem(actor, m, n, events);
    wearTools(actor, ["needle"], events);
    actor.inv[item] = 1;
    actor.gearWear[item] = garment.life;
    // Put it on when it beats what is worn (old make).
    const worse = garmentDef(actor.worn[garment.slot]);
    if (actor.worn[garment.slot] !== "backpack" && (!worse || garment.warm + garment.rain > worse.warm + worse.rain)) {
      const old = actor.worn[garment.slot];
      if (old && old !== "shirt") actor.inv[old] = 1;
      delete actor.inv[item];
      actor.worn[garment.slot] = item;
      note(events, actor, `You make a ${garment.name} and put it on.`);
    } else {
      note(events, actor, `You make a ${garment.name} and keep it in your pack.`);
    }
    return true;
  }
  const def = itemDef(item);
  if (!def?.make) return fail(actor, action, events, "You do not know what to make.");
  if (SMITH_WORK.has(item) && !smithReady(state, actor)) return fail(actor, action, events, SMITH_REFUSAL);
  if (!SMITH_WORK.has(item) && def.bench && !benchReady(state, actor)) {
    return fail(actor, action, events, `${def.name} needs a workbench: stand at one to make it.`);
  }
  if (!SMITH_WORK.has(item) && def.kiln && !kilnNear(state, actor)) {
    return fail(actor, action, events, `${def.name} is fired in a kiln: stand at one to make it.`);
  }
  if (def.mill && !millNear(state, actor)) {
    return fail(actor, action, events, `${def.name} is ground at a mill: stand at one to make it.`);
  }
  if (def.mortar && !hasTool(actor.tools, "mortar")) {
    return fail(actor, action, events, `You need a mortar to grind ${def.name.toLowerCase()}.`);
  }
  if (def.holds && countOf(actor, item) > 0) {
    return fail(actor, action, events, `You already have a ${def.name.toLowerCase()}.`);
  }
  for (const [m, n] of Object.entries(def.make)) {
    if (countOf(actor, m) < n) {
      return fail(actor, action, events, `You need ${n} ${m} for ${def.name.toLowerCase()}.`);
    }
  }
  for (const [m, n] of Object.entries(def.make)) removeItem(actor, m, n, events);
  if (def.mortar) {
    wearTools(actor, ["mortar"], events);
    // Grinding remedies teaches medicine; treat alone needs a patient (todo #17).
    trainSkill(state, actor, "medicine", MAKE_MEDICINE_XP, events);
  }
  const fired = item === "bricks" && kilnNear(state, actor) ? KILN_BRICK_MULT : 1;
  addItem(state, actor, item, (def.yields ?? 1) * fired, events);
  return true;
};

const light: ActionEffect = (state, actor, action, events) => {
  if (actor.torchUntilStep > state.step) return fail(actor, action, events, "Your torch is already burning.");
  if (countOf(actor, "torch") < 1) return fail(actor, action, events, "You have no torch to light.");
  removeItem(actor, "torch", 1, events);
  if (!rollPlain(state, actor, action)) {
    return fail(actor, action, events, "The torch head will not catch. It is wasted.");
  }
  actor.torchUntilStep = state.step + TORCH_STEPS;
  return true;
};

// Herbs or medicine ease illness one stage (old treat; injury joins
// when injury ports). Medicine also restores a little HP.
const treat: ActionEffect = (state, actor, action, events) => {
  const remedy = action.item === "medicine" || action.item === "herbs"
    ? action.item
    : countOf(actor, "medicine") > 0 ? "medicine" : "herbs";
  if (actor.illness <= 0 && actor.injury <= 0) return fail(actor, action, events, "You need no treatment.");
  if (countOf(actor, remedy) < 1) return fail(actor, action, events, "You have no herbs or medicine.");
  removeItem(actor, remedy, 1, events);
  if (actor.illness > 0) actor.illness -= 1;
  if (actor.injury > 0) actor.injury -= 1;
  if (remedy === "medicine") {
    actor.needs.hp = Math.min(actor.needs.maxHp, actor.needs.hp + 1);
  }
  events.push({ type: "illnessEased", actor: actor.id, illness: actor.illness });
  return true;
};

// Oldest batches come up first and keep their age.
function takeFromPile(state: SimState, actor: ActorState, pile: EntityState, events: SimEvent[]): number {
  const item = pile.item as string;
  let taken = 0;
  for (const batch of pile.stored) {
    const got = addItem(state, actor, item, Math.min(batch.count, pile.count), events, false, batch.stockedStep);
    batch.count -= got;
    pile.count -= got;
    taken += got;
  }
  pile.stored = pile.stored.filter((b) => b.count > 0);
  const aged = pile.stored.reduce((n, b) => n + b.count, 0);
  const rest = addItem(state, actor, item, pile.count - aged, events, false);
  pile.count -= rest;
  return taken + rest;
}

const pickup: ActionEffect = (state, actor, action, events) => {
  const target = action.targetId !== null ? findEntity(state, action.targetId) : undefined;
  if (!target?.item || target.count < 1) return fail(actor, action, events, "There is nothing to pick up.");
  const taken = takeFromPile(state, actor, target, events);
  if (target.count <= 0) state.entities = state.entities.filter((e) => e !== target);
  return taken > 0;
};

export const ACTION_EFFECTS: Readonly<Record<string, ActionEffect>> = {
  chop,
  forage,
  gather,
  dig,
  fish,
  hunt,
  drink,
  boil,
  fill,
  eat,
  cook,
  fire,
  stoke,
  make,
  light,
  treat,
  pickup,
  ...GEAR_EFFECTS,
  ...BUILD_EFFECTS,
  ...ESCAPE_EFFECTS,
  ...STORES_EFFECTS,
  search,
  repair,
  inspect,
};

