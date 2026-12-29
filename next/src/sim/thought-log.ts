// Writes the thought log (rules/thought-log.ts). Only the host's thoughts
// are kept: a carrier's answers are not the voice's story. No RNG, no
// events; the log is state, saved and hashed like the rest.
import { pushThought } from "../rules/thought-log.ts";
import type { ThoughtEntry } from "../rules/thought-log.ts";
import { isHost } from "./colony-roster.ts";
import type { ActorState, SimState } from "./state.ts";

export function logThought(state: SimState, actor: ActorState, entry: Omit<ThoughtEntry, "step">): void {
  if (!isHost(state, actor)) return;
  pushThought(state.parasite.log, { step: state.step, ...entry });
}
