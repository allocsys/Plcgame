// The difficulty scale for one actor (plan.md section 6). Only
// the host in a begun colony; everyone else stays as tuned.
import { HARDNESS } from "../rules/difficulty.ts";
import { colonyBegun, isHost } from "./colony-roster.ts";
import type { ActorState, SimState } from "./state.ts";

export const hardness = (state: SimState, actor: ActorState | undefined): number =>
  colonyBegun(state) && !!actor && isHost(state, actor) ? HARDNESS[state.parasite.difficulty] : 1;
