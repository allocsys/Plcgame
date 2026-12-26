// Commands that move goods between the pack and the world, and perk picks.
import { applyChest } from "./chest.ts";
import type { Command } from "./commands.ts";
import type { SimEvent } from "./events.ts";
import { applyPerk } from "./levels.ts";
import { applyDemolish } from "./demolish.ts";
import { applyGive } from "./pack-give.ts";
import { applyDrop } from "./pack-drop.ts";
import { applyPot } from "./pot.ts";
import type { ActorState, SimState } from "./state.ts";

export type PackCommand = Extract<Command, { kind: "drop" | "give" | "demolish" | "chestPut" | "chestTake" | "potCook" | "potTake" | "perk" }>;

export function applyPackCommand(
  state: SimState, actor: ActorState, command: PackCommand, events: SimEvent[],
): string | null {
  switch (command.kind) {
    case "perk": return applyPerk(state, actor, command.perk, events);
    case "demolish": return applyDemolish(state, actor, command.target, events);
    case "give": return applyGive(state, actor, command.item, command.to, events, command.count);
    case "drop": return applyDrop(state, actor, command.item, events, command.count);
    case "chestPut": case "chestTake": return applyChest(state, actor, command, events);
    default: return applyPot(state, actor, command, events);
  }
}
