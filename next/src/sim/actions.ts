// The timed action system (plan.md 6.4): every action is a state with a
// duration, progress advances one step at a time, and completion runs an
// effect through the dispatch table below. No lock exists anywhere: a new
// move or action order, a danger event or the target disappearing
// interrupts the action, banking or discarding partial progress per the
// action def, and an event says which happened.
//
// Effects are deliberately minimal in this chunk: drink/boil/eat restore
// needs at the old amounts, everything else completes with its event only.
// Real yields, costs and chances plug into ACTION_EFFECTS in S2-T4/T5
// without touching the system.

import type { ActionDef, PaceInputs } from "../rules/actions.ts";
import { actionDef, actionDurationSteps, skillLevelFromXp } from "../rules/actions.ts";
import { DRINK_GAIN, EAT_GAIN, clampNeed } from "../rules/needs.ts";
import { INTERACT_REACH } from "./constants.ts";
import type { InterruptReason, SimEvent } from "./events.ts";
import type { ActionState, ActorId, ActorState, EntityId, SimState } from "./state.ts";
import { findActor, findEntity } from "./state.ts";

// What a completed action does. The table is the one place S2-T4/T5 add
// yields; an action with no entry completes with its event only.
export type ActionEffect = (
  state: SimState,
  actor: ActorState,
  action: ActionState,
  events: SimEvent[],
) => void;

export const ACTION_EFFECTS: Readonly<Record<string, ActionEffect>> = {
  drink: (_state, actor) => {
    actor.needs.thirst = clampNeed(actor.needs.thirst + DRINK_GAIN);
  },
  // Old boil ends in a drink of the boiled water.
  boil: (_state, actor) => {
    actor.needs.thirst = clampNeed(actor.needs.thirst + DRINK_GAIN);
  },
  eat: (_state, actor) => {
    actor.needs.hunger = clampNeed(actor.needs.hunger + EAT_GAIN);
  },
};

function keptKey(actionId: string, targetId: EntityId | null): string {
  return targetId === null ? actionId : `${actionId}:${targetId}`;
}

// Progress fraction 0..1 for the HUD ring, or null when no action runs.
export function actionProgress(actor: ActorState): number | null {
  if (!actor.action || actor.action.totalSteps <= 0) return null;
  return Math.min(1, actor.action.progressSteps / actor.action.totalSteps);
}

// Pace inputs the sim can already supply: live warmth strains work below
// LOW. Weather, mood, stiffness and traits join as they port.
function paceInputs(actor: ActorState): PaceInputs {
  return { warmth: actor.needs.warmth };
}

export type StartActionResult =
  | { ok: true; action: ActionState }
  | { ok: false; reason: string };

// Why an action cannot start, or null when it can. Checked before the
// current action is interrupted, so a rejected order never costs progress.
export function validateAction(
  state: SimState,
  actor: ActorState,
  actionId: string,
  targetId: EntityId | undefined,
): string | null {
  if (!actionDef(actionId)) return `unknown action ${actionId}`;
  if (actor.dead) return "actor is dead";
  if (targetId !== undefined) {
    const entity = findEntity(state, targetId);
    if (!entity) return `unknown target entity ${targetId}`;
    const distance = Math.hypot(entity.x - actor.x, entity.y - actor.y);
    if (distance > INTERACT_REACH) return "target is out of reach";
  }
  return null;
}

// Start a timed action, resuming banked progress when the def keeps it.
// The caller validates first and interrupts any current action.
export function startAction(
  state: SimState,
  actor: ActorState,
  actionId: string,
  targetId: EntityId | undefined,
  events: SimEvent[],
): StartActionResult {
  const reason = validateAction(state, actor, actionId, targetId);
  if (reason) return { ok: false, reason };
  const action = actionDef(actionId) as ActionDef;
  const target = targetId ?? null;
  const skillLevel = action.skill ? skillLevelFromXp(actor.skillXp[action.skill]) : 0;
  const totalSteps = actionDurationSteps(action, skillLevel, paceInputs(actor));
  const key = keptKey(actionId, target);
  const banked = action.keepProgress ? (actor.keptProgress[key] ?? 0) : 0;
  delete actor.keptProgress[key];
  const resumedSteps = Math.min(banked, Math.max(0, totalSteps - 1));
  const running: ActionState = {
    actionId,
    targetId: target,
    progressSteps: resumedSteps,
    totalSteps,
    keepProgress: action.keepProgress,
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
  if (interrupted && actor.order?.kind === "doAction") actor.order = null;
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
      if (actor.order?.kind === "doAction") actor.order = null;
      continue;
    }
    running.progressSteps += 1;
    if (running.progressSteps < running.totalSteps) continue;
    actor.action = null;
    delete actor.keptProgress[keptKey(running.actionId, running.targetId)];
    if (actor.order?.kind === "doAction") actor.order = null;
    const effect = Object.hasOwn(ACTION_EFFECTS, running.actionId)
      ? ACTION_EFFECTS[running.actionId]
      : undefined;
    if (effect) effect(state, actor, running, events);
    events.push({
      type: "actionCompleted",
      actor: actor.id,
      action: running.actionId,
      target: running.targetId,
    });
  }
}
