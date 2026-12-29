// The timed action system (plan.md 6.4): every action is a state with a
// duration, progress advances one step at a time, and completion runs an
// effect through the dispatch table below. No lock exists anywhere: a new
// move or action order, a danger event or the target disappearing
// interrupts the action, banking or discarding partial progress per the
// action def, and an event says which happened.
//
// Effects live in sim/effects.ts (yields, costs, chances) and start
// validation in sim/validate.ts; this module is the timing system.

import { STRENGTH_FACTOR } from "../rules/daimon.ts";
import { boosted } from "./daimon-state.ts";
import { hostAction } from "../rules/action-times.ts";
import type { ActionDef, PaceInputs } from "../rules/actions.ts";
import {
  HUNT_FAIL_SNEAK_XP,
  XP_FAILURE,
  XP_SUCCESS,
  actionDef,
  actionDurationSteps,
  skillLevelFromXp,
} from "../rules/actions.ts";
import { moodModifier } from "../rules/mood.ts";
import { strainWorkFactor } from "../rules/mind.ts";
import { learnMulOf } from "../rules/character.ts";
import { grantMood } from "./mood.ts";
import { daylightAtStep, wxAtStep } from "../rules/weather.ts";
import {
  applyRelEvent, applySharedMeal, mealSnapshot, recordConduct,
} from "./relations.ts";
import { colonyBegun } from "./colony-roster.ts";
import { companionsOf, heroOf } from "./state.ts";
import { nearLitFire } from "./context.ts";
import { chopShare } from "../rules/levels.ts";
import { toolDurationShare, inHand, bareHandShare } from "../rules/tools.ts";
import { coverFor } from "./camp.ts";
import { ACTION_EFFECTS } from "./effects.ts";
import type { InterruptReason, SimEvent } from "./events.ts";
import type { ActionState, ActorId, ActorState, EntityId, SimState } from "./state.ts";
import { findActor, findEntity } from "./state.ts";
import { strikeWaits } from "./stalk.ts";
import { validateAction } from "./validate.ts";
import { clockShare } from "./village-tools.ts";

export { ACTION_EFFECTS } from "./effects.ts";
export { validateAction } from "./validate.ts";

function keptKey(actionId: string, targetId: EntityId | null): string {
  return targetId === null ? actionId : `${actionId}:${targetId}`;
}

// Progress fraction 0..1 for the HUD ring, or null when no action runs.
export function actionProgress(actor: ActorState): number | null {
  if (!actor.action || actor.action.totalSteps <= 0) return null;
  return Math.min(1, actor.action.progressSteps / actor.action.totalSteps);
}

// Pace inputs: live warmth strains work below LOW; weather work
// and unlit gloom slow outdoor jobs (S3-T1, old pace()); mood
// bends work time by band (S4-T3, old Mood.modifiers().pace).
function paceInputs(state: SimState, actor: ActorState): PaceInputs {
  const lit = nearLitFire(state, actor.x, actor.y) !== null || actor.torchUntilStep > state.step;
  return {
    injury: actor.injury,
    warmth: actor.needs.warmth,
    weatherWork: wxAtStep(state.seed, state.step).work,
    gloom: lit ? 0 : 1 - daylightAtStep(state.step),
    moodPaceMul: moodModifier(actor.mood, actor.effects, state.step, "pace"),
    sheltered: coverFor(state, actor).sheltered,
  };
}

export type StartActionResult =
  | { ok: true; action: ActionState }
  | { ok: false; reason: string };

// Start a timed action, resuming banked progress when the def keeps it.
// The caller validates first and interrupts any current action.
export function startAction(
  state: SimState,
  actor: ActorState,
  actionId: string,
  targetId: EntityId | undefined,
  events: SimEvent[],
  item: string | null = null,
  at?: { x: number; y: number },
): StartActionResult {
  const reason = validateAction(state, at ? { ...actor, ...at } : actor, actionId, targetId, item);
  if (reason) return { ok: false, reason };
  const built = actionDef(actionId) as ActionDef;
  // The host works at host pace, not the companions'.
  const action = colonyBegun(state) && actor === heroOf(state) ? hostAction(built) : built;
  const target = targetId ?? null;
  const skillLevel = action.skill ? skillLevelFromXp(actor.skillXp[action.skill]) : 0;
  const totalSteps = Math.max(1, Math.round(
    actionDurationSteps(action, skillLevel, paceInputs(state, actor)) *
    toolDurationShare(inHand(actor), actionId, action.oldTicks) *
    bareHandShare(actor, actionId) *
    chopShare(actor.growth, actionId) *
    clockShare(state, !!action.skill) /
    (boosted(state, actor, "strength") ? STRENGTH_FACTOR : 1) /
    strainWorkFactor(actor.mind.strain))); // a strained host works slower (plan.md 5)
  const key = keptKey(actionId, target);
  const banked = action.keepProgress ? (actor.keptProgress[key] ?? 0) : 0;
  delete actor.keptProgress[key];
  const resumedSteps = Math.min(banked, Math.max(0, totalSteps - 1));
  const running: ActionState = {
    actionId,
    targetId: target,
    item,
    progressSteps: resumedSteps,
    totalSteps,
    keepProgress: action.keepProgress,
    ...(at ? { at } : {}),
  };
  actor.action = running;
  events.push({
    type: "actionStarted",
    actor: actor.id,
    action: actionId,
    target,
    totalSteps,
    resumedSteps,
  });
  return { ok: true, action: running };
}

