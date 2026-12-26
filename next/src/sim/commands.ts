import type { BeatInput } from "../rules/beats.ts";
import type { RationPolicy } from "../rules/conduct.ts";
import type { Stance } from "../rules/companions.ts";
import type { ProposalKind } from "../rules/persuasion.ts";
import type { CharacterSheet } from "../rules/character.ts";
import type { NudgeKind } from "../rules/mind.ts";
import type { Approach } from "../rules/discovery.ts";
import type { VoiceTone } from "../rules/tone.ts";
import type { Branch } from "../rules/branches.ts";
import type { RivalAction } from "../rules/rival.ts";
import type { PurgerAction } from "../rules/purger.ts";
import type { Difficulty } from "../rules/difficulty.ts";
import type { DaimonAnswer } from "../rules/daimon.ts";
import type { Perk } from "../rules/levels.ts";
import type { ActionId, ActorId, EntityId, ItemId, RecipeId } from "./state.ts";

// interact without an action runs the entity's obvious action; with
// one it is the action picked from the thing's wheel (plan.md 11.14).
// Everything a player, companion AI, director or (later) remote client does is
// a command, applied at the start of a step (plan.md 6.3). UI and renderer
// code never edit state directly.
export type Command =
  | { kind: "moveTo"; actor: ActorId; x: number; y: number }
  | { kind: "steer"; actor: ActorId; dx: number; dy: number; run: boolean }
  | { kind: "interact"; actor: ActorId; target: EntityId; action?: ActionId }
  | { kind: "doAction"; actor: ActorId; action: ActionId; target?: EntityId; item?: string }
  | { kind: "stop"; actor: ActorId }
  | { kind: "sneak"; actor: ActorId; on: boolean }
  | { kind: "attack" | "dodge"; actor: ActorId; heavy?: boolean }
  | { kind: "accept" | "rite"; actor: ActorId } // take the daimon's offer, or push it back at the well
  | { kind: "resist"; actor: ActorId; held: boolean }
  | { kind: "answerDaimon"; actor: ActorId; answer: DaimonAnswer; to?: ActorId } // asked, or (to) told unasked
  | { kind: "use"; actor: ActorId; item: ItemId }
  | { kind: "drop"; actor: ActorId; item: ItemId; count?: number }
  | { kind: "demolish"; actor: ActorId; target: EntityId }
  | { kind: "give"; actor: ActorId; item: ItemId; to: ActorId; count?: number }
  | { kind: "equip"; actor: ActorId; item: ItemId }
  | { kind: "craft"; actor: ActorId; recipe: RecipeId }
  | { kind: "sleep"; actor: ActorId }
  | { kind: "potCook"; actor: ActorId; target: EntityId; items: ItemId[] }
  | { kind: "potTake"; actor: ActorId; target: EntityId }
  | { kind: "perk"; actor: ActorId; perk: Perk }
  | { kind: "chestPut" | "chestTake"; actor: ActorId; target: EntityId; item: ItemId }
  | { kind: "place"; actor: ActorId; recipe: RecipeId; x: number; y: number }
  | { kind: "say"; actor: ActorId; text: string }
  // A thought planted in the host's head (plan.md section 2): he weighs
  // it and may accept, put it off, shrug it off or be too pressed to
  // hear it. go takes x/y, do a target (and optional action), make a
  // recipe, use an item; hush drops a pending thought; insight takes
  // a skill name and lifts it one level; gift takes a stat key and
  // raises it by one for good; suggest takes an action (and optional
  // target) for a companion who, or the whole party when who is absent.
  | { kind: "nudge"; actor: ActorId; nudge: NudgeKind; target?: EntityId; action?: ActionId; x?: number; y?: number; item?: ItemId; recipe?: RecipeId; skill?: string; stat?: string; who?: ActorId; queue?: boolean }
  // The host noticed the voice and waits for an answer (plan.md
  // section 8): the player picks how to meet him.
  | { kind: "discover"; actor: ActorId; approach: Approach }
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
  | { kind: "invite"; actor: ActorId; nudged?: boolean }
  | { kind: "dismissNewcomer"; actor: ActorId }
  // Dialogue proposals (S4-T3): actor is the companion asked.
  // propose rolls persuasion (share/rest/stance/feed/do/split);
  // acceptCounter takes their stored counter-offer as-is.
  // ration/crisis are the hero's; dismiss sends a companion away.
  | { kind: "propose"; actor: ActorId; proposal: ProposalKind; action?: ActionId; stance?: Stance }
  | { kind: "acceptCounter"; actor: ActorId }
  | { kind: "shareFood"; actor: ActorId }
  | { kind: "dismiss"; actor: ActorId }
  | { kind: "ration"; actor: ActorId; policy: RationPolicy }
  | { kind: "crisis"; actor: ActorId; choice: "confront" | "share" | "letGo" }
  // Director (Slice 5): no actor -- the story layer is not a
  // character. scheduleBeats is re-validated by the sim (malformed
  // beats drop with an event); directorCall claims one of the day's
  // two call slots; narrate lands a journal line. All are applied
  // at the start of a step like every other command.
  | { kind: "scheduleBeats"; beats: BeatInput[]; source?: string }
  | { kind: "directorCall"; slot: "dawn" | "event" }
  | { kind: "directorSettle"; slot: "dawn" | "event" }
  | { kind: "narrate"; text: string; source?: string }
  | { kind: "directorTrigger"; trigger: "discovery" | "bigEvent" }
  // The director's own words for the Discovery branch, from its normal
  // turn call (unknown data; the sim cleans it and the template lines
  // stay as fallback).
  | { kind: "discoveryLines"; lines: unknown }
  // The voice has no host (plan.md 8a): leap into a living companion
  // in reach. No actor, the hero is dead while it is adrift.
  | { kind: "leap"; target: ActorId }
  // The player sets the voice's tone (plan.md 8c). No actor.
  | { kind: "tone"; tone: VoiceTone }
  // The voice walks a path at level 3, 6 or 9 (plan.md 8c, Branches). tier
  // is 0, 1 or 2. No actor.
  | { kind: "branch"; tier: number; branch: Branch }
  // The Rival voice (plan.md 8c): on/off is the setting (off by default);
  // the other four are the answers once a second voice is known. No actor.
  | { kind: "rival"; action: RivalAction }
  // How the voice meets a companion who hunts its carriers (plan.md 8c,
  // Purger): soften, scare, forget or infect him. No actor.
  | { kind: "purger"; action: PurgerAction }
  | { kind: "difficulty"; level: Difficulty }
  // The voice stirs a real thing near the host (plan.md 8c, Signs). No actor.
  | { kind: "sign"; target: EntityId }
  // The voice sends the carrier dog to a point (x, y) or a thing (target)
  // and he points at what he finds (plan.md 8c, Animal host). No actor.
  | { kind: "dogErrand"; x?: number; y?: number; target?: EntityId }
  // The voice takes a carrier (or a Partner host) and gives him a plain
  // direct order, no accept or resist (plan.md 8c, Overshadow). actor is
  // the man taken; order is a moveTo, interact, use, doAction or stop for him.
  | { kind: "overshadow"; actor: ActorId; order: Command }
  // The voice calls in what the host owes (plan.md 8c, Debt): the nudge
  // inside is taken for certain, no roll. actor is the host, nudge is a
  // go, do, make, use or suggest nudge for him.
  | { kind: "collect"; actor: ActorId; nudge: Command }
  // Escape + creation (S6-T1 part B): launch asks consent and
  // carries the boarding choice; createCharacter is new-game only.
  | { kind: "launchRaft"; actor: ActorId }
  | { kind: "createCharacter"; actor: ActorId; sheet: CharacterSheet; voice?: string };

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
