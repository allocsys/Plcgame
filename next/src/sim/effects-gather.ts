// Gathering effects (chop/forage/gather/dig/fish/hunt), split
// from effects.ts; tool bonuses and wear are S6-T1.

import { animalDef, boarChargeOdds } from "../rules/animals.ts";
import { MELEE_HUNT_FIGHT_XP, haul } from "../rules/actions.ts";
import { HUNT_REACH } from "../rules/entities.ts";
import { MINE_ORE_CHANCE } from "../rules/sites.ts";
import { IRON_PICK_ORE, axeBonus, bladeOf, hasTool, knifeBonus, inHand } from "../rules/tools.ts";
import { SEASONS, seasonAtStep } from "../rules/weather.ts";
import { afterTake, fleeFrom, isAnimal } from "./animals.ts";
import { actorSkillLevel, distanceTo, tileCodeAt } from "./context.ts";
import { bowRangeOf, bowReady } from "./ranged.ts";
import { rollGather, wearTools } from "./effects-roll.ts";
import type { ActionEffect } from "./effects-shared.ts";
import { fail } from "./effects-shared.ts";
import { addItem, countOf, removeItem } from "./inventory.ts";
import { nextFloat } from "./rng.ts";
import { trainSkill } from "./skill-xp.ts";
import { findEntity } from "./state.ts";

export const chop: ActionEffect = (state, actor, action, events) => {
  const building = actorSkillLevel(actor, "building");
  const saw = hasTool(inHand(actor), "saw");
  const roll = rollGather(state, actor, action);
  const axe = axeBonus(inHand(actor));
  wearTools(actor, [bladeOf(inHand(actor), "ironaxe", "axe"), "saw"], events);
  if (!roll.ok) return fail(actor, action, events, "You find no usable wood.");
  const n = haul(2 + (building >= 4 ? 1 : 0), roll.plenty) + roll.bonus +
    axe + (saw ? 1 : 0);
  addItem(state, actor, "wood", n, events);
  if (saw) addItem(state, actor, "planks", 2, events);
  return true;
};

