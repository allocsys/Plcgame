// Raft and rescue effects (S6-T1 part B), ported from
// acts-escape.js and acts-rescue.js (bed, drying and curing
// moved to effects-stores.ts). Each re-checks its context through validateEscapeAction,
// because the world kept running while the action did. Launch
// re-plans boarding without consent (asked at command time in
// step.ts) and resolves the voyage in sim/voyage.ts.

import {
  RAFT_ENLARGE, RAFT_MEND, RAFT_PARTS, mirrorOdds, shipDay,
} from "../rules/escape.ts";
import { WOOD } from "../rules/fire.ts";
import { dayAtStep, ticksToSteps } from "../rules/time-scale.ts";
import { isNightAtStep, weatherCodeAtStep } from "../rules/weather.ts";
import { buildingNear } from "./camp.ts";
import { actorSkillLevel } from "./context.ts";
import type { ActionEffect } from "./effects-shared.ts";
import { fail, note } from "./effects-shared.ts";
import { raftEntity, seenSignal } from "./escape.ts";
import { removeItem } from "./inventory.ts";
import { awardMilestones, grantMood } from "./mood.ts";
import { nextFloat } from "./rng.ts";
import { allocateId, makeEntity } from "./state.ts";
import { validateEscapeAction } from "./validate-escape.ts";
import { planLaunch, resolveLaunch } from "./voyage.ts";

const SIGNAL_TICKS = 30; // old SIGNAL_TICKS: tall smoke, half a day and more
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
  signal, flash, raft, enlarge, launch,
};
