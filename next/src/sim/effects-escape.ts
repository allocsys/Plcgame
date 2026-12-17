// Drying/curing, bed, raft and rescue effects (S6-T1 part B),
// ported from acts-stores.js, acts-escape.js and acts-rescue.js.
// Each re-checks its context through validateEscapeAction,
// because the world kept running while the action did. Launch
// re-plans boarding without consent (asked at command time in
// step.ts) and resolves the voyage in sim/voyage.ts.

import { BED_LEAVES } from "../rules/buildings.ts";
import {
  DRY_TICKS, RAFT_ENLARGE, RAFT_MEND, RAFT_PARTS, RACK_BATCH_MAX,
  SALT_YIELD, cureSaltNeeded, mirrorOdds, shipDay,
} from "../rules/escape.ts";
import { WOOD } from "../rules/fire.ts";
import { FOOD, itemDef } from "../rules/items.ts";
import { dayAtStep, ticksToSteps } from "../rules/time-scale.ts";
import { isNightAtStep, weatherCodeAtStep } from "../rules/weather.ts";
import { buildingNear } from "./camp.ts";
import { actorSkillLevel } from "./context.ts";
import type { ActionEffect } from "./effects-shared.ts";
import { fail, note } from "./effects-shared.ts";
import { raftEntity, seenSignal } from "./escape.ts";
import { addItem, countOf, rawCount, removeItem } from "./inventory.ts";
import { awardMilestones, grantMood } from "./mood.ts";
import { nextFloat } from "./rng.ts";
import { allocateId, findEntity, makeEntity } from "./state.ts";
import { validateEscapeAction } from "./validate-escape.ts";
import { planLaunch, resolveLaunch } from "./voyage.ts";

const SIGNAL_TICKS = 30; // old SIGNAL_TICKS: tall smoke, half a day and more
const rawKinds = (): string[] => FOOD.filter((k) => itemDef(k)?.eat?.cooksTo);

const bed: ActionEffect = (state, actor, action, events) => {
  const bad = validateEscapeAction(state, actor, "bed", undefined, null);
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
  const bad = validateEscapeAction(state, actor, "dry", rack?.id, null);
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
  const bad = validateEscapeAction(state, actor, "collect", rack?.id, null);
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
  const bad = validateEscapeAction(state, actor, "salt", undefined, null);
  if (bad) return fail(actor, action, events, bad);
  addItem(state, actor, "salt", SALT_YIELD, events);
  note(events, actor,
    `You boil seawater down to ${SALT_YIELD} salt. Salt cures raw food for weeks.`);
  return true;
};

const cure: ActionEffect = (state, actor, action, events) => {
  const bad = validateEscapeAction(state, actor, "cure", undefined, null);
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

const signal: ActionEffect = (state, actor, action, events) => {
  const bad = validateEscapeAction(state, actor, "signal", undefined, null);
  if (bad) return fail(actor, action, events, bad);
  removeItem(actor, "wood", WOOD.signal, events);
  let fire = state.entities.find((e) => e.kind === "campfire" && !e.lit &&
    Math.floor(e.x) === Math.floor(actor.x) &&
    Math.floor(e.y) === Math.floor(actor.y));
  if (!fire) {
    fire = makeEntity(allocateId(state), "campfire", actor.x, actor.y);
    state.entities.push(fire);
  }
  fire.lit = true;
  fire.signal = true;
  fire.fuelSteps = ticksToSteps(SIGNAL_TICKS);
  events.push({ type: "fireLit", actor: actor.id, entity: fire.id });
  grantMood(state, actor, "hopeful", events);
  awardMilestones(state, ["signal"], events);
  if (shipDay(state.seed, dayAtStep(state.step))) {
    seenSignal(state, actor, "signal", events);
  } else {
    note(events, actor,
      "A tall column of smoke rises from the rocks. No ship is in sight today.");
  }
  return true;
};

const flash: ActionEffect = (state, actor, action, events) => {
  const bad = validateEscapeAction(state, actor, "flash", undefined, null);
  if (bad) return fail(actor, action, events, bad);
  const day = dayAtStep(state.step);
  state.escape.mirrorDay = day;
  grantMood(state, actor, "hopeful", events);
  const lookout = buildingNear(state, "lookout", actor.x, actor.y, 1.6) !== null;
  if (!shipDay(state.seed, day)) {
    note(events, actor, "You flash the mirror at an empty horizon. No ship today.");
    return true;
  }
  const odds = mirrorOdds({
    weather: weatherCodeAtStep(state.seed, state.step),
    night: isNightAtStep(state.step), lookout,
    craftingLevel: actorSkillLevel(actor, "crafting"),
  });
  if (nextFloat(state) < odds) {
    seenSignal(state, actor, "flash", events);
  } else {
    note(events, actor, "The ship sails on, blind to your flash.");
  }
  return true;
};

const raft: ActionEffect = (state, actor, action, events) => {
  const bad = validateEscapeAction(state, actor, "raft", undefined, null);
  if (bad) return fail(actor, action, events, bad);
  const existing = raftEntity(state);
  if (existing) {
    removeItem(actor, "raftpart", RAFT_MEND.raftpart, events);
    removeItem(actor, "rope", RAFT_MEND.rope, events);
    existing.hull = 100;
    grantMood(state, actor, "hopeful", events);
    note(events, actor, "You mend the raft. She is sound again (hull 100/100).");
    return true;
  }
  removeItem(actor, "raftpart", RAFT_PARTS, events);
  const entity = makeEntity(allocateId(state), "raft", actor.x, actor.y);
  entity.hull = 100;
  entity.size = 1;
  state.entities.push(entity);
  grantMood(state, actor, "hopeful", events);
  awardMilestones(state, ["raft"], events);
  note(events, actor,
    "You lash the parts into a raft on the shore — room for two. " +
    "Stock food and clean water, pick a calm day, and launch.");
  return true;
};

const enlarge: ActionEffect = (state, actor, action, events) => {
  const bad = validateEscapeAction(state, actor, "enlarge", undefined, null);
  if (bad) return fail(actor, action, events, bad);
  const entity = raftEntity(state) as NonNullable<ReturnType<typeof raftEntity>>;
  removeItem(actor, "raftpart", RAFT_ENLARGE.raftpart, events);
  removeItem(actor, "rope", RAFT_ENLARGE.rope, events);
  entity.size = 2;
  grantMood(state, actor, "hopeful", events);
  note(events, actor, "You widen the raft. She has room for three now.");
  return true;
};

// Launch completion: boarding was chosen and consented at
// command time (encoded in action.item); re-plan quietly for
// whoever is still here and resolve the voyage.
const launch: ActionEffect = (state, actor, action, events) => {
  const bad = validateEscapeAction(state, actor, "launch", undefined, null);
  if (bad) return fail(actor, action, events, bad);
  let boarded: number[] | undefined;
  let supplies: number | undefined;
  const m = /^launch:([\d,]*):(\d+)$/.exec(action.item ?? "");
  if (m) {
    boarded = (m[1] as string).split(",").filter(Boolean).map(Number);
    supplies = Number(m[2]);
  }
  const planned = planLaunch(state, { boarded, supplies, skipConsent: true }, events);
  if ("reason" in planned) return fail(actor, action, events, planned.reason);
  resolveLaunch(state, planned.plan, events);
  return true;
};

export const ESCAPE_EFFECTS: Readonly<Record<string, ActionEffect>> = {
  bed, dry, collect, salt, cure, signal, flash, raft, enlarge, launch,
};
