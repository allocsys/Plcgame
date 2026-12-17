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
  actionDef,
  haul,
  plentyFactor,
  successChance,
} from "../rules/actions.ts";
import { takeStock, thinnedShare } from "../rules/entities.ts";
import { FIRE_BURN_STEPS, TORCH_STEPS, WOOD, canStokeFuel, stokedFuelSteps } from "../rules/fire.ts";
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
import { GEAR_TOOLS } from "../rules/gear.ts";
import type { ActionEffect } from "./effects-shared.ts";
import { fail } from "./effects-shared.ts";
import { addItem, countOf, removeItem } from "./inventory.ts";
import { nextFloat } from "./rng.ts";
import type { ActionState, ActorState, EntityState, SimState } from "./state.ts";
import { allocateId, findEntity, makeEntity } from "./state.ts";

export type { ActionEffect } from "./effects-shared.ts";

// The success roll, carrying the luck: the best slice of a success is
// a stroke of luck (+1 haul), as in the old perform(). One draw.
interface Roll {
  ok: boolean;
  bonus: number;
  plenty: number;
}

// Sky inputs shared by every roll (old chance()/plenty()).
function skyInputs(state: SimState, actor: ActorState, actionId: string): ChanceInputs {
  const wx = wxAtStep(state.seed, state.step);
  const season = SEASONS[seasonAtStep(state.step)];
  const lit = nearLitFire(state, actor.x, actor.y) !== null || actor.torchUntilStep > state.step;
  const seasonMul =
    actionId === "forage" ? season.forage
    : actionId === "fish" ? season.fish
    : actionId === "hunt" ? season.hunt
    : 1;
  return {
    weatherWork: wx.work,
    sight: wx.sight,
    gloom: lit ? 0 : 1 - daylightAtStep(state.step),
    seasonMul,
    fortune: fortuneOfDay(state.seed, dayAtStep(state.step)),
    fireBonus: wx.fire,
    wetWood: isRaining(wx.code),
    windfall: actionId === "chop" && windfallAtStep(state.seed, state.step),
    moodOdds: moodOdds(actor.mood),
  };
}

function rollGather(
  state: SimState,
  actor: ActorState,
  action: ActionState,
  placeChance = 0,
  placePlenty = 0,
): Roll {
  const def = actionDef(action.actionId) as ActionDef;
  const entity = stockEntityFor(state, actor, action.actionId, action.targetId);
  const stock = entity?.stocks[action.actionId];
  const thinned = stock ? thinnedShare(stock, action.actionId, state.step) : 0;
  const inputs: ChanceInputs = {
    skillLevel: actorSkillLevel(actor, def.skill),
    thinned,
    warmth: actor.needs.warmth,
    ...skyInputs(state, actor, action.actionId),
  };
  const chance = successChance(def, { ...inputs, placeBonus: placeChance });
  const u = nextFloat(state);
  const ok = u < chance;
  if (ok && entity && stock) takeStock(stock, action.actionId, state.step);
  return {
    ok,
    bonus: ok && u < chance * CRIT ? 1 : 0,
    plenty: plentyFactor({ ...inputs, placeBonus: placePlenty }, action.actionId),
  };
}

function rollPlain(state: SimState, actor: ActorState, action: ActionState): boolean {
  const def = actionDef(action.actionId) as ActionDef;
  const chance = successChance(def, {
    skillLevel: actorSkillLevel(actor, def.skill),
    warmth: actor.needs.warmth,
    ...skyInputs(state, actor, action.actionId),
  });
  return nextFloat(state) < chance;
}

const chop: ActionEffect = (state, actor, action, events) => {
  const building = actorSkillLevel(actor, "building");
  const roll = rollGather(state, actor, action);
  if (!roll.ok) return fail(actor, action, events, "You find no usable wood.");
  const n = haul(2 + (building >= 4 ? 1 : 0), roll.plenty) + roll.bonus;
  addItem(state, actor, "wood", n, events);
  return true;
};

