import type { DeathCause, NeedName } from "../rules/needs.ts";
import type { ActionId, ActorId, EntityId } from "./state.ts";

// Plain-data events a step returns for the HUD, log, sound and narration.
// The sim never calls the UI (plan.md 6.2).
export type InterruptReason = "newOrder" | "stopped" | "danger" | "targetGone" | "collapsed" | "died";

export type SimEvent =
  | { type: "orderSet"; actor: ActorId; orderKind: string }
  | { type: "orderCleared"; actor: ActorId }
  | { type: "commandRejected"; actor: ActorId | null; commandKind: string; reason: string }
  // The actor reached its move target (within ARRIVAL_TOLERANCE).
  | { type: "arrived"; actor: ActorId; x: number; y: number }
  // The move target cannot be reached; the actor stops and goes idle.
  | { type: "pathFailed"; actor: ActorId; x: number; y: number; reason: string }
  // Timed actions (plan.md 6.4). Started carries the total so the HUD ring
  // needs nothing else; interrupted says whether progress was banked.
  | {
      type: "actionStarted";
      actor: ActorId;
      action: ActionId;
      target: EntityId | null;
      totalSteps: number;
      resumedSteps: number;
    }
  | { type: "actionCompleted"; actor: ActorId; action: ActionId; target: EntityId | null }
  | {
      type: "actionInterrupted";
      actor: ActorId;
      action: ActionId;
      target: EntityId | null;
      reason: InterruptReason;
      progressSteps: number;
      kept: boolean;
    }
  // A need crossed below the LOW warning threshold.
  | { type: "needLow"; actor: ActorId; need: NeedName; value: number }
  // Exhaustion: the actor collapsed and sleeps where they stand; woke is
  // the collapse ending (or an order waking them).
  | { type: "collapsed"; actor: ActorId }
  | { type: "woke"; actor: ActorId }
  | { type: "actorDied"; actor: ActorId; cause: DeathCause };
