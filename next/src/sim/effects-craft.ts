// Search, repair and inspect effects (S6-T1), ported from
// engine/run/acts-craft.js search/repair. See effects-build.ts
// for the building half.

import { benchNear } from "./camp.ts";
import { nearLitFire } from "./context.ts";
import type { ActionEffect } from "./effects-shared.ts";
import { fail, note } from "./effects-shared.ts";
import { addItem, countOf, removeItem } from "./inventory.ts";
import { nextFloat } from "./rng.ts";
import type { ActorState, SimState } from "./state.ts";
import { findEntity } from "./state.ts";
import { stockSpent, takeStock } from "../rules/entities.ts";
import { garmentDef } from "../rules/gear.ts";
import { isStoneSite, isWaterSite, siteDef } from "../rules/sites.ts";
import { TOOLS, repairCost, toolDef, toolUses, useTool } from "../rules/tools.ts";
import { weatherCodeAtStep } from "../rules/weather.ts";

const costText = (recipe: Record<string, number>): string =>
  Object.entries(recipe).map(([m, n]) => `${n} ${m}`).join(" and ");

export const search: ActionEffect = (state, actor, action, events) => {
  const target = action.targetId !== null ? findEntity(state, action.targetId) : undefined;
  const site = target?.kind === "site" ? target
    : state.entities.find((e) => e.kind === "site" &&
        Math.floor(e.x) === Math.floor(actor.x) &&
        Math.floor(e.y) === Math.floor(actor.y)) ?? null;
  if (!site?.species) {
    return fail(actor, action, events,
      "There is nothing here worth searching. Find the wreck, the cave or the spring first.");
  }
  const kind = site.species;
  if (action.item && action.item !== kind) {
    return fail(actor, action, events,
      `You are at ${siteDef(kind)?.title}, not ${siteDef(action.item)?.title ?? action.item}.`);
  }
  site.seen = true; // standing in it, he has found it
  const hurt = (risk: number, what: string): string => {
    if (risk > 0 && nextFloat(state) < risk && actor.injury < 3) {
      actor.injury += 1;
      return ` ${what}`;
    }
    return "";
  };
  if (isWaterSite(kind)) {
    note(events, actor, kind === "well"
      ? "You look over the well. The water below is cold and clean, and the well never runs dry: drink or fill here whenever you like."
      : "You search around the spring. The water bubbles up clear and cold, and the pool never seems to drop: drink or fill here whenever you like.");
    return true;
  }
  if (isStoneSite(kind)) {
    const place = siteDef(kind)?.title ?? "the cave";
    const stock = site.stocks.gather;
    if (stock && stockSpent(stock, "gather", state.step)) {
      return fail(actor, action, events, `The loose stones in ${place} are picked clean for now.`);
    }
    const n = 2 + Math.floor(nextFloat(state) * 2);
    addItem(state, actor, "stones", n, events);
    if (stock) takeStock(stock, "gather", state.step);
    const safe = nearLitFire(state, actor.x, actor.y) !== null ||
      actor.torchUntilStep > state.step;
    note(events, actor,
      `You search ${place} and gather ${n} loose stones from the floor.` +
      hurt(safe ? 0 : (siteDef(kind)?.hurt ?? 0),
        "In the dark you slip on the wet rock and hurt yourself. A fire or a torch would have shown the way."));
    return true;
  }
  // Wreck: loot once.
  if (site.looted) {
    return fail(actor, action, events, "The wreck is picked clean. Nothing is left but ribs and weed.");
  }
  site.looted = true;
  const got: string[] = [];
  addItem(state, actor, "wood", 6, events);
  got.push("6 wood");
  addItem(state, actor, "pot", 1, events);
  got.push("a clay pot");
  if ((toolUses(actor.tools, "knife") ?? 0) < (TOOLS.knife?.uses ?? 0)) {
    actor.tools.knife = TOOLS.knife?.uses ?? 40;
    got.push("a stone knife");
  }
  if (countOf(actor, "jacket") === 0 && actor.worn.body !== "jacket") {
    actor.inv.jacket = 1;
    actor.gearWear.jacket = garmentDef("jacket")?.life ?? 960;
    got.push("a jacket");
  }
  const list = got.length < 2 ? got.join("")
    : `${got.slice(0, -1).join(", ")} and ${got[got.length - 1]}`;
  const stormy = ["storm", "thunder"].includes(weatherCodeAtStep(state.seed, state.step));
  note(events, actor,
    `You search the wreck and haul out ${list}.` +
    hurt(stormy ? (siteDef("wreck")?.hurtStorm ?? 0) : (siteDef("wreck")?.hurt ?? 0),
      "A broken timber shifts and cuts you as you climb out."));
  // Arrival hook: searching the wreck or cave may turn up a
  // survivor (sim/companions.ts rollArrival, called by the
  // action system after a successful search).
  return true;
};

