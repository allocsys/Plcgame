import type { ActorId } from "./state.ts";

// Plain-data events a step returns for the HUD, log, sound and narration.
// The sim never calls the UI (plan.md 6.2).
export type SimEvent =
  | { type: "orderSet"; actor: ActorId; orderKind: string }
  | { type: "orderCleared"; actor: ActorId }
  | { type: "commandRejected"; actor: ActorId | null; commandKind: string; reason: string };
