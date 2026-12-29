// The season's ambition (plan.md 21, FEEL-GOAL): one visible target with a
// deadline. Firewood only for now. Unaided he peaks around 7-8
// in hand in three days, so the player's nudges decide it.
import { focusCap } from "../rules/focus.ts";
import { STEPS_PER_DAY } from "../rules/time-scale.ts";
import type { SimEvent } from "./events.ts";
import { colonyBegun } from "./colony-roster.ts";
import { earnXp } from "./parasite.ts";
import type { SimState } from "./state.ts";

export const GOAL_WOOD = 10;
export const GOAL_DAYS = 3;
export const GOAL_XP = 30;
export const GOAL_MOOD_LOSS = 15;

export function goalWood(state: SimState): number {
  return state.actors.reduce((n, a) => n + (a.dead ? 0 : a.inv.wood ?? 0), 0);
}

export function updateGoal(state: SimState, events: SimEvent[]): void {
  const host = state.actors[0];
  if (!colonyBegun(state) || !host || host.dead || state.parasite.adrift) return;
  const goal = state.goal;
  if (!goal) {
    state.goal = { due: state.step + GOAL_DAYS * STEPS_PER_DAY };
    events.push({ type: "note", actor: host.id, text: `The cold will come. Have ${GOAL_WOOD} wood in hand within ${GOAL_DAYS} days.` });
    return;
  }
  if (goal.result) return;
  if (goalWood(state) >= GOAL_WOOD) {
    goal.result = "met";
    state.parasite.focus = focusCap(state.parasite.level);
    events.push({ type: "note", actor: host.id, text: "The woodpile is ready. The voice feels strong again." });
    earnXp(state, GOAL_XP, events);
  } else if (state.step >= goal.due) {
    goal.result = "missed";
    host.mood = Math.max(0, host.mood - GOAL_MOOD_LOSS);
    events.push({ type: "note", actor: host.id, text: "The woodpile is thin. It weighs on him." });
  }
}
