// Building, storage, garden, lookout, site-search and repair
// effects (S6-T1), ported from engine/run/acts-build.js,
// acts-camp.js shelter, acts-stores.js rack, acts-escape.js
// plant/harvest and acts-craft.js search/repair. Each re-checks
// its context on completion, as every effect does.

import { finishStructure, structureRefusal } from "./structures.ts";
import {
  GRAIN_YIELD_SHARE, HOE_BONUS, PLANT_BERRIES, PLOUGH_BONUS, PLANT_GRAIN, STORE_CAP, STORE_RATE, TENT_EXPAND,
  TENT_INSULATE, buildPayment, buildingDef, canPayBuild, gardenYield,
} from "../rules/buildings.ts";
import { takeStock, stockSpent } from "../rules/entities.ts";
import { FIRE_LEVELS } from "../rules/fire.ts";
import { FOOD, INV_CAP, itemDef } from "../rules/items.ts";
import { siteDef } from "../rules/sites.ts";
import { ticksToSteps } from "../rules/time-scale.ts";
import { TOOLS, hasTool, repairCost, toolDef, toolUses, useTool, inHand } from "../rules/tools.ts";
import { seasonAtStep, weatherCodeAtStep } from "../rules/weather.ts";
import { garmentDef } from "../rules/gear.ts";
import {
  benchNear, buildingNear, buildingOnTile, buildingsOf, coverFor,
  storedCount,
} from "./camp.ts";
import { nearLitFire, tileCodeAt } from "./context.ts";
import type { ActionEffect } from "./effects-shared.ts";
import { wearTools } from "./effects-roll.ts";
import { fail, note } from "./effects-shared.ts";
import { addItem, countOf, removeItem } from "./inventory.ts";
import { nextFloat } from "./rng.ts";
import { nearWell } from "./cool-store.ts";
import { cropOf, cropWord, growTicks, sowsGrain } from "./grain.ts";
import { scanLookout } from "./sites.ts";
import type { ActorState, EntityState, SimState } from "./state.ts";
import { allocateId, findEntity, makeEntity } from "./state.ts";
import type { SimEvent } from "./events.ts";

// Pay a build recipe (substitutes first), announcing each spend.
function payBuild(
  actor: ActorState, recipe: Record<string, number>, events: SimEvent[],
): void {
  for (const [m, n] of Object.entries(buildPayment(actor.inv, recipe))) {
    removeItem(actor, m, n, events);
  }
}
function costText(recipe: Record<string, number>): string {
  return Object.entries(recipe).map(([m, n]) => `${n} ${m}`).join(" and ");
}
// Hammer/shovel wear on building work (old building() run).
function wearBuildTools(
  actor: ActorState, act: string, events: SimEvent[],
): void {
  const kinds = act === "storage" || act === "garden"
    ? ["hammer", "shovel"] : ["hammer"];
  for (const k of kinds) {
    if (!(k in inHand(actor))) continue;
    const text = useTool(actor.tools, k);
    if (text) note(events, actor, text);
  }
}

// A plain building on the actor's tile: shelter, rack, storage,
// firepit, lookout, garden, bench.
function buildEffect(kind: string, done: string): ActionEffect {
  return (state, actor, action, events) => {
    const def = buildingDef(kind);
    if (!def) return fail(actor, action, events, "You do not know how to build that.");
    // Placed builds are judged from the chosen tile; the builder pays.
    const spot = action.at ? { ...actor, ...action.at } : actor;
    const i = Math.floor(spot.x);
    const j = Math.floor(spot.y);
    if (kind === "shelter" && coverFor(state, spot).cave) {
      return fail(actor, action, events, "The cave already shelters you here.");
    }
    if (buildingOnTile(state, kind, i, j)) {
      return fail(actor, action, events, `You already have a ${def.name} here.`);
    }
    if (buildingsOf(state, kind).length >= def.max) {
      return fail(actor, action, events,
        `You cannot keep up more than ${def.max} ${def.name}s.`);
    }
    const code = tileCodeAt(state, spot.x, spot.y);
    if (def.ground && (!code || !def.ground.includes(code))) {
      return fail(actor, action, events, code === "M"
        ? "The swamp is too wet to build on."
        : code === "W" ? "You cannot build on water."
        : `The ground here will not take a ${def.name}.`);
    }
    if (kind === "wellhouse" && !nearWell(state, spot)) {
      return fail(actor, action, events, "A well-house goes beside the well.");
    }
    if (!canPayBuild(actor.inv, def.make)) {
      return fail(actor, action, events,
        `You need ${costText(def.make)} for a ${def.name} (planks pay for wood, bricks for stones).`);
    }
    const barred = structureRefusal(state, kind, spot, action.at !== null && action.at !== undefined);
    if (barred) return fail(actor, action, events, barred);
    payBuild(actor, def.make, events);
    const entity = makeEntity(allocateId(state), kind === "well" ? "site" : kind, i + 0.5, j + 0.5, code ?? "");
    finishStructure(state, kind, entity);
    if (kind === "firepit") entity.level = 1;
    state.entities.push(entity);
    wearBuildTools(actor, kind, events);
    note(events, actor, done);
    return true;
  };
}

