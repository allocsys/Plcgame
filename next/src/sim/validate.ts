// Why an action cannot start, or null when it can. Checked before
// the current action is interrupted, so a rejected order never costs
// progress (plan.md 6.3). The checks are the old acts' refusals
// (engine/run/acts-*.js) as plain reasons: wrong ground, spent stock,
// missing materials, no fire, no water, nothing to eat.

import { actionDef } from "../rules/actions.ts";
import { animalDef } from "../rules/animals.ts";
import { SPENT_MSG, reachFor, stockSpent } from "../rules/entities.ts";
import { WOOD, canStokeFuel } from "../rules/fire.ts";
import {
  canBoil,
  costMissing,
  isFood,
  itemDef,
  recipeDef,
  recipeMissing,
  waterCap,
} from "../rules/items.ts";
import {
  distanceTo,
  nearLitFire,
  nearTileCode,
  stockEntityFor,
  tileCodeAt,
  waterSourceAt,
} from "./context.ts";
import { bestFood, countOf, foodName, rawCount, packRoom } from "./inventory.ts";
import { packSlots, slotsUsed } from "../rules/slots.ts";
import { garmentDef, trapDef } from "../rules/gear.ts";
import { isStoneSite, isWaterSite } from "../rules/sites.ts";
import { garmentMake, hasTool, toolDef } from "../rules/tools.ts";
import { kilnNear, millNear, SMITH_REFUSAL, SMITH_WORK, benchReady, smithReady } from "./camp.ts";
import { huntRangeOf } from "./ranged.ts";
import { validateBuildAction } from "./validate-build.ts";
import { validateEscapeAction } from "./validate-escape.ts";
import { validateStoresAction } from "./validate-stores.ts";
import { DOG_FOOD } from "../rules/predators.ts";
import { dogEntity, trapSetProblem } from "./effects-gear.ts";
import type { ActorState, EntityId, SimState } from "./state.ts";
import { findEntity } from "./state.ts";

// Which entity kinds each targeted action accepts.
const TARGET_KINDS: Readonly<Record<string, readonly string[]>> = {
  chop: ["tree"],
  forage: ["bush", "tree", "swamp", "animal"],
  hunt: ["tree", "animal"],
  gather: ["rocks", "site"],
  dig: ["swamp", "water"],
  fish: ["water", "animal"],
  drink: ["water", "swamp", "site"],
  fill: ["water", "swamp", "site"],
  stoke: ["campfire", "firepit"],
  cook: ["campfire", "firepit"],
  boil: ["campfire", "firepit"],
  fire: ["campfire", "firepit"],
  hut: ["shelter"], expand: ["shelter"], insulate: ["shelter"],
  hearth: ["firepit"], stash: ["storage"], retrieve: ["storage"],
  plant: ["garden"], harvest: ["garden"], climb: ["lookout"],
  search: ["site"], inspect: ["bench", "rack"],
  pickup: ["item"],
  dry: ["rack"], collect: ["rack"],
  launch: ["raft"], enlarge: ["raft"], raft: ["raft"],
  checktrap: ["trap"],
  feeddog: ["dog"],
  dogstay: ["dog"],
  dogfollow: ["dog"],
};

function missingText(missing: { item: string; n: number }[]): string {
  return missing.map((m) => `${m.n} more ${m.item}`).join(" and ");
}