export const forage: ActionEffect = (state, actor, action, events) => {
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

export const gather: ActionEffect = (state, actor, action, events) => {
  const roll = rollGather(state, actor, action);
  if (!roll.ok) return fail(actor, action, events, "You find no stones worth carrying.");
  const n = haul(2 + Math.floor(nextFloat(state) * 2), roll.plenty) + roll.bonus;
  addItem(state, actor, "stones", n, events);
  const site = action.targetId !== null ? findEntity(state, action.targetId) : undefined;
  const atMine = site?.kind === "site" && site.species === "mine";
  const pick = atMine && hasTool(inHand(actor), "ironpick");
  if (pick) {
    addItem(state, actor, "stones", 1, events);
    wearTools(actor, ["ironpick"], events);
  }
  if (atMine && nextFloat(state) < MINE_ORE_CHANCE + (pick ? IRON_PICK_ORE : 0)) {
    addItem(state, actor, "ore", 1, events);
  }
  return true;
};

export const dig: ActionEffect = (state, actor, action, events) => {
  const shovel = hasTool(inHand(actor), "shovel");
  const roll = rollGather(state, actor, action);
  wearTools(actor, ["shovel"], events);
  if (!roll.ok) return fail(actor, action, events, "You find no clay worth carrying.");
  addItem(state, actor, "clay", haul(shovel ? 2 : 1, roll.plenty) + roll.bonus, events);
  return true;
};

export const fish: ActionEffect = (state, actor, action, events) => {
  const target = findEntity(state, action.targetId ?? -1);
  const shoal = target && isAnimal(target) && target.species === "fish" ? target : null;
  // A shoal beside you: +0.2 chance, +0.25 plenty (old conditions).
  const roll = rollGather(state, actor, action, shoal ? 0.2 : 0, shoal ? 0.25 : 0);
  wearTools(actor, ["spear", hasTool(inHand(actor), "rod") ? "rod" : "line"], events);
  if (!roll.ok) return fail(actor, action, events, "Nothing bites.");
  addItem(state, actor, "fish", haul(1, roll.plenty) + roll.bonus, events);
  if (shoal) afterTake(state, shoal, actor, "fish");
  return true;
};

// Hunt (S3-T2): a targeted animal at its species odds/yield (old
// ANIMALS hunt/meat/hide/shell/feathers), or forest small game at
// the old base odds. Boar charges and snake bites wound in the old
// game: a failed boar hunt at arm's length can gore the hero for one
// injury level (todo #5; a bow from range is safe), and a snake bite
// can sicken (venom).
export const hunt: ActionEffect = (state, actor, action, events) => {
  const target = findEntity(state, action.targetId ?? -1);
  const prey = target && isAnimal(target) ? target : null;
  const def = prey ? animalDef(prey.species) : undefined;
  if (prey && prey.animalMode === "gone") {
    return fail(actor, action, events, "The game has moved off from here.");
  }
  const knife = knifeBonus(inHand(actor));
  const bowShot = bowReady(actor);
  // No remote kills (todo #3): prey that has slipped past arm's length, or
  // bow range with a bow, is lost and bolts.
  if (prey && distanceTo(actor, prey) > (bowShot ? bowRangeOf(actor) : HUNT_REACH)) {
    fleeFrom(prey, actor.x, actor.y);
    return fail(actor, action, events, "The game slips out of reach before you can strike.");
  }
  const roll = rollGather(state, actor, action, def?.hunt ?? 0, prey ? 0.15 : 0);
  if (bowShot) removeItem(actor, "arrows", 1, events, false);
  wearTools(actor, [bowShot ? "bow" : "spear", bladeOf(inHand(actor), "ironknife", "knife")], events);
  if (!roll.ok) {
    if (prey) fleeFrom(prey, actor.x, actor.y);
    if (!bowShot && prey?.species === "snake" && def?.bite && nextFloat(state) < def.bite.lose) {
      if (nextFloat(state) < 0.5 && actor.illness < 3) actor.illness += 1;
      trainSkill(state, actor, "fighting", MELEE_HUNT_FIGHT_XP, events);
      return fail(actor, action, events, "The snake strikes before you can finish it.");
    }
    if (prey?.species === "boar") {
      const gored = !bowShot && nextFloat(state) < boarChargeOdds({
        spear: hasTool(inHand(actor), "spear"),
        fightingLevel: actorSkillLevel(actor, "fighting"),
      });
      if (gored) {
        if (actor.injury < 3) actor.injury += 1; // injury, never direct HP
        trainSkill(state, actor, "fighting", MELEE_HUNT_FIGHT_XP, events);
        return fail(actor, action, events, "The boar wheels and charges, goring you before it crashes off.");
      }
      return fail(actor, action, events, "The boar crashes off through the trees.");
    }
    return fail(actor, action, events, "The game escapes.");
  }
  addItem(state, actor, "meat",
    haul(def?.meat ?? 1, roll.plenty) + roll.bonus + knife, events);
  if (def?.hide) addItem(state, actor, "hides", 1 + knife, events);
  if (def?.shell) addItem(state, actor, "shell", 1, events);
  if (def?.feathers) addItem(state, actor, "feathers", def.feathers, events);
  if (!bowShot && prey?.species === "snake" && def?.bite && nextFloat(state) < def.bite.win) {
    if (nextFloat(state) < 0.5 && actor.illness < 3) actor.illness += 1;
  }
  if (!bowShot && (prey?.species === "boar" || prey?.species === "snake")) {
    trainSkill(state, actor, "fighting", MELEE_HUNT_FIGHT_XP, events);
  }
  if (prey) afterTake(state, prey, actor, "hunt");
  return true;
};

