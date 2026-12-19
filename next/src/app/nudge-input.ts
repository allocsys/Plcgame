// The input flip (plan.md P3, section 14.1): in a real game the player
// no longer commands the hero, a tap plants a thought. This maps the
// direct commands the UI emits onto nudge commands, in one place.
// Tests, scenarios and companion orders keep the direct commands: the
// flip only applies when `active` (state.heroAuto) and the command is
// for the host. Stop stays a direct command (it also drops a pending
// thought); a drink maps to a do or use thought.

import type { Command } from "../sim/commands.ts";
import type { ActorId } from "../sim/state.ts";
import { WATER_ITEM } from "../sim/validate.ts";

export function toNudge(command: Command, hostId: ActorId, active: boolean): Command {
  if (!active) return command;
  // Party sheet work orders: the player suggests, the host decides
  // whether to tell them (plan.md 14.1). delegate names the companion
  // as its actor; delegateAll names the host.
  if (command.kind === "delegate" && command.actor !== hostId && !command.together) {
    return {
      kind: "nudge", actor: hostId, nudge: "suggest", who: command.actor, action: command.action,
      ...(command.target !== undefined ? { target: command.target } : {}),
      ...(command.queue ? { queue: true } : {}),
    };
  }
  if (command.kind === "delegateAll" && command.actor === hostId) {
    return {
      kind: "nudge", actor: hostId, nudge: "suggest", action: command.action,
      ...(command.target !== undefined ? { target: command.target } : {}),
    };
  }
  if (!("actor" in command) || command.actor !== hostId) return command;
  switch (command.kind) {
    case "moveTo":
      return { kind: "nudge", actor: command.actor, nudge: "go", x: command.x, y: command.y };
    case "interact":
      return {
        kind: "nudge", actor: command.actor, nudge: "do",
        target: command.target, ...(command.action ? { action: command.action } : {}),
      };
    case "doAction": // a drink is a thought too: from a water body, or from what he carries
      if (command.action !== "drink") return command;
      return command.target !== undefined
        ? { kind: "nudge", actor: command.actor, nudge: "do", target: command.target, action: "drink" }
        : { kind: "nudge", actor: command.actor, nudge: "use", item: WATER_ITEM };
    case "craft":
      return { kind: "nudge", actor: command.actor, nudge: "make", recipe: command.recipe };
    case "use":
      return { kind: "nudge", actor: command.actor, nudge: "use", item: command.item };
    case "sleep":
      return { kind: "nudge", actor: command.actor, nudge: "sleep" };
    case "invite": // charisma recruiting: he decides whether to hear them out
      return { kind: "nudge", actor: command.actor, nudge: "invite" };
    default:
      return command;
  }
}
