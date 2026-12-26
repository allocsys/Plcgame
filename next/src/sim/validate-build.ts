// Why a building/site/repair action cannot start (S6-T1), split
// from validate.ts. Reasons are the old acts' refusals as plain
// text; effects re-check on completion.

import {
  PLANT_BERRIES, STORE_CAP, TENT_EXPAND, TENT_INSULATE,
  buildMissing, buildingDef, canPayBuild, NEW_PLAY_BUILDS, WELL_SPACING,
} from "../rules/buildings.ts";
import { FIRE_LEVELS } from "../rules/fire.ts";
import { FOOD } from "../rules/items.ts";
import { siteDef } from "../rules/sites.ts";
import { repairCost, toolDef, toolUses } from "../rules/tools.ts";
import {
  benchNear, benchReady, buildingNear, buildingOnTile, buildingsOf, coverFor,
  storedCount,
} from "./camp.ts";
import { tileCodeAt } from "./context.ts";
import { garmentState, repairTarget } from "./effects-craft.ts";
import { nearWell, wellCount, wellWithin } from "./cool-store.ts";
import { cropWord, sowsGrain } from "./grain.ts";
import { countOf } from "./inventory.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { findEntity } from "./state.ts";

function missingText(missing: { item: string; n: number }[]): string {
  return missing.map((m) => `${m.n} more ${m.item}`).join(" and ");
}
function targetOf(
  state: SimState, targetId: number | undefined, kind: string,
): EntityState | null {
  const target = targetId !== undefined ? findEntity(state, targetId) : undefined;
  return target?.kind === kind ? target : null;
}

export const PLAIN_BUILDS = ["shelter", "rack", "storage", "firepit", "lookout", "garden", "bench", "kiln", "wellhouse", "mill", "chest", "cookpot", "wall", "gate", "well", "forge"];

