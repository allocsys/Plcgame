// The input flip (plan.md P3, section 14.1): in a real game the player
// no longer commands the hero, a tap plants a thought. This maps the
// direct commands the UI emits onto nudge commands, in one place.
// Tests, scenarios and companion orders keep the direct commands: the
// flip only applies when `active` (state.heroAuto) and the command is
// for the host. Stop stays a direct command (it also drops a pending
// thought); drink is an ordinary interact, so it is a nudge already.

import type { Command } from "../sim/commands.ts";
import type { ActorId } from "../sim/state.ts";

export function toNudge(command: Command, hostId: ActorId, active: boolean): Command {
  if (!active || !("actor" in command) || command.actor !== hostId) return command;
  switch (command.kind) {
    case "moveTo":
      return { kind: "nudge", actor: command.actor, nudge: "go", x: command.x, y: command.y };
    case "interact":
      return {
        kind: "nudge", actor: command.actor, nudge: "do",
        target: command.target, ...(command.action ? { action: command.action } : {}),
      };
    case "craft":
      return { kind: "nudge", actor: command.actor, nudge: "make", recipe: command.recipe };
    case "use":
      return { kind: "nudge", actor: command.actor, nudge: "use", item: command.item };
    case "sleep":
      return { kind: "nudge", actor: command.actor, nudge: "sleep" };
    default:
      return command;
  }
}
