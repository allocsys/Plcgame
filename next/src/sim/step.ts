import type { Command } from "./commands.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState, Order, SimState } from "./state.ts";
import { findActor, findEntity } from "./state.ts";

// One fixed sim step: validate and apply this step's commands, then advance
// the step counter. Movement (S1-T4) and timed actions (Slice 2) consume the
// recorded orders; until then an order is the deterministic result of a
// command. An invalid command is dropped with an explanatory event, never a
// crash (plan.md 6.3).
export function step(state: SimState, commands: Command[]): SimEvent[] {
  const events: SimEvent[] = [];
  for (const command of commands) {
    applyCommand(state, command, events);
  }
  state.step += 1;
  return events;
}

function reject(events: SimEvent[], command: { kind: unknown; actor?: unknown }, reason: string): void {
  const actor = typeof command.actor === "number" ? command.actor : null;
  events.push({ type: "commandRejected", actor, commandKind: String(command.kind), reason });
}

function setOrder(actor: ActorState, order: Order, events: SimEvent[]): void {
  actor.order = order;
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
      setOrder(actor, { kind: "moveTo", x: command.x, y: command.y }, events);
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