const hut: ActionEffect = (state, actor, action, events) => {
  const shelter = shelterTarget(state, actor, action.targetId);
  if (!shelter) return fail(actor, action, events, "A hut upgrades a shelter: build a shelter here first.");
  if (shelter.hut) return fail(actor, action, events, "You already have a hut here.");
  const def = buildingDef("hut") as { make: Record<string, number>; max: number };
  if (buildingsOf(state, "shelter").filter((e) => e.hut).length >= def.max) {
    return fail(actor, action, events, `You cannot keep up more than ${def.max} huts.`);
  }
  if (!canPayBuild(actor.inv, def.make)) {
    return fail(actor, action, events, `You need ${costText(def.make)} for a hut.`);
  }
  payBuild(actor, def.make, events);
  shelter.hut = true;
  wearBuildTools(actor, "hut", events);
  note(events, actor, "You upgrade your shelter to a hut: solid walls, a hide door and a proper roof.");
  return true;
};

function shelterTarget(
  state: SimState, actor: ActorState, targetId: number | null,
): EntityState | null {
  const target = targetId !== null ? findEntity(state, targetId) : undefined;
  if (target?.kind === "shelter") return target;
  return buildingNear(state, "shelter", actor.x, actor.y, 1.2);
}

const expand: ActionEffect = (state, actor, action, events) => {
  const shelter = shelterTarget(state, actor, action.targetId);
  if (!shelter) return fail(actor, action, events, "There is no shelter here to expand. Build one first, then add a wing.");
  if (shelter.cap >= 3) {
    return fail(actor, action, events,
      `The ${shelter.hut ? "hut" : "shelter"} already sleeps three — the whole party.`);
  }
  const cost = TENT_EXPAND[shelter.cap + 1] as Record<string, number>;
  if (!canPayBuild(actor.inv, cost)) {
    return fail(actor, action, events,
      `A wing for sleeper ${shelter.cap + 1} wants ${costText(cost)}.`);
  }
  payBuild(actor, cost, events);
  shelter.cap += 1;
  wearBuildTools(actor, "expand", events);
  note(events, actor, shelter.cap === 2
    ? `You raise a lean-to wing against the ${shelter.hut ? "hut" : "shelter"}: it sleeps two now, side by side under one roof.`
    : `You add a second wing and lengthen the ridge: the ${shelter.hut ? "hut" : "shelter"} sleeps three, the whole party.`);
  return true;
};

const insulate: ActionEffect = (state, actor, action, events) => {
  const shelter = shelterTarget(state, actor, action.targetId);
  if (!shelter) return fail(actor, action, events, "There is no shelter here to insulate. Build one first, then line its walls.");
  if (shelter.ins >= 2) {
    return fail(actor, action, events, "The walls are already clay-daubed and double: as warm as building gets.");
  }
  const next = TENT_INSULATE[shelter.ins] as { name: string; make: Record<string, number> };
  if (!canPayBuild(actor.inv, next.make)) {
    return fail(actor, action, events, `The ${next.name} wants ${costText(next.make)}.`);
  }
  payBuild(actor, next.make, events);
  shelter.ins += 1;
  wearBuildTools(actor, "insulate", events);
  note(events, actor, shelter.ins === 1
    ? `You line the ${shelter.hut ? "hut" : "shelter"} walls with leaves and hide panels and hang a door flap: the wind finds far fewer gaps.`
    : "You daub the walls with clay over a second skin of leaves: thick, still air inside, and the cold mostly stays out.");
  return true;
};

const hearth: ActionEffect = (state, actor, action, events) => {
  const target = action.targetId !== null ? findEntity(state, action.targetId) : undefined;
  const pit = target?.kind === "firepit" ? target
    : buildingNear(state, "firepit", actor.x, actor.y, 1.2);
  if (!pit) return fail(actor, action, events, "There is no firepit here to upgrade. Ring one first (4 stones).");
  if (pit.level >= 3) return fail(actor, action, events, "The stone fireplace is as good as fire gets.");
  const next = FIRE_LEVELS[pit.level + 1] as { name: string; make?: Record<string, number> };
  const cost = next.make ?? {};
  if (!canPayBuild(actor.inv, cost)) {
    return fail(actor, action, events, `A ${next.name} wants ${costText(cost)}.`);
  }
  payBuild(actor, cost, events);
  pit.level += 1;
  wearBuildTools(actor, "hearth", events);
  note(events, actor, pit.level === 2
    ? "You line the pit with clay and brick it round: a clay hearth. Fires here burn longer and the rain barely reaches them."
    : "You raise stone walls and a chimney over the hearth: a stone fireplace. Wind and rain cannot touch a fire in it now.");
  return true;
};

