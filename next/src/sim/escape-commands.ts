// Escape commands (S6-T1 part B): launch (plan + consent at
// command time, then the timed launch action carries the
// boarding choice encoded in its item). The rescue boat commands
// are gone (RESCUE-2a). Called from step.ts; refusals come back as plain reasons.

import { interruptAction, startAction } from "./actions.ts";
import type { SimEvent } from "./events.ts";
import { raftEntity } from "./escape.ts";
import { clearMovement } from "./movement.ts";
import type { ActorState, SimState } from "./state.ts";
import { planLaunch } from "./voyage.ts";

// Launch the raft: who boards is chosen here (ids, or everyone
// when unambiguous), companions consent or refuse before any
// time or supplies are spent, and the timed action resolves
// the voyage at completion (sim/effects-escape.ts).
export function applyLaunch(state: SimState, actor: ActorState,
  boarded: number[] | undefined, supplies: number | undefined,
  events: SimEvent[]): string | null {
  if (state.escape.over) return "The tale is over.";
  const planned = planLaunch(state, { boarded, supplies }, events);
  if ("reason" in planned) return planned.reason;
  const { plan } = planned;
  const item = `launch:${plan.boarded.map((a) => a.id).join(",")}:${plan.cap}`;
  actor.task = null;
  interruptAction(actor, "newOrder", events);
  clearMovement(actor);
  actor.order = { kind: "doAction", action: "launch", item };
  events.push({ type: "orderSet", actor: actor.id, orderKind: "doAction" });
  const raft = raftEntity(state);
  startAction(state, actor, "launch", raft?.id, events, item);
  return null;
}

