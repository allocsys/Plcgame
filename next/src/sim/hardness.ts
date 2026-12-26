// The difficulty scale for one actor (plan.md section 6). Only the
// player's own hero in new play; everyone else stays as tuned.
import { HARDNESS } from "../rules/difficulty.ts";
import type { ActorState, SimState } from "./state.ts";

export const hardness = (state: SimState, actor: ActorState | undefined): number =>
  state.newPlay && actor === state.actors[0] ? HARDNESS[state.parasite.difficulty] : 1;
