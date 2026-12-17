import type { Stance } from "../rules/companions.ts";
import type { ActionId, ActorId, EntityId, ItemId, RecipeId } from "./state.ts";

// interact without an action runs the entity's obvious action; with
// one it is the long-press choice (plan.md 11.14).
// Everything a player, companion AI, director or (later) remote client does is
// a command, applied at the start of a step (plan.md 6.3). UI and renderer
// code never edit state directly.
export type Command =
  | { kind: "moveTo"; actor: ActorId; x: number; y: number }
  | { kind: "interact"; actor: ActorId; target: EntityId; action?: ActionId }
  | { kind: "doAction"; actor: ActorId; action: ActionId; target?: EntityId }
  | { kind: "stop"; actor: ActorId }
  | { kind: "use"; actor: ActorId; item: ItemId }
  | { kind: "craft"; actor: ActorId; recipe: RecipeId }
  | { kind: "sleep"; actor: ActorId }
  | { kind: "say"; actor: ActorId; text: string }
  // Companions (Slice 4). actor is the companion being ordered,
  // except delegateAll/shareJobs/recruit/invite/dismissNewcomer,
  // where actor is the hero issuing the order. delegate with
  // queue lines the job up instead of replacing current work;
  // together shares one spot with the party (no claim).
  | { kind: "delegate"; actor: ActorId; action: ActionId; target?: EntityId; queue?: boolean; together?: boolean }
  | { kind: "delegateAll"; actor: ActorId; action: ActionId; target?: EntityId }
  | { kind: "shareJobs"; actor: ActorId; actions: ActionId[] }
  | { kind: "stance"; actor: ActorId; stance: Stance }
  | { kind: "split"; actor: ActorId }
  | { kind: "queueJob"; actor: ActorId; action?: ActionId; target?: EntityId; x?: number; y?: number; rest?: boolean }
  | { kind: "clearQueue"; actor: ActorId }
  | { kind: "recruit"; actor: ActorId; candidate: number }
  | { kind: "invite"; actor: ActorId }
  | { kind: "dismissNewcomer"; actor: ActorId };

export type CommandKind = Command["kind"];

// FIFO queue between producers (input, AI, director) and the sim step.
// The queue lives outside the sim state; commands enter state only via step().
export interface CommandQueue {
  pending: Command[];
}

export function createCommandQueue(): CommandQueue {
  return { pending: [] };
}

export function enqueueCommand(queue: CommandQueue, command: Command): void {
  queue.pending.push(command);
}

export function drainCommands(queue: CommandQueue): Command[] {
  const drained = queue.pending;
  queue.pending = [];
  return drained;
}