function storageTarget(
  state: SimState, actor: ActorState, targetId: number | null,
): EntityState | null {
  const target = targetId !== null ? findEntity(state, targetId) : undefined;
  if (target?.kind === "storage") return target;
  return buildingNear(state, "storage", actor.x, actor.y, 1.2);
}

const stash: ActionEffect = (state, actor, action, events) => {
  const pit = storageTarget(state, actor, action.targetId);
  if (!pit) return fail(actor, action, events, "There is no storage pit here.");
  let room = STORE_CAP - storedCount(pit);
  if (room <= 0) return fail(actor, action, events, "The storage pit is full.");
  // Oldest batches first, across kinds, so what would turn
  // soonest gets the pit's slow ageing. Unbatched food is fresh.
  const batches = FOOD.flatMap((k) => {
    const list = actor.stacks.filter((s) => s.item === k)
      .map((s) => ({ k, count: s.count, stockedStep: s.stockedStep }));
    const batched = list.reduce((n, e) => n + e.count, 0);
    if (countOf(actor, k) > batched) {
      list.push({ k, count: countOf(actor, k) - batched, stockedStep: state.step });
    }
    return list;
  }).sort((a, b) => a.stockedStep - b.stockedStep);
  const moved: string[] = [];
  for (const batch of batches) {
    if (room <= 0) break;
    const n = Math.min(room, batch.count, countOf(actor, batch.k));
    if (n <= 0) continue;
    // Remove exactly this batch's share, oldest first overall is
    // the same order removeItem uses.
    removeItem(actor, batch.k, n, events, false);
    const same = pit.stored.find((s) =>
      s.item === batch.k && s.stockedStep === batch.stockedStep &&
      s.storedStep === state.step);
    if (same) same.count += n;
    else pit.stored.push({ item: batch.k, count: n, stockedStep: batch.stockedStep, storedStep: state.step });
    room -= n;
    moved.push(`${n} ${batch.k}`);
  }
  pit.stored.sort((a, b) => a.stockedStep - b.stockedStep);
  if (!moved.length) return fail(actor, action, events, "You have no food to store.");
  note(events, actor, `You stash ${moved.join(" and ")} in the storage pit (${storedCount(pit)}/${STORE_CAP}).`);
  return true;
};

const retrieve: ActionEffect = (state, actor, action, events) => {
  const pit = storageTarget(state, actor, action.targetId);
  if (!pit) return fail(actor, action, events, "There is no storage pit here.");
  if (!storedCount(pit)) return fail(actor, action, events, "The storage pit is empty.");
  const got: string[] = [];
  pit.stored.sort((a, b) => a.stockedStep - b.stockedStep);
  for (const stack of [...pit.stored]) {
    const take = Math.min(stack.count, INV_CAP - countOf(actor, stack.item));
    if (take <= 0) continue;
    // Half the pit time never counted: credit it to the stamp.
    const credited = Math.min(state.step,
      stack.stockedStep + Math.floor((state.step - stack.storedStep) * (1 - STORE_RATE)));
    actor.inv[stack.item] = countOf(actor, stack.item) + take;
    if (itemDef(stack.item)?.life) {
      const same = actor.stacks.find((s) =>
        s.item === stack.item && s.stockedStep === credited);
      if (same) same.count += take;
      else actor.stacks.push({ item: stack.item, count: take, stockedStep: credited });
      actor.stacks.sort((a, b) => a.stockedStep - b.stockedStep);
    }
    events.push({ type: "itemGained", actor: actor.id, item: stack.item, count: take });
    stack.count -= take;
    got.push(`${take} ${stack.item}`);
  }
  pit.stored = pit.stored.filter((s) => s.count > 0);
  if (!got.length) return fail(actor, action, events, "Your pack is full.");
  note(events, actor, `You take ${got.join(" and ")} from the storage pit.`);
  return true;
};

function gardenTarget(
  state: SimState, actor: ActorState, targetId: number | null,
): EntityState | null {
  const target = targetId !== null ? findEntity(state, targetId) : undefined;
  if (target?.kind === "garden") return target;
  return buildingNear(state, "garden", actor.x, actor.y, 1.2);
}

