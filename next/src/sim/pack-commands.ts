// Commands that move goods between the pack and the world.
import { applyChest } from "./chest.ts";
import type { Command } from "./commands.ts";
import type { SimEvent } from "./events.ts";
import { applyDrop } from "./pack-drop.ts";
import { applyPot } from "./pot.ts";
import type { ActorState, SimState } from "./state.ts";

export type PackCommand = Extract<Command, { kind: "drop" | "chestPut" | "chestTake" | "potCook" | "potTake" }>;

export function applyPackCommand(
  state: SimState, actor: ActorState, command: PackCommand, events: SimEvent[],
): string | null {
  switch (command.kind) {
    case "drop": return applyDrop(state, actor, command.item, events);
    case "chestPut": case "chestTake": return applyChest(state, actor, command, events);
    default: return applyPot(state, actor, command, events);
  }
}
