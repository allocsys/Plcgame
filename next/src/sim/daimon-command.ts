// The daimon commands: accept its offer, hold the rite, resist
// a slip, answer (or confide) when the household asks.
import type { Command } from "./commands.ts";
import { answerDaimon, confide } from "./daimon-people.ts";
import { acceptOffer } from "./daimon-offers.ts";
import { holdRite } from "./daimon-wants.ts";
import { setResist } from "./daimon.ts";
import type { SimEvent } from "./events.ts";
import type { ActorState, SimState } from "./state.ts";

export type DaimonCommand = Extract<Command,
  { kind: "accept" | "rite" | "resist" | "answerDaimon" }>;

export function applyDaimonCommand(
  state: SimState, actor: ActorState, command: DaimonCommand, events: SimEvent[],
): string | null {
  switch (command.kind) {
    case "accept": return acceptOffer(state, actor, events);
    case "rite": return holdRite(state, actor, events);
    case "resist": return setResist(state, actor, command.held === true);
    case "answerDaimon": return command.to === undefined
      ? answerDaimon(state, actor, command.answer, events)
      : confide(state, actor, command.to, events);
  }
}
