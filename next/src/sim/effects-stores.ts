// Bed, drying-rack and salt-curing effects (moved out of
// effects-escape.ts, RESCUE-1), ported from acts-stores.js and
// acts-escape.js. Each re-checks its context through
// validateStoresAction, because the world kept running while the
// action did.

import { BED_LEAVES } from "../rules/buildings.ts";
import {
  DRY_TICKS, RACK_BATCH_MAX, SALT_YIELD, cureSaltNeeded,
} from "../rules/drying.ts";
import { FOOD, itemDef } from "../rules/items.ts";
import { ticksToSteps } from "../rules/time-scale.ts";
import { buildingNear } from "./camp.ts";
import type { ActionEffect } from "./effects-shared.ts";
import { fail, note } from "./effects-shared.ts";
import { addItem, countOf, rawCount, removeItem } from "./inventory.ts";
import { allocateId, findEntity, makeEntity } from "./state.ts";
import { validateStoresAction } from "./validate-stores.ts";

const rawKinds = (): string[] => FOOD.filter((k) => itemDef(k)?.eat?.cooksTo);

const bed: ActionEffect = (state, actor, action, events) => {
  const bad = validateStoresAction(state, actor, "bed", undefined, null);
  if (bad) return fail(actor, action, events, bad);
  removeItem(actor, "leaves", BED_LEAVES, events);
  const entity = makeEntity(allocateId(state), "bed", actor.x, actor.y);
  state.entities.push(entity);
  note(events, actor, "You pile leaves into a bed. Sleep here beats bare earth.");
  return true;
};

const dry: ActionEffect = (state, actor, action, events) => {
  const target = action.targetId !== null ? findEntity(state, action.targetId) : undefined;
  const rack = target?.kind === "rack" ? target
    : buildingNear(state, "rack", actor.x, actor.y, 1.6);
  const bad = validateStoresAction(state, actor, "dry", rack?.id, null);
  if (bad || !rack) return fail(actor, action, events, bad ?? "No rack here.");
  let hung = 0;
  for (const kind of rawKinds()) {
    if (rack.drying.length >= RACK_BATCH_MAX) break;
    const n = countOf(actor, kind);
    if (!n) continue;
    removeItem(actor, kind, n, events, false);
    rack.drying.push({ kind, count: n, doneStep: state.step + ticksToSteps(DRY_TICKS) });
    hung += n;
  }
  if (!hung) return fail(actor, action, events, "The rack is full.");
  note(events, actor,
    `You hang ${hung} raw food on the rack. Dry weather takes about a day; ` +
    "a fire beside it smokes it far faster, rain pauses it.");
  return true;
};

const collect: ActionEffect = (state, actor, action, events) => {
  const target = action.targetId !== null ? findEntity(state, action.targetId) : undefined;
  const rack = target?.kind === "rack" ? target
    : buildingNear(state, "rack", actor.x, actor.y, 1.6);
  const bad = validateStoresAction(state, actor, "collect", rack?.id, null);
  if (bad || !rack) return fail(actor, action, events, bad ?? "No rack here.");
  let taken = 0;
  rack.drying = rack.drying.filter((batch) => {
    if (state.step < batch.doneStep) return true;
    taken += batch.count;
    return false;
  });
  addItem(state, actor, "dried", taken, events);
  note(events, actor, `You take ${taken} dried food off the rack.`);
  return true;
};

const salt: ActionEffect = (state, actor, action, events) => {
  const bad = validateStoresAction(state, actor, "salt", undefined, null);
  if (bad) return fail(actor, action, events, bad);
  addItem(state, actor, "salt", SALT_YIELD, events);
  note(events, actor,
    `You boil seawater down to ${SALT_YIELD} salt. Salt cures raw food for weeks.`);
  return true;
};

const cure: ActionEffect = (state, actor, action, events) => {
  const bad = validateStoresAction(state, actor, "cure", undefined, null);
  if (bad) return fail(actor, action, events, bad);
  const raw = rawCount(actor);
  removeItem(actor, "salt", cureSaltNeeded(raw), events);
  for (const kind of rawKinds()) {
    const n = countOf(actor, kind);
    if (n) removeItem(actor, kind, n, events, false);
  }
  addItem(state, actor, "salted", raw, events);
  note(events, actor, `You salt ${raw} raw food. It keeps for weeks now.`);
  return true;
};

export const STORES_EFFECTS: Readonly<Record<string, ActionEffect>> = {
  bed, dry, collect, salt, cure,
};
