import type { ActorId } from "./state.ts";

// Plain-data events a step returns for the HUD, log, sound and narration.
// The sim never calls the UI (plan.md 6.2).
export type SimEvent =
  | { type: "orderSet"; actor: ActorId; orderKind: string }
  | { type: "orderCleared"; actor: ActorId }
  | { type: "commandRejected"; actor: ActorId | null; commandKind: string; reason: string }
  // The actor reached its move target (within ARRIVAL_TOLERANCE).
  | { type: "arrived"; actor: ActorId; x: number; y: number }
  // The move target cannot be reached; the actor stops and goes idle.
  | { type: "pathFailed"; actor: ActorId; x: number; y: number; reason: string };