export function validateBuildAction(
  state: SimState,
  actor: ActorState,
  actionId: string,
  targetId: number | undefined,
  item: string | null,
): string | null | undefined {
  if (PLAIN_BUILDS.includes(actionId)) {
    if (NEW_PLAY_BUILDS.includes(actionId) && !state.newPlay) return "You do not know how to build that.";
    const def = buildingDef(actionId) as NonNullable<ReturnType<typeof buildingDef>>;
    const i = Math.floor(actor.x);
    const j = Math.floor(actor.y);
    if (actionId === "shelter" && coverFor(state, actor).cave) {
      return "The cave already shelters you here.";
    }
    if (buildingOnTile(state, actionId, i, j)) {
      return `You already have a ${def.name} here.`;
    }
    if (buildingsOf(state, actionId).length >= def.max) {
      return `You cannot keep up more than ${def.max} ${def.name}s.`;
    }
    const code = tileCodeAt(state, actor.x, actor.y);
    if (def.ground && (!code || !def.ground.includes(code))) {
      return code === "M" ? "The swamp is too wet to build on."
        : code === "W" ? "You cannot build on water."
        : `The ground here will not take a ${def.name}.`;
    }
    if (actionId === "wellhouse" && !nearWell(state, actor)) {
      return "A well-house goes beside the well: stand within a few steps of it.";
    }
    if (actionId === "well" && wellWithin(state, actor, WELL_SPACING)) {
      return "There is a well close by already.";
    }
    if (actionId === "well" && wellCount(state) >= def.max) return "The ground will not feed another well.";
    if (actionId === "forge" && !benchReady(state, actor)) return "A forge takes workbench know-how: stand by a workbench once.";
    const missing = buildMissing(actor.inv, def.make);
    if (missing.length) {
      return `You need ${missingText(missing)} for a ${def.name} (planks pay for wood, bricks for stones, rope for leaves).`;
    }
    return null;
  }
  switch (actionId) {
    case "hut": {
      const shelter = targetOf(state, targetId, "shelter") ??
        buildingNear(state, "shelter", actor.x, actor.y, 1.2);
      if (!shelter) return "A hut upgrades a shelter: build a shelter here first.";
      if (shelter.hut) return "You already have a hut here.";
      const def = buildingDef("hut") as NonNullable<ReturnType<typeof buildingDef>>;
      if (buildingsOf(state, "shelter").filter((e) => e.hut).length >= def.max) {
        return `You cannot keep up more than ${def.max} huts.`;
      }
      const missing = buildMissing(actor.inv, def.make);
      return missing.length ? `You need ${missingText(missing)} for a hut.` : null;
    }
    case "expand": {
      const shelter = targetOf(state, targetId, "shelter") ??
        buildingNear(state, "shelter", actor.x, actor.y, 1.2);
      if (!shelter) return "There is no shelter here to expand. Build one first, then add a wing.";
      if (shelter.cap >= 3) {
        return `The ${shelter.hut ? "hut" : "shelter"} already sleeps three — the whole party.`;
      }
      const cost = TENT_EXPAND[shelter.cap + 1] as Record<string, number>;
      return canPayBuild(actor.inv, cost) ? null
        : `A wing for sleeper ${shelter.cap + 1} wants ${missingText(buildMissing(actor.inv, cost))}.`;
    }
    case "insulate": {
      const shelter = targetOf(state, targetId, "shelter") ??
        buildingNear(state, "shelter", actor.x, actor.y, 1.2);
      if (!shelter) return "There is no shelter here to insulate. Build one first, then line its walls.";
      if (shelter.ins >= 2) return "The walls are already clay-daubed and double: as warm as building gets.";
      const next = TENT_INSULATE[shelter.ins] as { name: string; make: Record<string, number> };
      return canPayBuild(actor.inv, next.make) ? null
        : `The ${next.name} wants ${missingText(buildMissing(actor.inv, next.make))}.`;
    }
    case "hearth": {
      const pit = targetOf(state, targetId, "firepit") ??
        buildingNear(state, "firepit", actor.x, actor.y, 1.2);
      if (!pit) return "There is no firepit here to upgrade. Ring one first (4 stones).";
      if (pit.level >= 3) return "The stone fireplace is as good as fire gets.";
      const next = FIRE_LEVELS[pit.level + 1] as { name: string; make?: Record<string, number> };
      const cost = next.make ?? {};
      return canPayBuild(actor.inv, cost) ? null
        : `A ${next.name} wants ${missingText(buildMissing(actor.inv, cost))}.`;
    }
    case "stash": {
      const pit = targetOf(state, targetId, "storage") ??
        buildingNear(state, "storage", actor.x, actor.y, 1.2);
      if (!pit) return "There is no storage pit here.";
      if (storedCount(pit) >= STORE_CAP) return "The storage pit is full.";
      return FOOD.some((k) => countOf(actor, k) > 0) ? null : "You have no food to store.";
    }
    case "retrieve": {
      const pit = targetOf(state, targetId, "storage") ??
        buildingNear(state, "storage", actor.x, actor.y, 1.2);
      if (!pit) return "There is no storage pit here.";
      return storedCount(pit) ? null : "The storage pit is empty.";
    }
    case "plant": {
      const plot = targetOf(state, targetId, "garden") ??
        buildingNear(state, "garden", actor.x, actor.y, 1.2);
      if (!plot) return "There is no garden plot here.";
      if (plot.plantedStep >= 0) {
        return state.step >= plot.doneStep
          ? `The ${cropWord(plot)} is ripe: harvest it first.`
          : "Something is already growing here.";
      }
      return sowsGrain(state, actor) || countOf(actor, "berries") >= PLANT_BERRIES
        ? null : `You need ${PLANT_BERRIES} berries to plant.`;
    }
    case "harvest": {
      const plot = targetOf(state, targetId, "garden") ??
        buildingNear(state, "garden", actor.x, actor.y, 1.2);
      if (!plot) return "There is no garden plot here.";
      if (plot.plantedStep < 0) return "Nothing is planted here.";
      if (state.step < plot.doneStep) {
        const days = Math.max(1, Math.ceil((plot.doneStep - state.step) / 18000));
        return `The ${cropWord(plot)} is not ripe yet (about ${days} day${days > 1 ? "s" : ""} to go).`;
      }
      return null;
    }
    case "climb": {
      const lookout = targetOf(state, targetId, "lookout") ??
        buildingNear(state, "lookout", actor.x, actor.y, 1.2);
      return lookout ? null : "There is no lookout platform here.";
    }
    case "search": {
      const site = targetOf(state, targetId, "site") ??
        state.entities.find((e) => e.kind === "site" &&
          Math.floor(e.x) === Math.floor(actor.x) &&
          Math.floor(e.y) === Math.floor(actor.y)) ?? null;
      if (!site?.species) {
        return "There is nothing here worth searching. Find the well, the mine or the cave first.";
      }
      if (item && item !== site.species) {
        return `You are at ${siteDef(site.species)?.title}, not ${siteDef(item)?.title ?? item}.`;
      }
      if (site.species === "wreck" && site.looted) {
        return "The wreck is picked clean. Nothing is left but ribs and weed.";
      }
      return null;
    }
    case "repair": {
      const target = repairTarget(actor, item);
      if (!target) return "You have nothing that needs mending.";
      const tool = toolDef(target);
      if (tool && toolUses(actor.tools, target) === 0) {
        return `Your ${tool.name} is broken beyond mending. Make a new one.`;
      }
      if (tool?.bench && !benchNear(state, actor)) {
        return `Mending your ${tool.name} needs a workbench: stand at one to mend it.`;
      }
      const cost = repairCost(actor.tools, target, garmentState(actor, target));
      if (!cost) return "That needs no mending.";
      const missing = Object.entries(cost)
        .filter(([m, n]) => countOf(actor, m) < n)
        .map(([m, n]) => ({ item: m, n: n - countOf(actor, m) }));
      return missing.length
        ? `You need ${missingText(missing)} to mend your ${tool?.name ?? target}.` : null;
    }
    case "inspect":
      return null;
    default:
      return undefined; // not a build action; caller decides
  }
}