const forage: ActionEffect = (state, actor, action, events) => {
  const code = tileCodeAt(state, actor.x, actor.y);
  const target = findEntity(state, action.targetId ?? -1);
  const animal = target && isAnimal(target) ? target : null;
  // Crabs on the shore: easy small food, foraged not hunted (old).
  if (animal?.species === "crab") {
    const roll = rollGather(state, actor, action, 0.15, 0.15);
    if (!roll.ok) {
      fleeFrom(animal, actor.x, actor.y);
      return fail(actor, action, events, "The crabs scuttle out of reach.");
    }
    addItem(state, actor, "crab", haul(1, roll.plenty) + roll.bonus, events);
    afterTake(state, animal, actor, "forage");
    return true;
  }
  const forest = code === "F" || target?.kind === "tree" || animal?.species === "bird";
  const roll = rollGather(state, actor, action, forest ? 0.15 : 0, forest ? 0.1 : 0);
  if (!roll.ok) return fail(actor, action, events, "You find nothing edible.");
  const foraging = actorSkillLevel(actor, "foraging");
  const berries =
    haul(1 + Math.floor(nextFloat(state) * 3) + (foraging >= 4 ? 1 : 0), roll.plenty) + roll.bonus;
  addItem(state, actor, "berries", berries, events);
  if (nextFloat(state) < (code === "M" ? 0.4 : forest ? 0.2 : 0)) {
    addItem(state, actor, "herbs", 1, events);
  }
  const leaves = forest ? 2 : code === "M" ? 0 : 1;
  if (leaves) addItem(state, actor, "leaves", leaves, events);
  if (forest && !countOf(actor, "flask") && !countOf(actor, "bamboo") && nextFloat(state) < 0.45) {
    addItem(state, actor, "bamboo", 1, events);
  }
  // A nest overhead: eggs by season, a feather or two (old forage).
  if (animal?.species === "bird") {
    const eggsChance = SEASONS[seasonAtStep(state.step)].eggs;
    if (nextFloat(state) < eggsChance) {
      addItem(state, actor, "eggs", 1 + (nextFloat(state) < 0.25 ? 1 : 0), events);
    }
    if (nextFloat(state) < 0.4) addItem(state, actor, "feathers", 1, events);
    fleeFrom(animal, actor.x, actor.y);
  }
  return true;
};

const gather: ActionEffect = (state, actor, action, events) => {
  const roll = rollGather(state, actor, action);
  if (!roll.ok) return fail(actor, action, events, "You find no stones worth carrying.");
  const n = haul(2 + Math.floor(nextFloat(state) * 2), roll.plenty) + roll.bonus;
  addItem(state, actor, "stones", n, events);
  return true;
};

const dig: ActionEffect = (state, actor, action, events) => {
  const roll = rollGather(state, actor, action);
  if (!roll.ok) return fail(actor, action, events, "You find no clay worth carrying.");
  addItem(state, actor, "clay", haul(1, roll.plenty) + roll.bonus, events);
  return true;
};

const fish: ActionEffect = (state, actor, action, events) => {
  const target = findEntity(state, action.targetId ?? -1);
  const shoal = target && isAnimal(target) && target.species === "fish" ? target : null;
  // A shoal beside you: +0.2 chance, +0.25 plenty (old conditions).
  const roll = rollGather(state, actor, action, shoal ? 0.2 : 0, shoal ? 0.25 : 0);
  if (!roll.ok) return fail(actor, action, events, "Nothing bites.");
  addItem(state, actor, "fish", haul(1, roll.plenty) + roll.bonus, events);
  if (shoal) afterTake(state, shoal, actor, "fish");
  return true;
};

