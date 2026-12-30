import type { BeatKind } from "../rules/beats.ts";
import type { DeathCause, NeedName } from "../rules/needs.ts";
import type { ActionId, ActorId, EntityId, ItemId } from "./state.ts";

// Plain-data events a step returns for the HUD, log, sound and narration.
// The sim never calls the UI (plan.md 6.2).
// Why a sleeper woke (plan.md 12.16).
export type WakeReason = "rested" | "critical" | "danger" | "order" | "collapseEnd";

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
  | { type: "actionCompleted"; actor: ActorId; action: ActionId; target: EntityId | null; item?: string }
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
  // Exhaustion: the actor collapsed and sleeps where they stand.
  // fellAsleep is sleep by order (S2-T8); woke says why they woke.
  | { type: "collapsed"; actor: ActorId }
  // Strain break / harmonise (rules/strain-break.ts): hooks for the
  // host card; the note beside each explains it in the feed.
  | { type: "strainBreak"; actor: ActorId; strain: number }
  | { type: "harmonised"; actor: ActorId }
  | { type: "fellAsleep"; actor: ActorId }
  | { type: "woke"; actor: ActorId; reason: WakeReason }
  | { type: "actorDied"; actor: ActorId; cause: DeathCause }
  // Items, fire and sickness (S2-T4/T5). A failed roll or a refused
  // effect is actionFailed; interactFailed is an interact order that
  // could not start its action on arrival (target gone, no wood...).
  | { type: "itemGained"; actor: ActorId; item: ItemId; count: number }
  | { type: "itemConsumed"; actor: ActorId; item: ItemId; count: number }
  | { type: "foodRotted"; actor: ActorId; item: ItemId; count: number }
  | { type: "actionFailed"; actor: ActorId; action: ActionId; target: EntityId | null; reason: string }
  | { type: "interactFailed"; actor: ActorId; target: EntityId; reason: string }
  | { type: "fireLit"; actor: ActorId; entity: EntityId }
  | { type: "fireOut"; entity: EntityId }
  | { type: "actorSick"; actor: ActorId; cause: string; illness: number }
  | { type: "illnessEased"; actor: ActorId; illness: number }
  // A plain log line (predator sign, the dog, a trap catch): the
  // old game's notes, for the HUD feed and narration.
  | { type: "note"; actor: ActorId | null; text: string }
  // Companions (Slice 4): arrivals, joining, stances, queued jobs
  // and the takeover when the hero dies.
  | { type: "newcomerArrived"; name: string; arrival: string }
  | { type: "newcomerLeft"; name: string }
  | { type: "companionJoined"; actor: ActorId; name: string }
  | { type: "companionRefused"; name: string; counter: boolean }
  | { type: "stanceSet"; actor: ActorId; stance: string }
  | { type: "jobQueued"; actor: ActorId; action: string }
  | { type: "tookOver"; actor: ActorId; name: string }
  // Bonds/conduct/persuasion (S4-T3): a proposal answered, a
  // companion gone (deserted/dismissed), rations changed.
  | { type: "proposalAnswered"; actor: ActorId; outcome: string; reasons: string[] }
  | { type: "companionLeft"; actor: ActorId; name: string }
  | { type: "rationSet"; policy: string }
  // Director (Slice 5): a beat was scheduled, dropped by validation,
  // expired unfired, or fired (narration is the line for the feed
  // and journal); narration is a batch line arriving on its own.
  // None of these ever block a step (plan.md 6.8).
  | { type: "beatScheduled"; beatId: string; kind: BeatKind }
  | { type: "beatDropped"; kind: string; reason: string }
  | { type: "beatExpired"; beatId: string; kind: BeatKind }
  | { type: "beatFired"; beatId: string; kind: BeatKind; narration: string }
  | { type: "narration"; text: string; source: string }
  | { type: "directorCall"; slot: "dawn" | "event"; day: number }
