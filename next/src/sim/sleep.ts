// Sleep and the all-asleep speed-up (plan.md 12.16, S2-T8). An actor
// sleeps until rested, woken by danger or a critical need, or given an
// order; while every living character is asleep time runs at
// SLEEP_TIME_SCALE, which the frame loop applies as more fixed steps
// per real second (sim/loop.ts) -- the step itself never changes, so
// determinism is preserved. Companions do not exist yet; the
// all-actors logic is general so Slice 4 needs no change here.
import { WAKE_GRACE_STEPS } from "../rules/needs.ts";
import { SLEEP_TIME_SCALE } from "../rules/time-scale.ts";
import { interruptAction } from "./actions.ts";
import type { SimEvent, WakeReason } from "./events.ts";
import type { ActorId, ActorState, SimState } from "./state.ts";
import { findActor } from "./state.ts";

export { SLEEP_TIME_SCALE };

// Energy at which a sleeper counts as rested and wakes on their own.
export const RESTED_ENERGY = 100;
// A need at or below this while asleep is critical and wakes them:
// hunger, thirst or warmth hitting empty starts costing HP.
export const CRITICAL_NEED = 0;
// Cold wakes earlier: warmth is slow to win back, so waking at empty
// left a sleeper in the rain already dying. By a lit fire they sleep on.
export const COLD_WAKE = 20;
// Someone who was cold stays by a lit fire until warmth is back here.
export const WARMED = 55;

// Wake an asleep actor. The grace period stops zero energy from
// instantly re-collapsing someone woken early.
export function wakeActor(actor: ActorState, events: SimEvent[], reason: WakeReason = "order"): void {
  if (!actor.asleep) return;
  actor.asleep = false;
  actor.collapseStepsLeft = 0;
  actor.collapseGraceSteps = WAKE_GRACE_STEPS;
  if (actor.order?.kind === "sleep") actor.order = null;
  events.push({ type: "woke", actor: actor.id, reason });
}

// Danger wakes sleepers (plan.md 12.14: a predator within notice
// radius). Predators land in Slice 3 and call this; it also interrupts
// work, like dangerInterrupt in sim/actions.ts.
export function wakeForDanger(state: SimState, actorId: ActorId, events: SimEvent[]): boolean {
  const actor = findActor(state, actorId);
  if (!actor || actor.dead) return false;
  const wasAsleep = actor.asleep;
  wakeActor(actor, events, "danger");
  const interrupted = interruptAction(actor, "danger", events);
  if (interrupted && actor.order && actor.order.kind !== "moveTo" && actor.order.kind !== "say") {
    actor.order = null;
  }
  return wasAsleep || interrupted;
}

// True when at least one character lives and every living character
// (all players' characters and companions) is asleep.
export function allAsleep(state: SimState): boolean {
  let living = 0;
  for (const actor of state.actors) {
    if (actor.dead || (actor.fate === "deserted" || actor.fate === "rescued")) continue;
    living += 1;
    if (!actor.asleep) return false;
  }
  return living > 0;
}

// The time scale the frame loop should run at for this state.
export function timeScaleFor(state: SimState): number {
  return allAsleep(state) ? SLEEP_TIME_SCALE : 1;
}