// Hunt (S3-T2): a targeted animal at its species odds/yield (old
// ANIMALS hunt/meat/hide/shell/feathers), or forest small game at
// the old base odds. Boar charges and snake bites wound in the old
// game; injury state ports with conditions, so here a failed boar
// hunt only bolts the boar and a snake bite can sicken (venom).
const hunt: ActionEffect = (state, actor, action, events) => {
  const target = findEntity(state, action.targetId ?? -1);
  const prey = target && isAnimal(target) ? target : null;
  const def = prey ? animalDef(prey.species) : undefined;
  if (prey && prey.animalMode === "gone") {
    return fail(actor, action, events, "The game has moved off from here.");
  }
  const roll = rollGather(state, actor, action, def?.hunt ?? 0, prey ? 0.15 : 0);
  if (!roll.ok) {
    if (prey) fleeFrom(prey, actor.x, actor.y);
    if (prey?.species === "snake" && def?.bite && nextFloat(state) < def.bite.lose) {
      if (nextFloat(state) < 0.5 && actor.illness < 3) actor.illness += 1;
      return fail(actor, action, events, "The snake strikes before you can finish it.");
    }
    if (prey?.species === "boar") {
      return fail(actor, action, events, "The boar crashes off through the trees.");
    }
    return fail(actor, action, events, "The game escapes.");
  }
  addItem(state, actor, "meat", haul(def?.meat ?? 1, roll.plenty) + roll.bonus, events);
  if (def?.hide) addItem(state, actor, "hides", 1, events);
  if (def?.shell) addItem(state, actor, "shell", 1, events);
  if (def?.feathers) addItem(state, actor, "feathers", def.feathers, events);
  if (prey?.species === "snake" && def?.bite && nextFloat(state) < def.bite.win) {
    if (nextFloat(state) < 0.5 && actor.illness < 3) actor.illness += 1;
  }
  if (prey) afterTake(state, prey, actor, "hunt");
  return true;
};

const fire: ActionEffect = (state, actor, action, events) => {
  if (nearLitFire(state, actor.x, actor.y)) {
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
        Math.hypot(e.x - actor.x, e.y - actor.y) <= 1.6,
    );
  }
  if (!campfire) {
    campfire = makeEntity(allocateId(state), "campfire", actor.x, actor.y);
    state.entities.push(campfire);
  }
  campfire.lit = true;
  campfire.fuelSteps = FIRE_BURN_STEPS;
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
  if (!canStokeFuel(campfire.fuelSteps)) return fail(actor, action, events, "The fire is already burning well.");
  removeItem(actor, "wood", WOOD.stoke, events);
  campfire.fuelSteps = stokedFuelSteps(campfire.fuelSteps);
  return true;
};

const make: ActionEffect = (state, actor, action, events) => {
  const def = action.item ? itemDef(action.item) : undefined;
  if (!action.item || !def?.make) return fail(actor, action, events, "You do not know what to make.");
  for (const [m, n] of Object.entries(def.make)) {
    if (countOf(actor, m) < n) {
      return fail(actor, action, events, `You need ${n} ${m} for ${def.name.toLowerCase()}.`);
    }
  }
  for (const [m, n] of Object.entries(def.make)) removeItem(actor, m, n, events);
  const tool = GEAR_TOOLS[action.item];
  if (tool) {
    actor.tools[action.item] = tool.uses; // held gear, not pack stock
    events.push({ type: "note", actor: actor.id, text: `You make a ${tool.name}.` });
    return true;
  }
  addItem(state, actor, action.item, def.yields ?? 1, events);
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

const pickup: ActionEffect = (state, actor, action, events) => {
  const target = action.targetId !== null ? findEntity(state, action.targetId) : undefined;
  if (!target?.item || target.count < 1) return fail(actor, action, events, "There is nothing to pick up.");
  const taken = addItem(state, actor, target.item, target.count, events);
  target.count -= taken;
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
  // shelter: buildings beyond the campfire are out of Slice 2 scope;
  // the timed action stands, its effect lands with buildings.
};