// What a repair order mends: the named tool or garment, a slot's
// garment, or (unnamed) the most worn thing owned.
export function repairTarget(actor: ActorState, item: string | null): string | null {
  if (item && (toolDef(item) || garmentDef(item))) return item;
  if (item === "body" || item === "head") return actor.worn[item];
  const owned = [...new Set([
    ...Object.values(actor.worn).filter((v): v is string => !!v),
    ...Object.keys(actor.inv).filter((k) => garmentDef(k)),
  ])];
  const worn: [string, number][] = [
    ...Object.keys(TOOLS).map((k): [string, number] =>
      [k, (actor.tools[k] ?? 0) > 0 ? (actor.tools[k] as number) / (TOOLS[k]?.uses ?? 1) : 1]),
    ...owned.map((k): [string, number] =>
      [k, Number.isInteger(actor.gearWear[k])
        ? (actor.gearWear[k] as number) / (garmentDef(k)?.life ?? 1) : 1]),
  ];
  return worn
    .filter(([k]) => repairCost(actor.tools, k, garmentState(actor, k)))
    .sort((a, b) => a[1] - b[1])[0]?.[0] ?? null;
}
export function garmentState(
  actor: ActorState, item: string,
): { owned: boolean; wear: number | undefined } {
  const def = garmentDef(item);
  return {
    owned: !!def && (actor.worn[def.slot] === item || countOf(actor, item) > 0),
    wear: actor.gearWear[item],
  };
}

export const repair: ActionEffect = (state, actor, action, events) => {
  const item = repairTarget(actor, action.item);
  if (!item) return fail(actor, action, events, "You have nothing that needs mending.");
  const tool = toolDef(item);
  if (tool && toolUses(actor.tools, item) === 0) {
    return fail(actor, action, events, `Your ${tool.name} is broken beyond mending. Make a new one.`);
  }
  if (tool?.bench && !benchNear(state, actor)) {
    return fail(actor, action, events, `Mending your ${tool.name} needs a workbench: stand at one to mend it.`);
  }
  const cost = repairCost(actor.tools, item, garmentState(actor, item));
  const name = tool?.name ?? garmentDef(item)?.name ?? item;
  if (!cost) return fail(actor, action, events, `Your ${name} needs no mending.`);
  for (const [m, n] of Object.entries(cost)) {
    if (countOf(actor, m) < n) {
      return fail(actor, action, events, `You need ${costText(cost)} to mend your ${name}.`);
    }
  }
  for (const [m, n] of Object.entries(cost)) removeItem(actor, m, n, events);
  if (tool) {
    actor.tools[item] = tool.uses;
  } else {
    actor.gearWear[item] = garmentDef(item)?.life ?? 0;
    const text = useTool(actor.tools, "needle");
    if (text) note(events, actor, text);
  }
  note(events, actor, `You mend your ${name}. It is as good as new.`);
  return true;
};

export const inspect: ActionEffect = (state, actor, action, events) => {
  const target = action.targetId !== null ? findEntity(state, action.targetId) : undefined;
  const text = target?.kind === "bench"
    ? "A workbench: advanced tools and arrows are made and mended standing at it."
    : target?.kind === "rack"
      ? "A drying rack, waiting for raw food to hang."
      : "Nothing much to see.";
  note(events, actor, text);
  return true;
};

