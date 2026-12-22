// The ambition pill under the clock (plan.md 21).
import { STEPS_PER_DAY } from "../rules/time-scale.ts";
import { GOAL_WOOD, goalWood } from "../sim/goal.ts";
import type { SimState } from "../sim/state.ts";

export function goalText(state: SimState): string {
  const goal = state.goal;
  if (!goal || goal.result || state.parasite.adrift) return "";
  const days = Math.max(1, Math.ceil((goal.due - state.step) / STEPS_PER_DAY));
  return `🪵 Firewood ${goalWood(state)}/${GOAL_WOOD} · ${days} ${days === 1 ? "day" : "days"} left`;
}

export function createGoalPill(): { element: HTMLElement; update(state: SimState): void } {
  const element = document.createElement("div");
  element.className = "hud-goal";
  let last: string | null = null;
  return {
    element,
    update(state) {
      const text = goalText(state);
      if (text === last) return;
      last = text;
      element.textContent = text;
      element.hidden = text === "";
    },
  };
}
