// Food and water effects: drink, boil, fill, eat and cook, ported
// from engine/run/acts-food.js. See effects.ts for the dispatch table
// and the deferred-systems note.

import { moodAte } from "./mood.ts";
import {
  RAW,
  canBoil,
  foodSickRisk,
  isFood,
  itemDef,
  recipeDef,
  recipeNeeds,
  sickRisk,
  waterCap,
} from "../rules/items.ts";
import { DRINK_GAIN, clampNeed } from "../rules/needs.ts";
import { actorSkillLevel, nearLitFire, waterSourceAt } from "./context.ts";
import type { ActionEffect } from "./effects-shared.ts";
import { fail, hpShare, maybeSicken } from "./effects-shared.ts";
import type { ActorState } from "./state.ts";
import {
  addItem,
  bestFood,
  countOf,
  oldestAgeSteps,
  rawCount,
  removeItem,
} from "./inventory.ts";

function drinkGain(actor: ActorState): void {
  actor.needs.thirst = clampNeed(actor.needs.thirst + DRINK_GAIN);
}

// One drink, in the old order: carried clean, then a source (boiled
// safe beside a fire), then carried dirty. A targeted source is drunk
// from directly: tapping the lake means the lake.
export const drink: ActionEffect = (state, actor, action, events) => {
  const src = waterSourceAt(state, actor, action.targetId);
  const targeted = action.targetId !== null && src !== null;
  if (!targeted && actor.water.clean > 0) {
    actor.water.clean -= 1;
    drinkGain(actor);
    return true;
  }
  if (src) {
    const boiled = nearLitFire(state, actor.x, actor.y) !== null;
    drinkGain(actor);
    maybeSicken(state, actor, boiled ? 0 : sickRisk(src.pollution, hpShare(actor)), "dirty water", events);
    return true;
  }
  if (actor.water.clean > 0) {
    actor.water.clean -= 1;
    drinkGain(actor);
    return true;
  }
  if (actor.water.dirty > 0) {
    const risk = actor.water.risk;
    actor.water.dirty -= 1;
    if (!actor.water.dirty) actor.water.risk = 0;
    drinkGain(actor);
    maybeSicken(state, actor, sickRisk(risk, hpShare(actor)), "dirty water", events);
    return true;
  }
  return fail(actor, action, events, "There is no water next to you.");
};

// Boil is never swapped for a raw drink: carried dirty first (all of
// it, drinking one unless already full), else the source at a fire,
// else the clean water already in hand.
export const boil: ActionEffect = (state, actor, action, events) => {
  const fire = nearLitFire(state, actor.x, actor.y);
  if (actor.water.dirty > 0 && fire) {
    if (!canBoil(actor.inv)) {
      return fail(actor, action, events, "You need a pot or a bamboo flask to boil carried water.");
    }
    const n = actor.water.dirty;
    actor.water.dirty = 0;
    actor.water.risk = 0;
    if (actor.needs.thirst < 95) {
      actor.water.clean += n - 1;
      drinkGain(actor);
    } else {
      actor.water.clean += n;
    }
    return true;
  }
  const src = waterSourceAt(state, actor, action.targetId);
  if (src) {
    if (!fire) return fail(actor, action, events, "You need a fire next to you to boil water.");
    drinkGain(actor);
    return true;
  }
  if (actor.water.clean > 0) {
    actor.water.clean -= 1;
    drinkGain(actor);
    return true;
  }
  return fail(actor, action, events, "You need a fire next to you to boil water.");
};

export const fill: ActionEffect = (state, actor, action, events) => {
  const cap = waterCap(actor.inv);
  if (!cap) return fail(actor, action, events, "You need a flask, a pot or a turtle shell to carry water in.");
  const src = waterSourceAt(state, actor, action.targetId);
  if (!src) return fail(actor, action, events, "There is no water here to fill from.");
  const add = cap - actor.water.clean - actor.water.dirty;
  if (add <= 0) return fail(actor, action, events, "Your containers are already full.");
  if (src.kind === "rain" || src.kind === "spring") actor.water.clean += add;
  else {
    actor.water.dirty += add;
    actor.water.risk = Math.max(actor.water.risk, src.pollution);
  }
  return true;
};

export const eat: ActionEffect = (state, actor, action, events) => {
  const food = action.item && isFood(action.item) ? action.item : bestFood(actor);
  if (!food || countOf(actor, food) < 1) {
    return fail(actor, action, events, "You have nothing to eat.");
  }
  const def = itemDef(food)?.eat;
  if (!def) return fail(actor, action, events, "You have nothing to eat.");
  const age = oldestAgeSteps(state, actor, food);
  const risk = foodSickRisk(food, age, actorSkillLevel(actor, "cooking"), hpShare(actor));
  removeItem(actor, food, 1, events);
  actor.needs.hunger = clampNeed(actor.needs.hunger + def.gain);
  if (def.thirst) actor.needs.thirst = clampNeed(actor.needs.thirst + def.thirst);
  if (def.warmth) actor.needs.warmth = clampNeed(actor.needs.warmth + def.warmth);
  const spoiled = age > 0 && risk > 0 && !def.cooksTo;
  maybeSicken(state, actor, risk, spoiled ? "spoiled food" : "raw food", events);
  moodAte(state, actor, food, def.wellFed, events);
  return true;
};

export const cook: ActionEffect = (state, actor, action, events) => {
  const fire = nearLitFire(state, actor.x, actor.y);
  if (action.item) {
    const recipe = recipeDef(action.item);
    if (!recipe) return fail(actor, action, events, `unknown recipe ${action.item}`);
    if (recipe.fire && !fire) {
      return fail(actor, action, events, `You need a fire next to you to cook ${recipe.name}.`);
    }
    const needs = recipeNeeds(actor.inv, action.item) ?? {};
    for (const [m, n] of Object.entries(needs)) {
      if (countOf(actor, m) < n) return fail(actor, action, events, `You need ${n} ${m} for ${recipe.name}.`);
    }
    if (recipe.vessel && !canBoil(actor.inv)) {
      return fail(actor, action, events, `You need a pot or a bamboo flask to boil ${recipe.name} in.`);
    }
    if (recipe.water && actor.water.clean + actor.water.dirty < recipe.water &&
        !waterSourceAt(state, actor, null)) {
      return fail(actor, action, events, `You need water for ${recipe.name}.`);
    }
    for (const [m, n] of Object.entries(needs)) removeItem(actor, m, n, events);
    if (recipe.water) {
      // Carried dirty water boils safe in the recipe, spent first.
      if (actor.water.dirty > 0) {
        actor.water.dirty -= 1;
        if (!actor.water.dirty) actor.water.risk = 0;
      } else if (actor.water.clean > 0) actor.water.clean -= 1;
    }
    addItem(state, actor, action.item, 1, events);
    return true;
  }
  if (!fire) return fail(actor, action, events, "You need a fire next to you.");
  if (!rawCount(actor)) return fail(actor, action, events, "You have nothing raw to cook.");
  for (const k of RAW) {
    const n = countOf(actor, k);
    if (n > 0) {
      removeItem(actor, k, n, events);
      addItem(state, actor, itemDef(k)?.eat?.cooksTo ?? "cooked", n, events);
    }
  }
  return true;
};

