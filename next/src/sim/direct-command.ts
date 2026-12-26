// The commands of direct control: walking, fighting and the daimon.
import type { Command } from "./commands.ts";
import { applyFight } from "./combat.ts";
import { acceptOffer, setResist } from "./daimon.ts";
import type { SimEvent } from "./events.ts";
import { applySteer } from "./steer.ts";
import type { ActorState, SimState } from "./state.ts";

export type DirectCommand = Extract<Command, { kind: "attack" | "dodge" | "steer" | "accept" | "resist" }>;

export function applyDirect(state: SimState, actor: ActorState, command: DirectCommand, events: SimEvent[]): string | null {
  switch (command.kind) {
    case "steer": return applySteer(actor, command.dx, command.dy, command.run === true, events);
    case "accept": return acceptOffer(state, actor, events);
    case "resist": return setResist(state, actor, command.held === true);
    default: return applyFight(state, actor, command, events);
  }
}
