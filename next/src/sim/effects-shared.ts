// Shared pieces of the action effects: the effect signature, the
// failure event, and the sickness roll.

import { MAX_LEVEL } from "../rules/needs.ts";
import type { SimEvent } from "./events.ts";
import { nextFloat } from "./rng.ts";
import type { ActionState, ActorState, SimState } from "./state.ts";

export type ActionEffect = (
  state: SimState,
  actor: ActorState,
  action: ActionState,
  events: SimEvent[],
) => boolean;

export function fail(
  actor: ActorState,
  action: ActionState,
  events: SimEvent[],
  reason: string,
): boolean {
  events.push({
    type: "actionFailed",
    actor: actor.id,
    action: action.actionId,
    target: action.targetId,
    reason,
  });
  return false;
}

// Sickness from a risky bite or drink (old sicken): severity rises
// one stage, capped, with an event naming the cause.
export function maybeSicken(
  state: SimState,
  actor: ActorState,
  risk: number,
  cause: string,
  events: SimEvent[],
): void {
  if (risk <= 0) return;
  if (nextFloat(state) < risk && actor.illness < MAX_LEVEL) {
    actor.illness += 1;
    events.push({ type: "actorSick", actor: actor.id, cause, illness: actor.illness });
  }
}

export function hpShare(actor: ActorState): number {
  return actor.needs.maxHp > 0 ? actor.needs.hp / actor.needs.maxHp : 1;
}

// A plain log line for the HUD feed (old notes).
export function note(events: SimEvent[], actor: ActorState | null, text: string): void {
  events.push({ type: "note", actor: actor?.id ?? null, text });
}
