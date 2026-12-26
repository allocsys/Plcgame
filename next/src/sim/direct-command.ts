// The commands of direct control: walking, fighting and the daimon.
import type { Command } from "./commands.ts";
import { applyFight } from "./combat.ts";
import { answerDaimon, confide } from "./daimon-people.ts";
import { acceptOffer } from "./daimon-offers.ts";
import { holdRite } from "./daimon-wants.ts";
import { setResist } from "./daimon.ts";
import type { SimEvent } from "./events.ts";
import { applySteer } from "./steer.ts";
import type { ActorState, SimState } from "./state.ts";

export type DirectCommand = Extract<Command, { kind: "attack" | "dodge" | "steer" | "sneak" | "accept" | "rite" | "resist" | "answerDaimon" }>;

export function applyDirect(state: SimState, actor: ActorState, command: DirectCommand, events: SimEvent[]): string | null {
  switch (command.kind) {
    case "steer": return applySteer(actor, command.dx, command.dy, command.run === true, events);
    case "sneak":
      if (!state.newPlay || actor !== state.actors[0]) return "they will not sneak";
      actor.sneak = command.on === true;
      return null;
    case "accept": return acceptOffer(state, actor, events);
    case "rite": return holdRite(state, actor, events);
    case "resist": return setResist(state, actor, command.held === true);
    case "answerDaimon": return command.to === undefined
      ? answerDaimon(state, actor, command.answer, events) : confide(state, actor, command.to, events);
    default: return applyFight(state, actor, command, events);
  }
}