// Interrupt the running action, if any: bank its progress when the def
// keeps it, discard it otherwise, and say so. Returns whether one ran.
export function interruptAction(
  actor: ActorState,
  reason: InterruptReason,
  events: SimEvent[],
): boolean {
  const running = actor.action;
  if (!running) return false;
  actor.action = null;
  const kept = running.keepProgress && running.progressSteps > 0;
  if (kept) {
    actor.keptProgress[keptKey(running.actionId, running.targetId)] = running.progressSteps;
  }
  events.push({
    type: "actionInterrupted",
    actor: actor.id,
    action: running.actionId,
    target: running.targetId,
    reason,
    progressSteps: running.progressSteps,
    kept,
  });
  return true;
}

// Danger interrupts work (plan.md 6.4: predator, critical need). Predators
// land in Slice 3 and call this; it exists now so the interruption path is
// exercised and stable.
export function dangerInterrupt(state: SimState, actorId: ActorId, events: SimEvent[]): boolean {
  const actor = findActor(state, actorId);
  if (!actor || actor.dead) return false;
  const interrupted = interruptAction(actor, "danger", events);
  if (interrupted && actor.order && actor.order.kind !== "moveTo" && actor.order.kind !== "say") {
    actor.order = null;
  }
  return interrupted;
}

// Advance every running action by one step, in actor order. An action whose
// target has vanished interrupts instead of progressing; a finished action
// runs its effect, emits actionCompleted and clears the order.
export function updateActions(state: SimState, events: SimEvent[]): void {
  for (const actor of state.actors) {
    const running = actor.action;
    if (!running || actor.dead) continue;
    if (running.targetId !== null && !findEntity(state, running.targetId)) {
      interruptAction(actor, "targetGone", events);
      if (actor.order?.kind === "doAction" || actor.order?.kind === "interact") actor.order = null;
      continue;
    }
    if (strikeWaits(state, actor, running)) continue; // the creep is not done (HUNT-EDGE)
    running.progressSteps += 1;
    if (running.progressSteps < running.totalSteps) continue;
    actor.action = null;
    delete actor.keptProgress[keptKey(running.actionId, running.targetId)];
    if (
      actor.order?.kind === "doAction" || actor.order?.kind === "interact" ||
      actor.order?.kind === "use" || actor.order?.kind === "craft"
    ) {
      actor.order = null;
    }
    const effect = Object.hasOwn(ACTION_EFFECTS, running.actionId)
      ? ACTION_EFFECTS[running.actionId]
      : undefined;
    // Shared-meal snapshot before eating/drinking spends anything
    // (S4-T3 rationing judges pre-meal needs and pool).
    const meal = running.actionId === "eat" || running.actionId === "drink"
      ? mealSnapshot(state, actor, running.actionId === "eat" ? "hunger" : "thirst")
      : null;
    const ok = effect ? effect(state, actor, running, events) : true;
    if (ok && meal) applySharedMeal(state, actor, running.actionId, meal, events);
    // An ordered job's outcome is relation (old planWorked/Failed);
    // the hero hunting themselves is conduct the party credits.
    if (actor.task?.ordered && actor.task.act === running.actionId) {
      applyRelEvent(actor, ok ? "planWorked" : "planFailed", 0.7);
    }
    if (ok && running.actionId === "hunt" && actor === heroOf(state) &&
        companionsOf(state).length) {
      recordConduct(state, "riskyJobSelf", {}, events);
    }
    // Doing teaches (old train): success more than failure.
    const def = actionDef(running.actionId);
    if (def) {
      const xpMul = moodModifier(actor.mood, actor.effects, state.step, "xp") *
        learnMulOf(actor.stats);
      for (const skill of def.trains) {
        const before = skillLevelFromXp(actor.skillXp[skill]);
        actor.skillXp[skill] = (actor.skillXp[skill] ?? 0) +
          (ok ? XP_SUCCESS : XP_FAILURE) * xpMul;
        if (skillLevelFromXp(actor.skillXp[skill]) > before) {
          grantMood(state, actor, "inspired", events);
        }
      }
      if (!ok && running.actionId === "hunt") {
        const before = skillLevelFromXp(actor.skillXp.sneaking);
        actor.skillXp.sneaking = (actor.skillXp.sneaking ?? 0) + HUNT_FAIL_SNEAK_XP * xpMul;
        if (skillLevelFromXp(actor.skillXp.sneaking) > before) {
          grantMood(state, actor, "inspired", events);
        }
      }
    }
    events.push({
      type: "actionCompleted",
      actor: actor.id,
      action: running.actionId,
      target: running.targetId,
      ...(running.item ? { item: running.item } : {}),
    });
  }
}