const plant: ActionEffect = (state, actor, action, events) => {
  const plot = gardenTarget(state, actor, action.targetId);
  if (!plot) return fail(actor, action, events, "There is no garden plot here.");
  if (plot.plantedStep >= 0) {
    return fail(actor, action, events, state.step >= plot.doneStep
      ? `The ${cropWord(plot)} is ripe: harvest it first.`
      : "Something is already growing here.");
  }
  if (sowsGrain(state, actor)) {
    removeItem(actor, "grain", PLANT_GRAIN, events);
    plot.item = "grain";
    plot.plantedStep = state.step;
    plot.doneStep = state.step + ticksToSteps(growTicks("grain"));
    note(events, actor, "You hoe the plot and sow grain. It should ripen in about four days; rain will hurry it.");
    return true;
  }
  if (countOf(actor, "berries") < PLANT_BERRIES) {
    return fail(actor, action, events, `You need ${PLANT_BERRIES} berries to plant.`);
  }
  removeItem(actor, "berries", PLANT_BERRIES, events);
  plot.item = null;
  plot.plantedStep = state.step;
  plot.doneStep = state.step + ticksToSteps(growTicks("berries"));
  note(events, actor, "You plant berries in the garden plot. They should ripen in about three days; rain will hurry them.");
  return true;
};

const harvest: ActionEffect = (state, actor, action, events) => {
  const plot = gardenTarget(state, actor, action.targetId);
  if (!plot) return fail(actor, action, events, "There is no garden plot here.");
  if (plot.plantedStep < 0) return fail(actor, action, events, "Nothing is planted here.");
  if (state.step < plot.doneStep) {
    const days = Math.max(1, Math.ceil((plot.doneStep - state.step) / ticksToSteps(24)));
    return fail(actor, action, events,
      `The ${cropWord(plot)} is not ripe yet (about ${days} day${days > 1 ? "s" : ""} to go).`);
  }
  const crop = cropOf(plot);
  plot.plantedStep = -1;
  plot.doneStep = -1;
  plot.item = null;
  const tilling = hasTool(inHand(actor), "plough") ? "plough" : hasTool(inHand(actor), "hoe") ? "hoe" : null;
  const base = gardenYield(seasonAtStep(state.step));
  const n = (crop === "grain" ? Math.max(1, Math.round(base * GRAIN_YIELD_SHARE)) : base) + (tilling === "plough" ? PLOUGH_BONUS : tilling === "hoe" ? HOE_BONUS : 0);
  if (tilling) wearTools(actor, [tilling], events);
  addItem(state, actor, crop, n, events);
  note(events, actor, crop === "grain"
    ? `You reap ${n} measures of grain from the garden plot.`
    : `You harvest ${n} portions of berries from the garden plot.`);
  return true;
};

const climb: ActionEffect = (state, actor, action, events) => {
  const target = action.targetId !== null ? findEntity(state, action.targetId) : undefined;
  const lookout = target?.kind === "lookout" ? target
    : buildingNear(state, "lookout", actor.x, actor.y, 1.2);
  if (!lookout) return fail(actor, action, events, "There is no lookout platform here.");
  const scan = scanLookout(state, actor);
  const bits: string[] = [];
  if (scan.found.length) {
    bits.push(`you spot ${scan.found.map((k) => siteDef(k)?.title ?? k).join(" and ")}`);
  }
  if (scan.sign.length) bits.push(`sign nearby: ${scan.sign.join(", ")}`);
  note(events, actor,
    `You climb the lookout and look around${bits.length ? `: ${bits.join("; ")}.` : "."} ${scan.forecast}`);
  return true;
};

export const BUILD_EFFECTS: Readonly<Record<string, ActionEffect>> = {
  shelter: buildEffect("shelter", "You build a shelter."),
  rack: buildEffect("rack", "You build a drying rack."),
  storage: buildEffect("storage", "You dig a storage pit and line it with wood and stones."),
  firepit: buildEffect("firepit", "You ring a stone firepit, deep and sheltered from the wind."),
  lookout: buildEffect("lookout", "You raise a lookout platform on lashed poles."),
  garden: buildEffect("garden", "You clear a garden plot and fence it with sticks and leaves."),
  bench: buildEffect("bench", "You build a workbench: a flat top on stout legs, with room to work."),
  wellhouse: buildEffect("wellhouse", "You raise a stone well-house over the well: a low roof, a lid and a cool cellar beside it."),
  mill: buildEffect("mill", "You set a round quern on a stone bed and fit a wooden crank: a hand mill for the village grain."),
  kiln: buildEffect("kiln", "You stack clay bricks into a squat kiln, with a firebox below and a vent above."),
  wall: buildEffect("wall", "You set a length of wall."),
  gate: buildEffect("gate", "You hang a gate that beasts cannot work."),
  well: buildEffect("well", "You sink a well and line it with stone until the water stands clear."),
  forge: buildEffect("forge", "You raise a forge: hearth, bellows and a flat stone to strike on."),
  chest: buildEffect("chest", "You peg together a chest with a lid."),
  cookpot: buildEffect("cookpot", "You set a cooking pot on three stones."),
  hut, expand, insulate, hearth, stash, retrieve, plant, harvest, climb,
};
