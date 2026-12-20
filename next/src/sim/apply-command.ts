import { interruptAction, startAction, validateAction } from "./actions.ts";
import { coverFor } from "./camp.ts";
import { approachPoint } from "./interact.ts";
import { craftAction, useAction } from "./validate.ts";
import type { Command } from "./commands.ts";
import type { SimEvent } from "./events.ts";
import { clearMovement, startMove } from "./movement.ts";
import { wakeActor } from "./needs.ts";
import { dismissNewcomer, inviteNewcomer, recruitCandidate } from "./companions.ts";
import { acceptCounter, applyDelegate, applyDelegateAll, applyShareJobs, applyStance, dismissCompanion, enqueueJob, propose } from "./party-orders.ts";
import { applyDirectorCall, applyDirectorSettle, applyNarrate, applyScheduleBeats } from "./beats.ts";
import { resolveCrisis } from "./crisis.ts";
import { applyLeap } from "./adrift.ts";
import { applyBranch } from "./branches.ts";
import { applyRival } from "./rival.ts";
import { applyPurger } from "./purger.ts"; import { applyDifficulty } from "./difficulty.ts";
import { applyNudge } from "./nudge.ts";
import { collectBlocked } from "./debt.ts";
import { applyTone } from "./parasite.ts";
import { beginOvershadow } from "./overshadow.ts";
import { applySign } from "./signs.ts";
import { applyDogErrand } from "./dog-host.ts";
import { applyDiscoveryLines, applyDiscover } from "./discovery.ts";
import { applyCreateCharacter } from "./character-commands.ts"; import { applyBoardRescue, applyDismissRescue, applyLaunch } from "./escape-commands.ts";
import { notThoughtOf } from "./hunch.ts";
import { recordConduct, setRationPolicy, shareSuppliesWith } from "./relations.ts";
import { RATIONS } from "../rules/conduct.ts";
import { INVITE_NUDGE_BONUS } from "../rules/mind.ts";
import { HERO_IDLE_STEPS, STANCES } from "../rules/companions.ts";
import type { ActorState, Order, SimState } from "./state.ts";
import { findActor, findEntity } from "./state.ts";

export function reject(events: SimEvent[], command: { kind: unknown; actor?: unknown }, reason: string): void {
  const actor = typeof command.actor === "number" ? command.actor : null;
  events.push({ type: "commandRejected", actor, commandKind: String(command.kind), reason });
}