export function validateAction(
  state: SimState,
  actor: ActorState,
  actionId: string,
  targetId: EntityId | undefined,
  item: string | null = null,
): string | null {
  if (!actionDef(actionId)) return `unknown action ${actionId}`;
  if (actor.dead) return "actor is dead";
  const target = targetId !== undefined ? findEntity(state, targetId) : undefined;
  if (targetId !== undefined) {
    if (!target) return `unknown target entity ${targetId}`;
    const kinds = TARGET_KINDS[actionId];
    if (!kinds) return `${actionId} takes no target`;
    if (!kinds.includes(target.kind)) return `cannot ${actionId} a ${target.kind}`;
    if (target.kind === "animal") {
      if (target.animalMode === "gone") return "The game has moved off from here.";
      const def = animalDef(target.species);
      const allowed =
        actionId === "hunt" ? def?.hunt !== undefined
        : actionId === "fish" ? target.species === "fish"
        : target.species === "crab" || target.species === "bird";
      if (!allowed) return `cannot ${actionId} a ${target.species ?? "animal"}`;
    }
    if (target.kind === "site") {
      const allowed = actionId === "search" ? true
        : actionId === "gather" ? isStoneSite(target.species)
        : isWaterSite(target.species); // drink/fill
      if (!allowed) return `cannot ${actionId} at the ${target.species ?? "site"}`;
    }
    const ranged = actionId === "hunt" ? huntRangeOf(actor) : 0;
    if (distanceTo(actor, target) > reachFor(target.kind, target.species, ranged)) return "target is out of reach";
  }
  // Spent ground refuses before anything else (old perform()).
  const stockEntity = stockEntityFor(state, actor, actionId, targetId ?? null);
  const stock = stockEntity?.stocks[actionId];
  if (stock && stockSpent(stock, actionId, state.step)) {
    return SPENT_MSG[actionId] ?? "nothing left here";
  }

  const code = tileCodeAt(state, actor.x, actor.y);
  const fire = target?.kind === "campfire" && target.lit
    ? target
    : nearLitFire(state, actor.x, actor.y);
  switch (actionId) {
    case "chop":
      return target || code === "F" ? null : "You need a forest to gather wood.";
    case "forage":
      return target || code === "G" || code === "F" || code === "M" || code === "H"
        ? null
        : "Nothing to forage here.";
    case "hunt":
      // A targeted animal, or small game in forest (old hunt).
      return target || code === "F" ? null : "There is nothing to hunt here.";
    case "gather": {
      const cave = state.entities.some((e) =>
        e.kind === "site" && isStoneSite(e.species) &&
        Math.floor(e.x) === Math.floor(actor.x) &&
        Math.floor(e.y) === Math.floor(actor.y));
      return target || code === "R" || code === "H" || cave
        ? null
        : "There are no loose stones here. Try the rocks, the hills or the cave.";
    }
    case "dig":
      return target || code === "M" || (code === "S" && nearTileCode(state, actor.x, actor.y, "W"))
        ? null
        : "There is no clay to dig here. Try a swamp, or wet sand beside water.";
    case "fish":
      return target || nearTileCode(state, actor.x, actor.y, "W")
        ? null
        : "There is no water next to you.";
    case "drink": {
      if (waterSourceAt(state, actor, targetId ?? null)) return null;
      if (actor.water.clean > 0 || actor.water.dirty > 0) return null;
      return "There is no water next to you.";
    }
    case "fill": {
      const cap = waterCap(actor.inv);
      if (!cap) return "You need a flask, a pot or a turtle shell to carry water in. Make one first.";
      if (!waterSourceAt(state, actor, targetId ?? null)) return "There is no water here to fill from.";
      if (actor.water.clean + actor.water.dirty >= cap) return "Your containers are already full.";
      return null;
    }
    case "boil": {
      if (actor.water.dirty > 0 && fire) {
        return canBoil(actor.inv) ? null : "You need a pot or a bamboo flask to boil carried water.";
      }
      if (waterSourceAt(state, actor, targetId ?? null)) {
        return fire ? null : "You need a fire next to you to boil water.";
      }
      if (actor.water.clean > 0) return null; // already boiled
      if (actor.water.dirty > 0) return "You need a fire next to you to boil water.";
      return "There is no water next to you.";
    }
    case "eat": {
      const food = item ?? bestFood(actor);
      if (!food) return "You have nothing to eat.";
      if (!isFood(food)) return `You cannot eat ${food}.`;
      if (countOf(actor, food) < 1) return `You have no ${foodName(food)}.`;
      return null;
    }
    case "cook": {
      if (item) {
        const recipe = recipeDef(item);
        if (!recipe) return `unknown recipe ${item}`;
        if (recipe.fire && !fire) return `You need a fire next to you to cook ${recipe.name}.`;
        const missing = recipeMissing(actor.inv, item);
        if (missing.length) return `You need ${missingText(missing)} for ${recipe.name}.`;
        if (recipe.vessel && !canBoil(actor.inv)) {
          return `You need a pot or a bamboo flask to boil ${recipe.name} in.`;
        }
        if (
          recipe.water &&
          actor.water.clean + actor.water.dirty < recipe.water &&
          !waterSourceAt(state, actor, null)
        ) {
          return `You need water for ${recipe.name}: carry some, or cook beside a source.`;
        }
        return null;
      }
      if (!fire) return "You need a fire next to you.";
      if (!rawCount(actor)) return "You have nothing raw to cook.";
      return null;
    }
    case "fire": {
      if (code === "W") return "You cannot light a fire on water.";
      if (target?.lit) return "A fire is already burning here.";
      if (!target && fire) return "A fire is already burning here.";
      if (countOf(actor, "wood") < WOOD.fire) return `You need ${WOOD.fire} wood.`;
      return null;
    }
    case "stoke": {
      if (!fire) return "There is no fire next to you.";
      if (countOf(actor, "wood") < WOOD.stoke) return `You need ${WOOD.stoke} wood.`;
      if (!canStokeFuel(fire.fuelSteps)) return "The fire is already burning well.";
      return null;
    }
    case "make": {
      // Tools, garments and worked goods (S6-T1): bench work needs
      // a workbench to stand at, medicine a mortar in hand, a
      // sewing kit halves garment cloth.
      const smith = !!item && SMITH_WORK.has(item);
      const tool = item ? toolDef(item) : undefined;
      if (item && tool) {
        if (hasTool(actor.tools, item)) return `You already have a ${tool.name}.`;
        if (smith && !smithReady(state, actor)) return SMITH_REFUSAL;
        if (!smith && tool.bench && !benchReady(state, actor)) {
          return `A ${tool.name} needs a workbench: stand at one to make it.`;
        }
        const missing = costMissing(actor.inv, tool.make);
        if (missing.length) return `You need ${missingText(missing)} for a ${tool.name}.`;
        return null;
      }
      const garment = item ? garmentDef(item) : undefined;
      if (item && garment?.make) {
        if (item === "backpack" && !state.newPlay) return "You do not know how to make that.";
        if (actor.worn[garment.slot] === item || countOf(actor, item) > 0) {
          return `You already have a ${garment.name}.`;
        }
        const recipe = garmentMake(actor.tools, item) ?? garment.make;
        const missing = costMissing(actor.inv, recipe);
        if (missing.length) return `You need ${missingText(missing)} for a ${garment.name}.`;
        return null;
      }
      const def = item ? itemDef(item) : undefined;
      if (!item || !def?.make) return `You do not know how to make ${item ?? "that"}.`;
      if (smith && !smithReady(state, actor)) return SMITH_REFUSAL;
      if (!smith && def.bench && !benchReady(state, actor)) {
        return `${def.name} needs a workbench: stand at one to make it.`;
      }
      if (!smith && def.kiln && !kilnNear(state, actor)) {
        return `${def.name} is fired in a kiln: stand at one to make it.`;
      }
      if (def.mill && !millNear(state, actor)) {
        return `${def.name} is ground at a mill: stand at one to make it.`;
      }
      if (def.mortar && !hasTool(actor.tools, "mortar")) {
        return `You need a mortar to grind ${def.name.toLowerCase()}.`;
      }
      if (def.holds && countOf(actor, item) > 0) return `You already have a ${def.name.toLowerCase()}.`;
      const missing = costMissing(actor.inv, def.make);
      if (missing.length) return `You need ${missingText(missing)} for ${def.name.toLowerCase()}.`;
      return null;
    }
    case "light": {
      if (actor.torchUntilStep > state.step) return "Your torch is already burning.";
      if (countOf(actor, "torch") < 1) return "You have no torch to light. Make one from wood and leaves.";
      return null;
    }
    case "settrap": {
      const kind = item ?? (countOf(actor, "snare") > 0 ? "snare" : "fishtrap");
      if (!trapDef(kind)) return `You do not know how to set a ${kind}.`;
      if (countOf(actor, kind) < 1) return `You have no ${trapDef(kind)?.name} to set. Make one first.`;
      return trapSetProblem(state, actor.x, actor.y, kind);
    }
    case "checktrap":
      return target?.kind === "trap" ? null : "There is no trap here to check.";
    case "wear": {
      const def = item ? garmentDef(item) : undefined;
      if (!item || !def) return "That is not clothing.";
      if (actor.worn[def.slot] === item) return `You already wear the ${def.name}.`;
      if (state.newPlay && actor === state.actors[0] && actor.worn[def.slot] === "backpack") {
        const after = { ...actor.inv, backpack: 1, [item]: countOf(actor, item) - 1 };
        if (slotsUsed(after) > packSlots(item)) return "Too much in your bag to take the backpack off.";
      }
      return countOf(actor, item) > 0 ? null : `You have no ${def.name}.`;
    }
    case "feeddog": {
      if (!dogEntity(state) || !state.dog.seen || state.dog.state === "gone" || state.dog.state === "dead") {
        return "There is no dog here to feed.";
      }
      const food = item && DOG_FOOD[item] ? item
        : Object.keys(DOG_FOOD).find((k) => countOf(actor, k) > 0);
      return food && countOf(actor, food) > 0 ? null : "You have nothing the dog will eat.";
    }
    case "dogstay":
    case "dogfollow":
      return state.dog.state === "tamed" ? null : "The dog is not yours to order yet. Feed him first.";
    case "treat": {
      if (actor.illness <= 0 && actor.injury <= 0) return "You need no treatment.";
      const remedy = item ?? (countOf(actor, "medicine") > 0 ? "medicine" : "herbs");
      if (remedy !== "medicine" && remedy !== "herbs") return `You cannot treat with ${remedy}.`;
      if (countOf(actor, remedy) < 1) return "You have no herbs or medicine.";
      return null;
    }
    case "pickup": {
      if (!target?.item || target.count < 1) return "There is nothing to pick up.";
      return packRoom(state, actor, target.item) > 0 ? null : "Your bag is full.";
    }
    default: {
      const build = validateBuildAction(state, actor, actionId, targetId, item);
      if (build !== undefined) return build;
      const stores = validateStoresAction(state, actor, actionId, targetId, item);
      if (stores !== undefined) return stores;
      const escape = validateEscapeAction(state, actor, actionId, targetId, item);
      return escape === undefined ? null : escape;
    }
  }
}

