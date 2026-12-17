import type { Command } from "./commands.ts";
import type { SimEvent } from "./events.ts";
import { clearMovement, startMove, updateMovement } from "./movement.ts";
import type { ActorState, Order, SimState } from "./state.ts";
import { findActor, findEntity } from "./state.ts";

// One fixed sim step: validate and apply this step's commands, advance
// movement, then advance the step counter. Timed actions consume the other
// orders from Slice 2. An invalid command is dropped with an explanatory
// event, never a crash (plan.md 6.3).
export function step(state: SimState, commands: Command[]): SimEvent[] {
  const events: SimEvent[] = [];
  for (const command of commands) {
    applyCommand(state, command, events);
  }
  updateMovement(state, events);
  state.step += 1;
  return events;
}

function reject(events: SimEvent[], command: { kind: unknown; actor?: unknown }, reason: string): void {
  const actor = typeof command.actor === "number" ? command.actor : null;
  events.push({ type: "commandRejected", actor, commandKind: String(command.kind), reason });
}

// A new order replaces the old one and halts any walk in progress; moveTo
// then starts its own path search.
function setOrder(actor: ActorState, order: Order, events: SimEvent[]): void {
  actor.order = order;
  clearMovement(actor);
  events.push({ type: "orderSet", actor: actor.id, orderKind: order.kind });
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function applyCommand(state: SimState, command: Command, events: SimEvent[]): void {
  const actor = findActor(state, command.actor);
  if (!actor) {
    reject(events, command, `unknown actor ${String(command.actor)}`);
    return;
  }
  switch (command.kind) {
    case "moveTo": {
      if (!Number.isFinite(command.x) || !Number.isFinite(command.y)) {
        reject(events, command, "moveTo target is not finite");
        return;
      }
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
      if (!findEntity(state, command.target)) {
        reject(events, command, `unknown target entity ${String(command.target)}`);
        return;
      }
      setOrder(actor, { kind: "interact", target: command.target }, events);
      return;
    }
    case "doAction": {
      if (!isNonEmptyString(command.action)) {
        reject(events, command, "doAction needs an action id");
        return;
      }
      if (command.target !== undefined && !findEntity(state, command.target)) {
        reject(events, command, `unknown target entity ${String(command.target)}`);
        return;
      }
      const order: Order =
        command.target === undefined
          ? { kind: "doAction", action: command.action }
          : { kind: "doAction", action: command.action, target: command.target };
      setOrder(actor, order, events);
      return;
    }
    case "stop": {
      actor.order = null;
      clearMovement(actor);
      events.push({ type: "orderCleared", actor: actor.id });
      return;
    }
    case "use": {
      if (!isNonEmptyString(command.item)) {
        reject(events, command, "use needs an item id");
        return;
      }
      setOrder(actor, { kind: "use", item: command.item }, events);
      return;
    }
    case "craft": {
      if (!isNonEmptyString(command.recipe)) {
        reject(events, command, "craft needs a recipe id");
        return;
      }
      setOrder(actor, { kind: "craft", recipe: command.recipe }, events);
      return;
    }
    case "say": {
      if (!isNonEmptyString(command.text)) {
        reject(events, command, "say needs text");
        return;
      }
      setOrder(actor, { kind: "say", text: command.text }, events);
      return;
    }
    default: {
      reject(events, command as { kind: unknown }, "unknown command kind");
    }
  }
}