// A new order replaces the old one: it interrupts any timed action (banking
// progress per the action def) and halts any walk in progress.
function setOrder(actor: ActorState, order: Order, events: SimEvent[]): void {
  actor.task = null;
  interruptAction(actor, "newOrder", events);
  actor.order = order;
  clearMovement(actor);
  events.push({ type: "orderSet", actor: actor.id, orderKind: order.kind });
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

export function applyCommand(state: SimState, command: Command, events: SimEvent[]): void {
  // Director commands have no actor (Slice 5); handle them before
  // the actor lookup so they work even with the hero down.
  if (command.kind === "scheduleBeats") {
    applyScheduleBeats(state, command.beats, command.source, events);
    return;
  }
  if (command.kind === "directorCall") {
    if (command.slot !== "dawn" && command.slot !== "event") {
      reject(events, command, "directorCall slot must be dawn or event");
      return;
    }
    applyDirectorCall(state, command.slot, events);
    return;
  }
  if (command.kind === "directorSettle") {
    applyDirectorSettle(state, command.slot);
    return;
  }
  if (command.kind === "narrate") {
    applyNarrate(state, command.text, command.source, events);
    return;
  }
  if (command.kind === "discoveryLines") {
    applyDiscoveryLines(state, command.lines);
    return;
  }
  if (command.kind === "overshadow") {
    const why = beginOvershadow(state, command.actor, command.order, events);
    if (why) reject(events, command, why);
    else applyCommand(state, command.order, events);
    return;
  }
  if (command.kind === "leap" || command.kind === "sign" || command.kind === "dogErrand" || command.kind === "tone" || command.kind === "branch" || command.kind === "rival" || command.kind === "purger" || command.kind === "difficulty") {
    const why = command.kind === "leap" ? applyLeap(state, command.target, events)
      : command.kind === "branch" ? applyBranch(state, command.tier, command.branch, events)
      : command.kind === "rival" ? applyRival(state, command.action, events)
      : command.kind === "purger" ? applyPurger(state, command.action, events)
      : command.kind === "difficulty" ? applyDifficulty(state, command.level, events)
      : command.kind === "sign" ? applySign(state, command.target, events)
      : command.kind === "dogErrand" ? applyDogErrand(state, command, events)
      : applyTone(state, command.tone, events);
    if (why) reject(events, command, why);
    return;
  }
  if (command.kind === "directorTrigger") {
    if (!["discovery", "ship", "bigEvent"].includes(command.trigger)) {
      reject(events, command, `unknown director trigger ${String(command.trigger)}`);
      return;
    }
    return; // collected by step() for updateDirector
  }
  const actor = findActor(state, command.actor);
  if (!actor) {
    reject(events, command, `unknown actor ${String(command.actor)}`);
    return;
  }
  if (actor.dead) { reject(events, command, "actor is dead"); return; }
  // Hero autonomy (#8): any command to the hero restarts his idle delay.
  if (actor.id === state.actors[0]?.id) actor.decideStep = state.step + HERO_IDLE_STEPS;
  switch (command.kind) {
    case "moveTo": {
      if (!Number.isFinite(command.x) || !Number.isFinite(command.y)) {
        reject(events, command, "moveTo target is not finite");
        return;
      }
      wakeActor(actor, events);
      actor.task = null;
      interruptAction(actor, "newOrder", events);
      if (!startMove(state, actor, command.x, command.y)) {
        // Target tile is outside the island or impassable: stop and report.
        actor.order = null;
        events.push({
          type: "pathFailed",
          actor: actor.id,
          x: command.x,
          y: command.y,
          reason: "target is not walkable ground",
        });
        return;
      }
      // startMove already halted the previous walk and opened the search.
      actor.order = { kind: "moveTo", x: command.x, y: command.y };
      events.push({ type: "orderSet", actor: actor.id, orderKind: "moveTo" });
      return;
    }
    case "interact": {
      const entity = findEntity(state, command.target);
      if (!entity) {
        reject(events, command, `unknown target entity ${String(command.target)}`);
        return;
      }
      if (command.action !== undefined && !isNonEmptyString(command.action)) {
        reject(events, command, "interact action needs an action id");
        return;
      }
      const approach = approachPoint(state, actor, entity);
      if (!approach) {
        reject(events, command, "target cannot be reached");
        return;
      }
      wakeActor(actor, events);
      const order: Order = command.action
        ? { kind: "interact", target: command.target, action: command.action, x: approach.x, y: approach.y }
        : { kind: "interact", target: command.target, x: approach.x, y: approach.y };
      setOrder(actor, order, events);
      // Walk there; updateInteract starts the action in reach. When
      // already in reach it starts this same step, before movement.
      startMove(state, actor, approach.x, approach.y);
      return;
    }
    case "doAction": {
      if (!isNonEmptyString(command.action)) {
        reject(events, command, "doAction needs an action id");
        return;
      }
      const reason = validateAction(state, actor, command.action, command.target,
        command.item ?? null);
      if (reason) {
        reject(events, command, reason);
        return;
      }
      wakeActor(actor, events);
      const order: Order = { kind: "doAction", action: command.action,
        ...(command.target !== undefined ? { target: command.target } : {}),
        ...(command.item !== undefined ? { item: command.item } : {}) };
      setOrder(actor, order, events);
      startAction(state, actor, command.action, command.target, events,
        command.item ?? null);
      return;
    }
    case "sleep": {
      // Sleep where they stand until rested, danger, a critical need
      // or a new order (plan.md 12.16). Ordering sleep while collapsed
      // turns the collapse into chosen sleep.
      actor.task = null;
      interruptAction(actor, "newOrder", events);
      clearMovement(actor);
      actor.order = { kind: "sleep" };
      actor.collapseStepsLeft = 0;
      if (!actor.asleep) {
        actor.asleep = true;
        events.push({ type: "fellAsleep", actor: actor.id });
        const cover = coverFor(state, actor);
        events.push({ type: "note", actor: actor.id, text: cover.cave
          ? "You sleep in the cave, out of the weather."
          : cover.hut ? "You sleep in your hut, warm and dry."
          : cover.sheltered ? (cover.bed
            ? "You sleep on your bed under the shelter."
            : "You sleep under your shelter.")
          : cover.bed ? "You sleep on your bed of leaves."
          : cover.full
            ? `The ${cover.shelter?.hut ? "hut" : "shelter"} is full, so you sleep rough beside it — expand the tent and everyone fits.`
            : "You sleep rough." });
      }
      events.push({ type: "orderSet", actor: actor.id, orderKind: "sleep" });
      return;
    }
    case "stop": {
      wakeActor(actor, events);
      actor.task = null;
      actor.mind.pending = null; // Stop is also Hush: a thought not yet acted on is dropped
      if (actor.kind === "companion") actor.queue = [];
      interruptAction(actor, "stopped", events);
      actor.order = null;
      clearMovement(actor);
      events.push({ type: "orderCleared", actor: actor.id });
      return;
    }
    case "use": {
      if (!isNonEmptyString(command.item)) { reject(events, command, "use needs an item id"); return; }
      const use = useAction(command.item);
      if (!use) { reject(events, command, `${command.item} has no direct use`); return; }
      const reason = validateAction(state, actor, use.action, undefined, use.item);
      if (reason) { reject(events, command, reason); return; }
      wakeActor(actor, events);
      setOrder(actor, { kind: "use", item: command.item }, events);
      startAction(state, actor, use.action, undefined, events, use.item);
      return;
    }
    case "craft": {
      if (!isNonEmptyString(command.recipe)) { reject(events, command, "craft needs a recipe id"); return; }
      const craft = craftAction(command.recipe);
      if (!craft) { reject(events, command, `unknown recipe ${command.recipe}`); return; }
      const unknown = notThoughtOf(state, actor, command.recipe);
      if (unknown) { reject(events, command, unknown); return; }
      const reason = validateAction(state, actor, craft.action, undefined, craft.item);
      if (reason) { reject(events, command, reason); return; }
      wakeActor(actor, events);
      setOrder(actor, { kind: "craft", recipe: command.recipe }, events);
      startAction(state, actor, craft.action, undefined, events, craft.item);
      return;
    }
    case "nudge": {
      const reason = applyNudge(state, actor, command, events);
      if (reason) reject(events, command, reason);
      return;
    }
    case "collect": {
      const inner = command.nudge;
      const why = inner?.kind !== "nudge" || inner.actor !== actor.id ? "collect needs a nudge for the same man"
        : collectBlocked(state, actor, inner.nudge) ?? applyNudge(state, actor, inner, events, true);
      if (why) reject(events, command, why);
      return;
    }
    case "discover": {
      const reason = applyDiscover(state, actor, command.approach, events);
      if (reason) reject(events, command, reason);
      return;
    }
    case "say": {
      if (!isNonEmptyString(command.text)) { reject(events, command, "say needs text"); return; }
      wakeActor(actor, events);
      setOrder(actor, { kind: "say", text: command.text }, events);
      return;
    }
    case "delegate":
    case "stance":
    case "split":
    case "queueJob":
    case "clearQueue":
    case "propose":
    case "acceptCounter":
    case "shareFood":
    case "dismiss": {
      if (actor.kind !== "companion") {
        reject(events, command, "only a companion can be ordered that way");
        return;
      }
      if (command.kind === "delegate") {
        if (!isNonEmptyString(command.action)) {
          reject(events, command, "delegate needs an action id");
          return;
        }
        const reason = applyDelegate(state, actor, command.action,
          { target: command.target, queue: command.queue, together: command.together }, events);
        if (reason) reject(events, command, reason);
      } else if (command.kind === "stance") {
        if (!STANCES.includes(command.stance)) {
          reject(events, command, `unknown stance ${String(command.stance)}`);
          return;
        }
        applyStance(state, actor, command.stance, events);
      } else if (command.kind === "split") {
        applyStance(state, actor, "work", events);
      } else if (command.kind === "propose") {
        const reason = propose(state, actor, command.proposal,
          { action: command.action, stance: command.stance }, events);
        if (reason) reject(events, command, reason);
      } else if (command.kind === "acceptCounter") {
        const reason = acceptCounter(state, actor, events);
        if (reason) reject(events, command, reason);
      } else if (command.kind === "shareFood") {
        const gave = shareSuppliesWith(state, actor, events, 1);
        if (!gave.food && !gave.water) {
          reject(events, command, "you have nothing ready to share");
        } else {
          recordConduct(state, "feedCompanionFirst", { targets: [actor] }, events);
        }
      } else if (command.kind === "dismiss") {
        const reason = dismissCompanion(state, actor, events);
        if (reason) reject(events, command, reason);
      } else if (command.kind === "clearQueue") {
        actor.queue = [];
        events.push({ type: "orderCleared", actor: actor.id });
      } else {
        const entry = command.rest
          ? { kind: "rest" as const }
          : isNonEmptyString(command.action)
            ? command.target === undefined
              ? { kind: "do" as const, action: command.action }
              : { kind: "do" as const, action: command.action, target: command.target }
            : Number.isFinite(command.x) && Number.isFinite(command.y)
              ? { kind: "go" as const, x: command.x as number, y: command.y as number }
              : null;
        if (!entry) {
          reject(events, command, "queueJob needs an action, a point, or rest");
          return;
        }
        const reason = enqueueJob(state, actor, entry, events);
        if (reason) reject(events, command, reason);
      }
      return;
    }
    case "delegateAll":
    case "shareJobs":
    case "recruit":
    case "invite":
    case "dismissNewcomer":
    case "ration":
    case "crisis": {
      if (actor.id !== state.actors[0]?.id) {
        reject(events, command, "only the hero can give that order");
        return;
      }
      if (command.kind === "delegateAll") {
        if (!isNonEmptyString(command.action)) {
          reject(events, command, "delegateAll needs an action id");
          return;
        }
        const reason = applyDelegateAll(state, command.action, command.target, events);
        if (reason) reject(events, command, reason);
      } else if (command.kind === "shareJobs") {
        if (!Array.isArray(command.actions) || !command.actions.every(isNonEmptyString)) {
          reject(events, command, "shareJobs needs action ids");
          return;
        }
        const reason = applyShareJobs(state, command.actions, events);
        if (reason) reject(events, command, reason);
      } else if (command.kind === "recruit") {
        const result = recruitCandidate(state, command.candidate, events);
        if (!("actor" in result)) reject(events, command, result.reason);
      } else if (command.kind === "invite") {
        const result = inviteNewcomer(state, events, command.nudged ? INVITE_NUDGE_BONUS : 0);
        if (!("actor" in result) && !result.refused) reject(events, command, result.reason);
      } else if (command.kind === "ration") {
        if (!RATIONS.includes(command.policy)) reject(events, command, `unknown ration policy ${String(command.policy)}`);
        else { setRationPolicy(state, command.policy, events); events.push({ type: "rationSet", policy: command.policy }); }
      } else if (command.kind === "crisis") {
        const reason = resolveCrisis(state, command.choice, events);
        if (reason) reject(events, command, reason);
      } else if (state.newcomer) dismissNewcomer(state, events);
      else reject(events, command, "nobody is waiting");
      return;
    }
    case "launchRaft":
    case "boardRescue":
    case "dismissRescue":
    case "createCharacter": {
      if (actor.id !== state.actors[0]?.id) {
        reject(events, command, "only the hero can give that order");
        return;
      }
      const reason = command.kind === "launchRaft"
        ? applyLaunch(state, actor, command.boarded, command.supplies, events)
        : command.kind === "boardRescue"
          ? applyBoardRescue(state, command.boarded, events)
          : command.kind === "dismissRescue"
            ? applyDismissRescue(state, events)
            : applyCreateCharacter(state, command.sheet, events);
      if (reason) reject(events, command, reason);
      return;
    }
    default: {
      reject(events, command as { kind: unknown }, "unknown command kind");
    }
  }
}