// What a craft command starts: a food recipe cooks, a worked good is
// made, and "campfire" lights a fire (the old craft panel's first
// entry). Null when the recipe is unknown.
const CRAFT_ACTIONS: Readonly<Record<string, string>> = {
  shelter: "shelter", rack: "rack", hut: "hut", expand: "expand",
  insulate: "insulate", storage: "storage", stash: "stash",
  retrieve: "retrieve", firepit: "firepit", hearth: "hearth",
  lookout: "lookout", climb: "climb", garden: "garden",
  plant: "plant", harvest: "harvest", bench: "bench", chest: "chest", cookpot: "cookpot", wall: "wall", gate: "gate", well: "well", forge: "forge", kiln: "kiln", wellhouse: "wellhouse", mill: "mill",
  bed: "bed", dry: "dry", collect: "collect", salt: "salt",
  cure: "cure", raft: "raft",
  enlarge: "enlarge", launch: "launch",
};
export function craftAction(recipe: string): { action: string; item: string | null } | null {
  if (recipe === "campfire") return { action: "fire", item: null };
  if (CRAFT_ACTIONS[recipe]) return { action: CRAFT_ACTIONS[recipe] as string, item: null };
  if (recipe.startsWith("search:")) return { action: "search", item: recipe.slice(7) };
  if (recipe.startsWith("repair:")) return { action: "repair", item: recipe.slice(7) };
  if (recipeDef(recipe)) return { action: "cook", item: recipe };
  if (toolDef(recipe) || garmentDef(recipe)?.make || itemDef(recipe)?.make) {
    return { action: "make", item: recipe };
  }
  return null;
}

// The pseudo item for "drink what you carry" (the bag row and wheel).
export const WATER_ITEM = "water";

// What a use command starts for an item, or null when the item has
// no direct use.
export function useAction(item: string): { action: string; item: string } | null {
  if (isFood(item)) return { action: "eat", item };
  if (item === WATER_ITEM) return { action: "drink", item }; // a swig of what he carries
  if (item === "torch") return { action: "light", item };
  if (item === "herbs" || item === "medicine") return { action: "treat", item };
  if (garmentDef(item)) return { action: "wear", item };
  if (trapDef(item)) return { action: "settrap", item };
  return null;
}

