// The launch command: the host at the barge casts off, and the timed
// launch action resolves the crossing (sim/effects-escape.ts).

import { interruptAction, startAction } from "./actions.ts";
import type { SimEvent } from "./events.ts";
import { raftEntity } from "./escape.ts";
import { clearMovement } from "./movement.ts";
import type { ActorState, SimState } from "./state.ts";
import { validateEscapeAction } from "./validate-escape.ts";

export function applyLaunch(state: SimState, actor: ActorState,
  events: SimEvent[]): string | null {
  const bad = validateEscapeAction(state, actor, "launch", undefined, null);
  if (bad) return bad;
  actor.task = null;
  interruptAction(actor, "newOrder", events);
  clearMovement(actor);
  actor.order = { kind: "doAction", action: "launch" };
  events.push({ type: "orderSet", actor: actor.id, orderKind: "doAction" });
  startAction(state, actor, "launch", raftEntity(state)?.id, events, null);
  return null;
}
