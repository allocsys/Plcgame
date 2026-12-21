// Tools that serve the whole household (plan.md 20): whoever living
// carries one, everyone has the good of it.
import { hasTool } from "../rules/tools.ts";
import type { SimState } from "./state.ts";

// The clock: all skilled work takes this share of its time.
export const CLOCK_SHARE = 0.9;

export function householdHas(state: SimState, tool: string): boolean {
  return state.actors.some((a) => !a.dead && hasTool(a.tools, tool));
}

export function clockShare(state: SimState, skilled: boolean): number {
  return skilled && householdHas(state, "clock") ? CLOCK_SHARE : 1;
}
